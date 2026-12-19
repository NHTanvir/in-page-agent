import { build } from "esbuild";

const shared = { bundle: true, legalComments: "none", target: "es2022" };
await build({
  ...shared,
  entryPoints: ["src/index.ts"],
  outfile: "dist/index.js",
  format: "esm",
  platform: "browser",
  minify: true,
});
await build({
  ...shared,
  entryPoints: ["src/index.ts"],
  outfile: "dist/in-page-agent.global.js",
  format: "iife",
  globalName: "InPageAgentLib",
  platform: "browser",
  minify: true,
});
await build({
  ...shared,
  entryPoints: ["src/relay/fetch.ts"],
  outfile: "dist/relay/fetch.js",
  format: "esm",
  platform: "neutral",
});
await build({
  ...shared,
  entryPoints: ["src/relay/node.ts"],
  outfile: "dist/relay/node.js",
  format: "esm",
  platform: "node",
  external: ["node:*"],
});
