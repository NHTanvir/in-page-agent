// biome-ignore-all lint/style/noNonNullAssertion: tests assert on elements they just created
// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { InPageAgent } from "../src/index.ts";
import { ladderOf } from "../src/record.ts";
import { relayFetch } from "../src/relay/fetch.ts";
import { snapshot } from "../src/snapshot.ts";

const page = (html: string): Document => {
  document.body.innerHTML = html;
  return document;
};

describe("snapshot", () => {
  it("lists inputs, links, downloads and shadow DOM; skips hidden and data-agent=deny", () => {
    const d = page(
      '<label for="c">Company</label><input id="c" value="ACME"><a href="/pricing">Pricing</a><a href="/r.pdf" download>Download report</a><button hidden>Ghost</button><button data-agent="deny">Secret</button><div id="h"></div>',
    );
    (d.getElementById("h") as HTMLElement).attachShadow({ mode: "open" }).innerHTML =
      "<button>Inside</button>";
    const lines = snapshot(d).items.map((i) => i.line);
    expect(lines.some((l) => l.includes('textbox "Company" = "ACME"'))).toBe(true);
    expect(lines.some((l) => l.includes('link "Pricing" → /pricing'))).toBe(true);
    expect(lines.some((l) => l.includes('"Download report"') && l.includes("download"))).toBe(true);
    expect(lines.some((l) => l.includes("Inside"))).toBe(true);
    expect(lines.join("\n")).not.toMatch(/Ghost|Secret/);
  });
});

describe("agent", () => {
  it("replay stops when the role or name changed", async () => {
    const d = page('<button data-testid="x">Save</button>');
    const ladder = ladderOf(d.querySelector("button") as Element);
    const agent = new InPageAgent({ endpoint: "/x", document: d });
    d.querySelector("button")!.textContent = "Delete";
    const r = await agent.replay([{ action: "click", target: ladder }]);
    expect(r.ok).toBe(false);
    expect(r.error).toContain("changed");
  });

  it("runs a scripted model: types, clicks, records, and replays", async () => {
    const d = page('<label for="n">Name</label><input id="n"><button id="b">Send</button><p id="o"></p>');
    d.getElementById("b")?.addEventListener("click", () => {
      d.getElementById("o")!.textContent = `hi ${(d.getElementById("n") as HTMLInputElement).value}`;
    });
    const calls = [
      { name: "type", args: { id: 1, text: "Ada" } },
      { name: "click", args: { id: 2 } },
      { name: "done", args: { summary: "sent" } },
    ];
    const fetchImpl = (async () => {
      const c = calls.shift() as { name: string; args: unknown };
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: "",
                tool_calls: [{ id: "c", function: { name: c.name, arguments: JSON.stringify(c.args) } }],
              },
            },
          ],
        }),
        { status: 200 },
      );
    }) as typeof fetch;
    const agent = new InPageAgent({
      endpoint: "/relay",
      document: d,
      fetch: fetchImpl,
      confirmHandler: () => true,
    });
    const run = await agent.execute("say hi");
    expect(run.ok).toBe(true);
    expect(d.getElementById("o")?.textContent).toBe("hi Ada");
    d.getElementById("o")!.textContent = "";
    (d.getElementById("n") as HTMLInputElement).value = "";
    const rep = await agent.replay(run.script);
    expect(rep.ok).toBe(true);
    expect(d.getElementById("o")?.textContent).toBe("hi Ada");
  });

  it("a destructive label needs a yes, and an allowlist can forbid form submits", async () => {
    const d = page('<form><button type="submit">Delete everything</button></form>');
    let asked = 0;
    const fetchImpl = (async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: "",
                tool_calls: [{ id: "c", function: { name: "click", arguments: '{"id":1}' } }],
              },
            },
          ],
        }),
        { status: 200 },
      )) as typeof fetch;
    const a1 = new InPageAgent({
      endpoint: "/r",
      document: d,
      fetch: fetchImpl,
      maxSteps: 1,
      confirmHandler: () => {
        asked++;
        return false;
      },
    });
    await a1.execute("x");
    expect(asked).toBe(1);
    const a2 = new InPageAgent({
      endpoint: "/r",
      document: d,
      fetch: fetchImpl,
      maxSteps: 1,
      allow: ["click"],
      confirmHandler: () => true,
    });
    const events: string[] = [];
    a2.on("step", (s) => events.push(String((s as { detail: string }).detail)));
    await a2.execute("x");
    expect(events).toEqual([]);
  });
});

describe("relay", () => {
  it("adds the key, rejects an unlisted model, caps tokens and rate-limits", async () => {
    let seen: { auth: string | null; body: Record<string, unknown> } | null = null;
    const relay = relayFetch({
      baseUrl: "https://llm.test/v1",
      apiKey: "sk-secret",
      models: ["m1"],
      maxTokens: 100,
      perMinute: 3,
      fetch: (async (_u: string, init: RequestInit) => {
        seen = {
          auth: (init.headers as Record<string, string>).authorization ?? null,
          body: JSON.parse(String(init.body)),
        };
        return new Response('{"ok":true}', { status: 200 });
      }) as typeof fetch,
    });
    const post = (b: unknown) =>
      relay(new Request("http://x/relay", { method: "POST", body: JSON.stringify(b) }));
    expect((await post({ model: "other", messages: [] })).status).toBe(400);
    expect((await post({ model: "m1", messages: [], max_tokens: 99999, evil: 1 })).status).toBe(200);
    expect(seen).toMatchObject({ auth: "Bearer sk-secret" });
    expect((seen as unknown as { body: Record<string, unknown> }).body).toMatchObject({
      max_tokens: 100,
      stream: false,
    });
    expect((seen as unknown as { body: Record<string, unknown> }).body.evil).toBeUndefined();
    expect((await post({ messages: [] })).status).toBe(200);
    expect((await post({ messages: [] })).status).toBe(429);
  });
});
