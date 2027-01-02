import { createMcpHandler, type StatelessMcpHandler } from "agents/mcp/server";
import { createServer } from "./server.ts";

// Created once, when the Worker starts. That is safe because the handler holds
// no note data: it calls createServer() for each request it answers, and keeps only
// the open subscriptions/listen streams, so notify can reach them.
// It serves MCP over Streamable HTTP at /mcp (its default route).
const handler: StatelessMcpHandler = createMcpHandler(
	// Each request's server is thrown away afterwards, but the handler (and the streams it
	// holds open) stays. So a tool announces a change through the handler, not its server.
	() => createServer({ onNotesChanged: () => handler.notify.resourcesChanged() }),
	{ route: "/mcp" },
);

// Export an object with fetch rather than the handler itself, as Cloudflare's
// handler API docs advise.
export default {
	fetch(request, env, ctx) {
		return handler(request, env, ctx);
	},
} satisfies ExportedHandler;
