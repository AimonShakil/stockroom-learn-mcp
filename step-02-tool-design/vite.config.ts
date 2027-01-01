import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite-plus";

export default defineConfig({
	plugins: [cloudflare()],
	// The bootcamp owns README.md, so the formatter must never rewrite it.
	fmt: { useTabs: true, ignorePatterns: ["README.md"] },
	lint: {
		options: { typeAware: true, typeCheck: true },
	},
});
