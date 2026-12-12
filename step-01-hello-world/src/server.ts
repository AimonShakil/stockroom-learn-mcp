import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

// The factory: the handler calls this once for EVERY request, so each request
// gets its own fresh server and no request can see another's data.
export function createServer(): McpServer {
	const server = new McpServer({
		name: "learn-mcp-step-01",
		version: "1.0.0",
	});

	// greet: the model reads the name, description and schema to decide when to call it,
	// so they are written for the model, like a prompt.
	server.registerTool(
		"greet",
		{
			title: "Greet someone",
			description:
				"Greet a person by name with a short, friendly message. Use this when the user asks you to say hello to, welcome or greet someone.",
			inputSchema: z.object({
				name: z
					.string()
					.trim()
					.min(1)
					.max(100)
					.describe('The name of the person to greet, for example "Aimon".'),
			}),
			outputSchema: z.object({
				greeting: z.string().describe("The greeting message."),
			}),
			// It only builds a string: no side effects, same answer every time, nothing outside the server.
			annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
		},
		async ({ name }) => {
			const greeting = `Hello, ${name}! Welcome to Stockroom.`;
			// Structured content for programs, plus a short text summary for the model.
			return {
				content: [{ type: "text", text: greeting }],
				structuredContent: { greeting },
			};
		},
	);

	// get_time: a second tool, so you can watch the model choose between tools.
	server.registerTool(
		"get_time",
		{
			title: "Get the current time",
			description:
				'Get the current date and time, optionally in a given time zone. Use this when the user asks what time or date it is, anywhere in the world. Pass an IANA time zone such as "Asia/Karachi" or "Europe/London"; without one, the time is given in UTC.',
			inputSchema: z.object({
				timezone: z
					.string()
					.trim()
					.min(1)
					.max(64)
					.optional()
					.describe('An IANA time zone name, for example "Asia/Karachi". Leave it out for UTC.'),
			}),
			outputSchema: z.object({
				timezone: z.string().describe("The IANA time zone used."),
				localTime: z
					.string()
					.describe("The current date and time in that time zone, readable by people."),
				utc: z.string().describe("The same moment as an ISO 8601 timestamp in UTC."),
			}),
			// Reads the clock only. Not idempotent: the answer changes every second.
			annotations: { readOnlyHint: true, openWorldHint: false },
		},
		async ({ timezone }) => {
			const zone = timezone ?? "UTC";
			const now = new Date();

			let localTime: string;
			try {
				localTime = new Intl.DateTimeFormat("en-GB", {
					timeZone: zone,
					dateStyle: "full",
					timeStyle: "long",
				}).format(now);
			} catch {
				// Intl throws a RangeError for an unknown zone. Return a clear error the model
				// can recover from (ask again with a valid zone) instead of crashing the call.
				return {
					isError: true,
					content: [
						{
							type: "text",
							text: `"${zone}" is not a valid IANA time zone. Use a name such as "Asia/Karachi", "America/New_York" or "UTC".`,
						},
					],
				};
			}

			const result = { timezone: zone, localTime, utc: now.toISOString() };
			return {
				content: [{ type: "text", text: `It is ${localTime} (${zone}).` }],
				structuredContent: result,
			};
		},
	);

	return server;
}
