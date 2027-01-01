import { env } from "cloudflare:workers";
import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

// Why KV and not memory: Cloudflare runs many short-lived copies of this Worker.
// A note kept in a variable would live in one copy only, so the next call (served
// by another copy, or by this one after a restart) would not see it. Workers KV is
// outside the Worker, so every copy reads the same notes.

// The kinds of note we accept. An enum means the model can only send one of these,
// and the SDK rejects anything else (e.g. "phone call") before our code runs.
const NOTE_KINDS = ["general", "todo", "meeting", "customer", "idea"] as const;
const noteKind = z.enum(NOTE_KINDS);

// Each note is stored under "note:<id>". The prefix lets list_notes ask KV for notes only.
const KEY_PREFIX = "note:";
const noteKey = (id: string) => `${KEY_PREFIX}${id}`;

type Note = {
	id: string;
	title: string;
	body: string;
	kind: z.infer<typeof noteKind>;
	createdAt: string;
};

// Stored beside each key, so list_notes can show titles without reading every note.
// KV allows up to 1024 bytes of metadata, and a 100-character title fits easily.
type NoteMetadata = Pick<Note, "title" | "kind" | "createdAt">;

// Output shapes. The same Zod schema gives the TypeScript type, the runtime check
// and the JSON Schema the client sees as the tool's outputSchema.
const noteSummary = z.object({
	id: z.string().describe("The note's id."),
	title: z.string().describe("The note's title."),
	kind: noteKind.describe("The note's kind."),
	createdAt: z.string().describe("When the note was created, as an ISO 8601 timestamp in UTC."),
});
const fullNote = noteSummary.extend({ body: z.string().describe("The full text of the note.") });

const noteId = z.uuid().describe("The note's id, as returned by create_note or list_notes.");

// Every tool error has the same shape: isError plus one sentence that says what went
// wrong and what the model can do next. A tool error is a normal result the model reads
// and acts on; throwing would give it an opaque failure with no next step.
function toolError(message: string) {
	return { isError: true, content: [{ type: "text" as const, text: message }] };
}

const notFound = (id: string) => toolError(`No note has the id ${id}. Call list_notes to see valid ids.`);

// When KV itself fails (a network blip, a rate limit), log the real error for us and give
// the model a short message it can act on, without internal details it can't use.
function storeUnavailable(tool: string, error: unknown) {
	console.error(`${tool}: Workers KV call failed`, error);
	return toolError("The notes store is not available right now. Try again in a moment.");
}

// The factory: the handler calls this once for EVERY request, so each request
// gets its own fresh server and nothing is kept in memory between requests.
export function createServer(): McpServer {
	const server = new McpServer({
		name: "learn-mcp-step-02",
		version: "1.0.0",
	});

	server.registerTool(
		"create_note",
		{
			title: "Create a note",
			description:
				"Save a new note with a title, a body and a kind. Use this when the user asks you to write down, save, remember or record something. Returns the new note's id. To change an existing note, there is no update tool: tell the user.",
			inputSchema: z.object({
				title: z
					.string()
					.trim()
					.min(1)
					.max(100)
					.describe('A short title, for example "Call Ali about the June order".'),
				body: z.string().trim().min(1).max(5000).describe("The full text of the note."),
				kind: noteKind
					.default("general")
					.describe(
						'What sort of note it is: "todo" for a task, "meeting" for meeting notes, "customer" for notes about a customer, "idea" for an idea, otherwise "general".',
					),
			}),
			outputSchema: z.object({ note: noteSummary }),
			// Adds a note and never changes or removes one, so not destructive. Not idempotent:
			// calling it twice with the same arguments makes two notes.
			annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
		},
		async ({ title, body, kind }) => {
			const note: Note = {
				id: crypto.randomUUID(),
				title,
				body,
				kind,
				createdAt: new Date().toISOString(),
			};
			const metadata: NoteMetadata = { title, kind, createdAt: note.createdAt };
			try {
				await env.NOTES.put(noteKey(note.id), JSON.stringify(note), { metadata });
			} catch (error) {
				return storeUnavailable("create_note", error);
			}
			return {
				content: [{ type: "text", text: `Created ${kind} note "${title}" with id ${note.id}.` }],
				structuredContent: { note: { id: note.id, ...metadata } },
			};
		},
	);

	server.registerTool(
		"list_notes",
		{
			title: "List notes",
			description:
				"List saved notes (in id order, not by date). Returns each note's id, title, kind and creation time, but not its body; call get_note with an id to read the full text. Use this when the user asks what notes they have, or to find a note's id. If more notes exist, the result includes a cursor: pass it back to get the next page.",
			inputSchema: z.object({
				kind: noteKind
					.optional()
					.describe("Only return notes of this kind. Leave it out to return every kind."),
				limit: z
					.number()
					.int()
					.min(1)
					.max(50)
					.default(20)
					.describe("How many notes to read in this page, 1 to 50. Defaults to 20."),
				cursor: z
					.string()
					.max(1000)
					.optional()
					.describe("The cursor from a previous list_notes result, to get the next page."),
			}),
			outputSchema: z.object({
				notes: z.array(noteSummary).describe("The notes on this page, without their bodies."),
				nextCursor: z
					.string()
					.optional()
					.describe("Present when more notes exist: pass it to list_notes to get the next page."),
			}),
			// Only reads KV: safe to auto-approve and to retry.
			annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
		},
		async ({ kind, limit, cursor }) => {
			let page: KVNamespaceListResult<NoteMetadata>;
			try {
				page = await env.NOTES.list<NoteMetadata>({ prefix: KEY_PREFIX, limit, cursor });
			} catch (error) {
				// KV rejects a cursor it didn't issue, or one that has expired. Say so, rather than
				// "store unavailable", because starting again without the cursor will work.
				if (cursor !== undefined) {
					console.error("list_notes: KV rejected the cursor", error);
					return toolError("That cursor is invalid or expired. Call list_notes without a cursor to start again.");
				}
				return storeUnavailable("list_notes", error);
			}
			const notes = page.keys
				// Every note is written with metadata, so it is never missing here.
				.flatMap((key) => (key.metadata ? [{ id: key.name.slice(KEY_PREFIX.length), ...key.metadata }] : []))
				// The kind filter applies within this page, so a filtered page can hold fewer than `limit`.
				.filter((note) => kind === undefined || note.kind === kind);
			const nextCursor = page.list_complete ? undefined : page.cursor;

			// A short summary for the model; the full list is in structuredContent.
			const lines = notes.map((n) => `- ${n.id}: "${n.title}" (${n.kind})`);
			const summary =
				notes.length === 0
					? "No notes found on this page."
					: `${notes.length} note(s):\n${lines.join("\n")}`;
			const more = nextCursor ? `\nMore notes exist: call list_notes again with the nextCursor.` : "";
			return {
				content: [{ type: "text", text: summary + more }],
				structuredContent: { notes, nextCursor },
			};
		},
	);

	server.registerTool(
		"get_note",
		{
			title: "Read a note",
			description:
				"Read one note in full (title, body, kind and creation time) by its id. Use this when the user wants the content of a specific note. If you don't have the id, call list_notes first to find it.",
			inputSchema: z.object({ id: noteId }),
			outputSchema: z.object({ note: fullNote }),
			// Only reads KV: safe to auto-approve and to retry.
			annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
		},
		async ({ id }) => {
			let stored: string | null;
			try {
				stored = await env.NOTES.get(noteKey(id));
			} catch (error) {
				return storeUnavailable("get_note", error);
			}
			if (stored === null) return notFound(id);

			// Parse it ourselves, so a damaged value gives a clear error instead of a crash.
			let note: Note;
			try {
				note = JSON.parse(stored) as Note;
			} catch (error) {
				console.error(`get_note: note ${id} is not valid JSON`, error);
				return toolError(`The note ${id} is damaged and can't be read. You can delete it with delete_note.`);
			}
			return {
				content: [
					{
						type: "text",
						text: `"${note.title}" (${note.kind}, created ${note.createdAt})\n\n${note.body}`,
					},
				],
				structuredContent: { note },
			};
		},
	);

	server.registerTool(
		"delete_note",
		{
			title: "Delete a note",
			description:
				"Permanently delete one note by its id. Use this only when the user asks to delete or remove a specific note. If you don't have the id, call list_notes first to find it. A deleted note cannot be recovered.",
			inputSchema: z.object({ id: noteId }),
			outputSchema: z.object({ deletedId: z.string().describe("The id of the note that was deleted.") }),
			// Removes data for good, so hosts should ask the user first. Idempotent: deleting the
			// same id twice leaves storage as one delete did (the second call just reports "not found").
			annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
		},
		async ({ id }) => {
			const key = noteKey(id);
			try {
				// Check first: KV's delete succeeds quietly for a missing key, and a false
				// "Deleted" would let the model tell the user something untrue.
				if ((await env.NOTES.get(key)) === null) return notFound(id);
				await env.NOTES.delete(key);
			} catch (error) {
				return storeUnavailable("delete_note", error);
			}
			return {
				content: [{ type: "text", text: `Deleted note ${id}.` }],
				structuredContent: { deletedId: id },
			};
		},
	);

	return server;
}
