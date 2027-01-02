import { createExecutionContext } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "../src/index.ts";

// Every request carries its protocol version and client details in _meta,
// because the 2026-07-28 spec has no initialize handshake and no sessions.
const META = {
	"io.modelcontextprotocol/protocolVersion": "2026-07-28",
	"io.modelcontextprotocol/clientCapabilities": {},
	"io.modelcontextprotocol/clientInfo": { name: "vitest", version: "1.0.0" },
};

type ToolReply = {
	id: number;
	result?: {
		isError?: boolean;
		content: { type: string; text: string }[];
		// The typed JSON each tool returns beside its text; its shape depends on the tool.
		structuredContent?: Record<string, unknown>;
	};
	error?: { code: number; message: string };
};

let nextId = 1;

// Builds one JSON-RPC request. A real client always sends Host (the handler checks it),
// and the spec wants the method (and tool name) in headers too, matching the body.
function buildRequest(method: string, params: Record<string, unknown>, name?: string): Request<unknown, IncomingRequestCfProperties> {
	return new Request<unknown, IncomingRequestCfProperties>("http://localhost/mcp", {
		method: "POST",
		headers: {
			Host: "localhost",
			"Content-Type": "application/json",
			Accept: "application/json, text/event-stream",
			"MCP-Protocol-Version": "2026-07-28",
			"Mcp-Method": method,
			...(name ? { "Mcp-Name": name } : {}),
		},
		body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, params: { ...params, _meta: META } }),
	});
}

// Sends one JSON-RPC request through the real Worker.
async function rpc(method: string, params: Record<string, unknown>, name?: string): Promise<Response> {
	return exports.default.fetch(buildRequest(method, params, name));
}

// Calls a tool through the real Worker (exports.default is our fetch handler),
// exactly as a client would over Streamable HTTP. KV here is a local simulation.
async function callTool(name: string, args: Record<string, unknown>): Promise<ToolReply> {
	const response = await rpc("tools/call", { name, arguments: args }, name);
	expect(response.status).toBe(200);
	return (await response.json()) as ToolReply;
}

const text = (reply: ToolReply) => reply.result?.content[0]?.text ?? "";
// Bad input may come back as a JSON-RPC error or as a tool result with isError.
const refused = (reply: ToolReply) => reply.error !== undefined || reply.result?.isError === true;

describe("notes toolset", () => {
	it("creates, lists, reads and deletes a note", async () => {
		const created = await callTool("create_note", {
			title: "Call Ali",
			body: "Ask about the June order.",
			kind: "todo",
		});
		expect(created.result?.isError).toBeFalsy();
		// The id comes from structuredContent, not by parsing the text summary.
		const note = created.result?.structuredContent?.note as { id: string; title: string; kind: string };
		expect(note).toMatchObject({ title: "Call Ali", kind: "todo" });
		const id = note.id;
		expect(text(created)).toContain(id);

		const listed = await callTool("list_notes", { kind: "todo" });
		expect(listed.result?.structuredContent?.notes).toEqual([
			expect.objectContaining({ id, title: "Call Ali", kind: "todo" }),
		]);
		expect(text(listed)).toContain("Call Ali");

		const read = await callTool("get_note", { id });
		expect(read.result?.structuredContent?.note).toMatchObject({ id, body: "Ask about the June order." });
		expect(text(read)).toContain("Ask about the June order.");

		const deleted = await callTool("delete_note", { id });
		expect(deleted.result?.structuredContent).toEqual({ deletedId: id });
		expect(text(deleted)).toContain(`Deleted note ${id}`);

		const gone = await callTool("get_note", { id });
		expect(gone.result?.isError).toBe(true);
	});

	it("filters by kind", async () => {
		await callTool("create_note", { title: "Idea A", body: "x", kind: "idea" });
		await callTool("create_note", { title: "Meeting B", body: "y", kind: "meeting" });
		const ideas = text(await callTool("list_notes", { kind: "idea" }));
		expect(ideas).toContain("Idea A");
		expect(ideas).not.toContain("Meeting B");
	});

	it("returns a recoverable error for a missing note", async () => {
		const missing = "00000000-0000-4000-8000-000000000000";
		const reply = await callTool("delete_note", { id: missing });
		expect(reply.result?.isError).toBe(true);
		expect(text(reply)).toContain("list_notes");
	});

	it("refuses input outside the schema, naming the field to fix", async () => {
		// The SDK checks our Zod schema before the handler runs. The message must name the
		// field, so the model knows what to change and can retry.
		const cases: [string, Record<string, unknown>, string][] = [
			["create_note", { title: "x", body: "y", kind: "phone call" }, "kind"],
			["create_note", { title: "", body: "y" }, "title"],
			["get_note", { id: "not-a-uuid" }, "id"],
			["list_notes", { limit: 500 }, "limit"],
		];
		for (const [tool, args, field] of cases) {
			const reply = await callTool(tool, args);
			expect(refused(reply)).toBe(true);
			expect(text(reply) || reply.error?.message).toContain(field);
		}
	});
});

describe("errors the model can recover from", () => {
	afterEach(() => vi.restoreAllMocks());

	it("turns a KV failure into a recoverable tool error, not a crash", async () => {
		// Fake an outage for one call only. The real error is logged, so silence the log here.
		vi.spyOn(console, "error").mockImplementation(() => {});
		vi.spyOn(env.NOTES, "put").mockRejectedValueOnce(new Error("KV is down"));
		const reply = await callTool("create_note", { title: "x", body: "y" });
		expect(reply.result?.isError).toBe(true);
		expect(text(reply)).toContain("Try again");
		expect(text(reply)).not.toContain("KV is down"); // no internal details for the model
	});

	it("tells the model to start again when a cursor is rejected", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		vi.spyOn(env.NOTES, "list").mockRejectedValueOnce(new Error("invalid cursor"));
		const reply = await callTool("list_notes", { cursor: "not-a-real-cursor" });
		expect(reply.result?.isError).toBe(true);
		expect(text(reply)).toContain("without a cursor");
	});

	it("reports a damaged note instead of crashing", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		const id = "11111111-1111-4111-8111-111111111111";
		await env.NOTES.put(`note:${id}`, "this is not JSON");
		const reply = await callTool("get_note", { id });
		expect(reply.result?.isError).toBe(true);
		expect(text(reply)).toContain("damaged");
	});

	it("declares the right annotations and output schemas", async () => {
		const response = await rpc("tools/list", {});
		const reply = (await response.json()) as {
			result: { tools: { name: string; annotations?: Record<string, boolean>; outputSchema?: unknown }[] };
		};
		const tools = new Map(reply.result.tools.map((t) => [t.name, t]));

		// Hosts use these hints to decide what to auto-approve and what to confirm.
		expect(tools.get("list_notes")?.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false });
		expect(tools.get("get_note")?.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false });
		expect(tools.get("create_note")?.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false });
		expect(tools.get("delete_note")?.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: true });
		for (const tool of tools.values()) expect(tool.outputSchema).toBeDefined();
	});
});

type RpcReply<T> = { result?: T; error?: { code: number; message: string; data?: unknown } };

async function request<T>(method: string, params: Record<string, unknown>, name?: string): Promise<RpcReply<T>> {
	return (await rpc(method, params, name)).json() as Promise<RpcReply<T>>;
}

// Creates a note and returns its id.
async function createNote(args: Record<string, unknown>): Promise<string> {
	const reply = await callTool("create_note", args);
	return (reply.result?.structuredContent?.note as { id: string }).id;
}

describe("tags", () => {
	it("saves tags in lowercase without repeats, and returns them from every read", async () => {
		const id = await createNote({ title: "Acme call", body: "x", tags: ["Acme", " acme ", "June order"] });
		const tags = ["acme", "june order"];
		const read = await callTool("get_note", { id });
		expect(read.result?.structuredContent?.note).toMatchObject({ kind: "general", tags });
		expect(text(read)).toContain("tags: acme, june order");
		const listed = await callTool("list_notes", {});
		expect(listed.result?.structuredContent?.notes).toContainEqual(expect.objectContaining({ id, tags }));
	});

	it("gives a note without tags an empty list, and refuses too many", async () => {
		const id = await createNote({ title: "Plain", body: "x" });
		const read = await callTool("get_note", { id });
		expect(read.result?.structuredContent?.note).toMatchObject({ tags: [] });
		expect(text(read)).not.toContain("tags:");
		const tooMany = await callTool("create_note", { title: "x", body: "y", tags: ["a", "b", "c", "d", "e", "f"] });
		expect(refused(tooMany)).toBe(true);
	});

	it("filters by tag, whatever its case", async () => {
		const acme = await createNote({ title: "Acme order", body: "x", tags: ["filter-acme"] });
		const other = await createNote({ title: "Other order", body: "x", tags: ["filter-other"] });
		const listed = async (tag: string) => {
			const reply = await callTool("list_notes", { tag, limit: 50 });
			return (reply.result?.structuredContent?.notes as { id: string }[]).map((n) => n.id);
		};
		expect(await listed("Filter-ACME")).toEqual([acme]);
		expect(await listed("filter-other")).toEqual([other]);
		expect(await listed("filter-nobody")).toEqual([]);
	});

	it("fits the longest title and tags in KV metadata", async () => {
		// Each of these characters takes 3 bytes, the most a single character unit can.
		const tags = ["一", "二", "三", "四", "五"].map((c) => c.repeat(30));
		const reply = await callTool("create_note", { title: "字".repeat(100), body: "x", tags });
		expect(reply.result?.isError).toBeFalsy();
	});
});

describe("notes as resources", () => {
	afterEach(() => vi.restoreAllMocks());

	it("offers the note://{id} template", async () => {
		const reply = await request<{ resourceTemplates: unknown[] }>("resources/templates/list", {});
		expect(reply.result?.resourceTemplates).toEqual([expect.objectContaining({ uriTemplate: "note://{id}" })]);
	});

	it("lists a note, reads its text, and drops it once deleted", async () => {
		const id = await createNote({ title: "Attach me", body: "The full text.", tags: ["acme"] });
		const uri = `note://${id}`;
		type Listed = { resources: { uri: string; title: string }[] };

		const listed = await request<Listed>("resources/list", {});
		expect(listed.result?.resources).toContainEqual(expect.objectContaining({ uri, title: "Attach me" }));
		expect(JSON.stringify(listed)).not.toContain("The full text."); // the list stays small

		const read = await request("resources/read", { uri }, uri);
		expect(read.result).toMatchObject({
			contents: [{ uri, mimeType: "text/plain", text: "The full text." }],
			ttlMs: 0,
			cacheScope: "private",
		});

		await callTool("delete_note", { id });
		const after = await request<Listed>("resources/list", {});
		expect(after.result?.resources.map((r) => r.uri)).not.toContain(uri);
	});

	it("lists the newest 100 notes, newest first", async () => {
		const at = (n: number) => new Date(Date.UTC(2030, 0, 1, 0, n)).toISOString();
		for (let n = 0; n < 101; n++) {
			const metadata = { title: `Note ${n}`, kind: "general", tags: [], createdAt: at(n) };
			await env.NOTES.put(`note:${crypto.randomUUID()}`, "{}", { metadata });
		}
		const listed = await request<{ resources: { title: string }[] }>("resources/list", {});
		const titles = listed.result?.resources.map((r) => r.title) ?? [];
		expect(titles).toHaveLength(100);
		expect(titles[0]).toBe("Note 100");
		expect(titles).not.toContain("Note 0");
	});

	it("answers a missing or malformed note with a not-found error", async () => {
		for (const uri of ["note://00000000-0000-4000-8000-000000000000", "note://not-a-uuid"]) {
			const reply = await request("resources/read", { uri }, uri);
			expect(reply.error).toMatchObject({ code: -32602, data: { uri } });
		}
	});

	it("hides internal details when KV fails", async () => {
		vi.spyOn(console, "error").mockImplementation(() => {});
		vi.spyOn(env.NOTES, "list").mockRejectedValueOnce(new Error("KV is down"));
		const reply = await request("resources/list", {});
		expect(reply.error?.code).toBe(-32603);
		expect(reply.error?.message).not.toContain("KV is down");
	});

	it("tells an open subscriptions/listen stream when a note is created or deleted", async () => {
		// Here we call our fetch handler directly, so the stream and the tool calls share one
		// request context. The test runtime stops separate requests from waking each other's
		// streams; cf dev doesn't, as the two curl commands for this step show.
		const send = (method: string, params: Record<string, unknown>, name?: string) =>
			worker.fetch(buildRequest(method, params, name), env, createExecutionContext());
		const response = await send("subscriptions/listen", { notifications: { resourcesListChanged: true } });
		expect(response.headers.get("content-type")).toContain("text/event-stream");
		const reader = response.body!.getReader();
		const decoder = new TextDecoder();
		let seen = "";
		// Reads the stream until `text` has appeared in it `count` times.
		const waitFor = async (text: string, count: number) => {
			while (seen.split(text).length - 1 < count) {
				const { value, done } = await reader.read();
				if (done) throw new Error(`stream ended early: ${seen}`);
				seen += decoder.decode(value, { stream: true });
			}
		};
		await waitFor("notifications/subscriptions/acknowledged", 1);
		const changed = "notifications/resources/list_changed";
		expect(seen).not.toContain(changed);

		const created = await send(
			"tools/call",
			{ name: "create_note", arguments: { title: "Ping", body: "x" } },
			"create_note",
		);
		const { result } = (await created.json()) as { result: { structuredContent: { note: { id: string } } } };
		await waitFor(changed, 1);
		await send("tools/call", { name: "delete_note", arguments: { id: result.structuredContent.note.id } }, "delete_note");
		await waitFor(changed, 2);
		await reader.cancel();
	});
});

describe("summarize_notes prompt", () => {
	type PromptReply = { messages: { role: string; content: { type: string; text: string } }[] };
	const getPrompt = (args: Record<string, unknown>) =>
		request<PromptReply>("prompts/get", { name: "summarize_notes", arguments: args }, "summarize_notes");

	it("is listed with one optional argument", async () => {
		const reply = await request<{ prompts: unknown[] }>("prompts/list", {});
		expect(reply.result?.prompts).toEqual([
			expect.objectContaining({
				name: "summarize_notes",
				arguments: [expect.objectContaining({ name: "tag", required: false })],
			}),
		]);
	});

	it("covers the last seven days and names the tools to use", async () => {
		const reply = await getPrompt({});
		expect(reply.result?.messages).toHaveLength(1);
		const message = reply.result!.messages[0]!;
		expect(message.role).toBe("user");
		expect(message.content.text).toContain("Call list_notes.");
		expect(message.content.text).toContain("get_note");
		expect(message.content.text).toContain("note://");
		// The cutoff is an exact time, seven days back (give or take a minute for a slow test).
		const since = Date.parse(/on or after (\S+Z)/.exec(message.content.text)![1]!);
		expect(Math.abs(Date.now() - 7 * 24 * 60 * 60 * 1000 - since)).toBeLessThan(60_000);
	});

	it("passes a tag on to list_notes, in lowercase", async () => {
		const reply = await getPrompt({ tag: " Acme " });
		expect(reply.result?.messages[0]?.content.text).toContain('Call list_notes with tag "acme".');
	});

	it("treats a blank tag as no tag", async () => {
		for (const tag of ["", "   "]) {
			const reply = await getPrompt({ tag });
			expect(reply.result?.messages[0]?.content.text).toContain("Call list_notes.");
		}
	});

	it("refuses a tag that is too long", async () => {
		const reply = await getPrompt({ tag: "x".repeat(31) });
		expect(reply.error?.code).toBe(-32602);
	});
});
