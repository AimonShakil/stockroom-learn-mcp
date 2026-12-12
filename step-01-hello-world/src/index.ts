import { createMcpHandler } from "agents/mcp/server";
import { createServer } from "./server.ts";

// Created once, when the Worker starts. That is safe because the handler holds
// no request data: it only calls createServer() for each request it answers.
// It serves MCP over Streamable HTTP at /mcp (its default route).
const handler = createMcpHandler(createServer, { route: "/mcp" });

// Export an object with fetch rather than the handler itself, as Cloudflare's
// handler API docs advise.
export default {
	fetch(request, env, ctx) {
		return handler(request, env, ctx);
	},
} satisfies ExportedHandler;
