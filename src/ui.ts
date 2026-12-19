import type { InPageAgent } from "./index.ts";

/** An optional panel inside a shadow root, so page styles cannot reach it and it cannot reach the page's styles. */
export function mountPanel(agent: InPageAgent, doc: Document): () => void {
  const host = doc.createElement("div");
  host.setAttribute("data-agent", "deny");
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = `<style>
    .p{position:fixed;right:12px;bottom:12px;width:300px;font:13px system-ui,sans-serif;background:#fff;color:#1d2024;border:1px solid #999;border-radius:8px;padding:8px;z-index:2147483647;box-shadow:0 4px 16px #0004}
    textarea{width:100%;box-sizing:border-box}.log{max-height:140px;overflow:auto;margin-top:6px}button{margin:4px 4px 0 0}
  </style><div class="p"><textarea rows="2" placeholder="What should I do on this page?"></textarea><button data-a="run">Run</button><button data-a="stop">Stop</button><button data-a="take">Take over</button><div class="log" role="log"></div></div>`;
  const $ = <T extends Element>(s: string): T => root.querySelector(s) as T;
  const log = $<HTMLElement>(".log");
  const line = (t: string): void => {
    const d = doc.createElement("div");
    d.textContent = t;
    log.prepend(d);
  };
  const offs = [
    agent.on("step", (s) =>
      line(
        `${(s as { step: number; action: string; target: string }).step}. ${(s as { action: string }).action} ${(s as { target: string }).target}`,
      ),
    ),
    agent.on("done", (r) => line(`done: ${(r as { summary: string }).summary}`)),
    agent.on("pause", () => ($<HTMLButtonElement>('[data-a="take"]').textContent = "Resume")),
    agent.on("resume", () => ($<HTMLButtonElement>('[data-a="take"]').textContent = "Take over")),
  ];
  root.addEventListener("click", (e) => {
    const a = (e.target as HTMLElement).dataset?.a;
    if (a === "run")
      void agent.execute($<HTMLTextAreaElement>("textarea").value).catch((err: Error) => line(err.message));
    if (a === "stop") agent.stop();
    if (a === "take") agent.paused ? agent.resume() : agent.pause();
  });
  doc.body.append(host);
  return () => {
    for (const o of offs) o();
    host.remove();
  };
}
