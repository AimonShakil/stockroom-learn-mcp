import { env, exports } from "cloudflare:workers";
import { afterEach, describe, expect, it, vi } from "vitest";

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

// Sends one JSON-RPC request through the real Worker. A real client always sends
// Host (the handler checks it), and the spec wants the method (and tool name) in
// headers too, matching the body.
async function rpc(method: string, params: Record<string, unknown>, name?: string): Promise<Response> {
	return exports.default.fetch("http://localhost/mcp", {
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
