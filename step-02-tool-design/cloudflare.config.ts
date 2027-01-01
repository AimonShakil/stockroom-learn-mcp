import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		// Each step deploys as its own Worker, so earlier steps stay live while they are graded.
		name: "learn-mcp-step-02",
		// Today's date in UTC. Node.js compatibility is on by default from 2026-08-04, so no nodejs_compat flag.
		compatibilityDate: "2026-12-13",
		entrypoint,
		env: {
			// The notes live in Workers KV, not in memory: every copy of the Worker can read them.
			// The id is not a secret. cf dev and the tests use a local simulated namespace instead.
			NOTES: bindings.kv({ id: "0d2c659e18c745bcb1c2e02b4dd37413" }),
		},
	},
});
