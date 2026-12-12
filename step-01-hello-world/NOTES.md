# Step 01: Hello World

**Live MCP URL:** https://learn-mcp-step-01.aimon-mcp.workers.dev/mcp

A minimal remote MCP server on Cloudflare Workers, with two read-only tools: `greet` (takes a required `name`) and `get_time` (takes an optional IANA `timezone`, UTC by default). It is stateless: `src/index.ts` creates the `createMcpHandler` handler once, and the handler calls `createServer()` in `src/server.ts` to build a fresh `McpServer` for every request.

## Run it locally

```bash
cd step-01-hello-world
npm install
npm run dev          # serves http://localhost:5173/mcp
```

Then test it with the MCP Inspector in a second terminal:

```bash
npx @modelcontextprotocol/inspector
```

Open the link it prints, choose **Streamable HTTP**, enter `http://localhost:5173/mcp`, click **Connect**, then **Tools → List Tools** and run each tool.

## Test it

```bash
npm run typecheck    # generates Worker types, then type-checks with TypeScript 7
npm test             # Vitest in the Workers runtime: 20 concurrent greet calls, each gets its own name
npm run check        # lint and format check (README.md is excluded, because the bootcamp owns it)
```

## Deploy it

Claude runs these, and I approve them:

```bash
npx cf auth login    # device login: approve the code in the browser within 5 minutes
npm run deploy       # cf deploy: builds with Vite and publishes learn-mcp-step-01
```

The first deploy on a new account needs a workers.dev subdomain, set once in the Cloudflare dashboard under **Workers & Pages** (mine is `aimon-mcp`).

## Connect it

- **Claude:** Customize → Connectors → + Add → Add custom connector, paste the URL, Sign-in method **No sign-in**. Added once to the account, it works in claude.ai, Claude Desktop and the mobile apps. See `claude.png`.
- **ChatGPT:** ChatGPT Plugins → + → Add custom MCP server, paste the URL, **No authentication**, Create as a plugin, then install it and call it with `@`. See `chatgpt.png`.

## Practice

Practice: _(my answers, written before opening the answers)_

## Reflection

- What I learned:1. I learned how to build and deploy a remote MCP server on Cloudflare Workers, keeping request handlers stateless while isolating McpServer instances per request to prevent concurrency bugs and sync tools across web and mobile.
- What was hard, and how I got past it: 2.  Untangling subtle infrastructure and runtime traps—like UTC vs. PKT compatibilityDate rules, why claude.ai needs a public HTTPS URL instead of localhost, and how module-level variables cause race conditions—until the whole architecture clicked.
- What I will learn next on my own: 1. Next, I will write concurrency-aware integration tests to catch shared-state regressions early and explore adding authentication or persistent storage to my MCP tools.
