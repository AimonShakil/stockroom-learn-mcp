import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

// Every request carries its protocol version and client details in _meta,
// because the 2026-07-28 spec has no initialize handshake and no sessions.
const META = {
	"io.modelcontextprotocol/protocolVersion": "2026-07-28",
	"io.modelcontextprotocol/clientCapabilities": {},
	"io.modelcontextprotocol/clientInfo": { name: "vitest", version: "1.0.0" },
};

// Calls greet through the real Worker (exports.default is our fetch handler),
// exactly as a client would over Streamable HTTP.
async function callGreet(id: number, name: string): Promise<Response> {
	return exports.default.fetch("http://localhost/mcp", {
		method: "POST",
		headers: {
			// A real client always sends Host. This in-process call doesn't, and the
			// handler refuses requests without one (it checks Host against allowed names).
			Host: "localhost",
			"Content-Type": "application/json",
			Accept: "application/json, text/event-stream",
			"MCP-Protocol-Version": "2026-07-28",
			// The spec requires the method and tool name in headers too, matching the body.
			"Mcp-Method": "tools/call",
			"Mcp-Name": "greet",
		},
		body: JSON.stringify({
			jsonrpc: "2.0",
			id,
			method: "tools/call",
			params: { name: "greet", arguments: { name }, _meta: META },
		}),
	});
}

type GreetReply = {
	id: number;
	result: { structuredContent: { greeting: string } };
};

describe("stateless server", () => {
	it("gives each of 20 concurrent greet calls its own name", async () => {
		const names = Array.from({ length: 20 }, (_, i) => `User${i + 1}`);

		// Start all 20 at once, so they overlap inside the same Worker isolate.
		// If any state were shared between requests, replies would get mixed up here.
		const responses = await Promise.all(names.map((name, i) => callGreet(i + 1, name)));

		for (const [i, response] of responses.entries()) {
			expect(response.status).toBe(200);
			const reply = (await response.json()) as GreetReply;
			// The reply must belong to this request (same JSON-RPC id) and carry this name only.
			expect(reply.id).toBe(i + 1);
			expect(reply.result.structuredContent.greeting).toBe(
				`Hello, ${names[i]}! Welcome to Stockroom.`,
			);
		}
	});
});
