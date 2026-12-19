# in-page-agent: add an AI agent to your web page that clicks, types and replays

```ts
import { InPageAgent } from "in-page-agent";
const agent = new InPageAgent({ endpoint: "/api/agent-llm", confirm: /delete|remove|pay|transfer/i, ui: true });
agent.on("step", (s) => console.log(s.action, s.target));
const run = await agent.execute("Create an invoice for ACME, net 30, 3 hours of consulting");
await agent.replay(run.script);            // the same steps later, no model call
```

```ts
// server: any fetch-style runtime (Next.js route, Workers, Deno, Bun)
import { relayFetch } from "in-page-agent/relay";
export const POST = relayFetch({ baseUrl: process.env.LLM_BASE_URL!, apiKeyEnv: "LLM_API_KEY", models: ["<model-id>"], maxTokens: 2048 });
// node:http:  import { relayNode } from "in-page-agent/relay/node";  http.createServer(relayNode({...})).listen(8787)
```

- **No API key in the browser.** The client takes an `endpoint`. The relay (about 60 lines) adds the key from the server's environment, allowlists models, caps `max_tokens`, forwards only known fields, and rate-limits per IP.
- **Finds what users see.** The snapshot reads open shadow roots and same-origin iframes and lists inputs, contenteditable, `[role=...]` widgets and `a[download]`, with accessible names (aria-labelledby, aria-label, label, placeholder, title/alt, text). Lines look like `[12] button "Download report" (download, in view)`, `[13] textbox "Company" = "ACME"`, `[14] link "Pricing" → /pricing`. Ids live in the snapshot, nothing is written to the DOM.
- **Record once, replay without the model.** Each run returns a script with a selector ladder (`data-testid`, role + name, id, CSS path). `replay()` re-finds each target, verifies role and name, and stops on a mismatch.
- **User takeover.** `pause()` / `resume()` and a Take over button; after a resume the agent observes the page again, and a model answer that arrived during the takeover is discarded.
- **Owner guardrails.** `data-agent="deny"` hides elements and makes them non-actionable; `allow: ["click","type"]` limits actions (`submit` for form buttons); a confirm regex asks before matching labels; `origins` locks the agent to your origin.
- **Small.** No runtime dependencies; the build fails if the browser bundle exceeds 15 KB gzip.

## Limits

- Not run in a real browser yet: the DOM code is type-checked and was written for happy-dom and Chromium; Playwright end-to-end tests are not set up.
- Same-origin only; no cross-origin iframes, no screenshots or vision, no extension, no streaming relay.
- The relay's rate limit is in memory, per instance.

MIT licensed.
