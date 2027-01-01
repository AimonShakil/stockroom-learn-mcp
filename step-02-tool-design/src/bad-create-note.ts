// TEACHING EXAMPLE ONLY: a deliberately badly designed copy of create_note.
// It is NOT registered in server.ts, so it never reaches the deployed server.
// Compare it with create_note in server.ts; tool-design-comparison.md explains each flaw.
import { env } from "cloudflare:workers";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";

export function registerBadCreateNote(server: McpServer): void {
	server.registerTool(
		// Flaw 1: a vague name. Save what? A note, a file, a setting? It competes with any
		// tool that stores anything.
		"save",
		{
			// Flaw 2: no title and no description. The model has only the name to go on.
			// Flaw 3: a loose schema. Cryptic field names, no .describe() text, no length
			// limits, and a free-text "type" instead of an enum, so "phone call" gets in.
			inputSchema: z.object({
				t: z.string(),
				b: z.string().optional(),
				type: z.string().optional(),
			}),
			// Flaw 4: no outputSchema and no annotations. The host must assume the worst:
			// that this tool may write and destroy data.
		},
		async ({ t, b, type }) => {
			// Flaw 6: no try/catch, so a KV failure throws an opaque error with no next step.
			// It also skips the metadata, so list_notes would not show these notes properly.
			const id = crypto.randomUUID();
			await env.NOTES.put(`note:${id}`, JSON.stringify({ id, title: t, body: b, kind: type }));
			// Flaw 5: a bare "ok". No id, so a follow-up such as "delete that note" can't work.
			return { content: [{ type: "text", text: "ok" }] };
		},
	);
}
