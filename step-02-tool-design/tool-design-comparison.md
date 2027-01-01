# Tool design: a bad `save` against a good `create_note`

Both tools store a note in Workers KV. The good one is `create_note` in `src/server.ts`. The bad one is `save` in `src/bad-create-note.ts`, a teaching example that is not registered on the server.

The model never sees our code. Before it calls a tool, it sees only the tool's **name, description, input schema and annotations**, so those decide whether it picks the right tool and fills it in correctly.

| | Bad: `save` | Good: `create_note` |
| --- | --- | --- |
| Name | `save`: save what? | `create_note`: a verb and the thing it acts on |
| Description | None | Says what it does, when to use it (write down, save, remember), what it returns, and that there is no update tool |
| Fields | `t`, `b`, `type`, with no descriptions | `title`, `body`, `kind`, each with a `.describe()` and an example |
| Limits | None: an empty title or a 2 MB body gets through | Title 1–100 characters, body 1–5,000, both trimmed |
| Kind | Free text: `"phone call"`, `"Todo"`, `"to-do"` all get through | An enum of five kinds, with a default |
| Annotations | None, so the host assumes it may destroy data | Not read-only, not destructive, not idempotent, closed world |
| Reply | `"ok"` | A text summary plus `structuredContent` with the new id |
| Errors | A KV failure throws | A recoverable message: "Try again in a moment." |

## Why the good version is called correctly more often

- **Picking the tool.** The model matches the user's words to names and descriptions. "Save" fits any request to store anything, so with more tools connected it gets picked for the wrong job, or passed over for the right one. "Create a note … when the user asks you to write down, save, remember or record something" matches what users actually say.
- **Filling it in.** With no descriptions, the model has to guess what `t` and `b` mean. Clear names and `.describe()` text, with examples, remove the guess.
- **Catching mistakes early.** Limits and the enum let the SDK reject bad input before our code runs, and its error names the field, so the model fixes it and retries. The loose schema lets bad data in quietly, and the mess shows up later as notes that can't be filtered by kind.
- **The next call.** `create_note` returns the id, so "now delete that note" works. After `"ok"`, the model has nothing to refer to.
- **Safety and approvals.** The hints let the host treat each tool the right way. With no hints, `save` is treated as possibly destructive, so the user may be asked to confirm every note.

Read more: book lesson [17.2 How does the model pick the right tool?](https://agentfactory.panaversity.org/building-ai-workers/connectors-and-mcp/a-tool-is-its-description/), lesson [17.3 What should a tool say when it fails?](https://agentfactory.panaversity.org/building-ai-workers/connectors-and-mcp/errors-that-say-what-to-do-next/), and the `build-mcp-server` skill's `references/tool-design.md`.
