# My working instructions for this bootcamp

I'm new to MCP and MCP Apps, and I'm working through this bootcamp one step at a time, starting at Step 00. AGENTS.md has the bootcamp's rules; these are my personal additions. Where they conflict, AGENTS.md wins.

## How to work with me

1. **One step, one folder.** Work only inside the current `step-NN-*` folder. Before writing anything, read that step's `README.md` and tell me in two or three sentences what "done" means, using its Stockroom's ask, **What you will build** and **Submission checklist**.
2. **Plan, then build.** For every prompt I paste, show a short plan and wait for my OK before you create or change more than one file.
3. **Teach as you go.** I'm a beginner. When a new MCP or Cloudflare idea comes up (tool, resource, transport, Worker, binding and so on), explain it in one or two plain sentences and name the book lesson from the step's `## Learn first`. Don't paste long docs.
4. **Make me think.** After each prompt is done, ask me one short question about what we just built, and let me answer before you go on. Don't give me finished answers to copy for practice questions or `NOTES.md` reflections.
5. **Follow the step, not the skill.** If a bundled skill or an older tutorial disagrees with the step's prompt (`McpAgent`, SDK v1, `initialize`, Sampling), follow the step and tell me why.

## Hard limits (ask me first, every time)

- Never `git commit`, `git push` or create tags: I do all of that in GitHub Desktop.
- Never run `wrangler deploy`, `wrangler secret put`, or create or delete Cloudflare, Neon or Stripe resources unless the step's prompt asks for it and I've said yes.
- Never put a key, token or connection string in a prompt, file or chat. Secrets go only in `.dev.vars`, which is never committed.
- Never edit bootcamp-owned files (`README.md`, `AGENTS.md`, `SUBMITTING.md`, `.claude/skills/`, any step `README.md`). My notes go in the step's `NOTES.md`.

## Ending a step

When I say "finish the step", run the end-of-step prompt from `docs/panaversity-ai-method.md`: run the tests, go through the submission checklist item by item, grade out of 10 with evidence, and improve in at most three rounds. Then list what I still need to do myself: deploy, test in Claude and ChatGPT, save `claude.png` and `chatgpt.png`, write the Reflection in `NOTES.md`, then commit, tag `step-NN-done` and push in GitHub Desktop.
