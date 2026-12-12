import { McpServer } from "@modelcontextprotocol/server";

// The factory: the handler calls this once for EVERY request, so each request
// gets its own fresh server and no request can see another's data.
// Tools are registered here (greet and get_time come in the next prompt).
export function createServer(): McpServer {
	const server = new McpServer({
		name: "learn-mcp-step-01",
		version: "1.0.0",
	});

	return server;
}
