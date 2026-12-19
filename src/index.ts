import * as act from "./actions.ts";
import { type RunResult, runLoop } from "./loop.ts";
import { check, originOk, type PolicyOptions } from "./policy.ts";
import type { Script, Step } from "./record.ts";
import { find } from "./record.ts";
import { mountPanel } from "./ui.ts";

export type { ActionName, PolicyOptions } from "./policy.ts";
export type { Script, Step } from "./record.ts";

export interface AgentOptions extends PolicyOptions {
  /** Your relay URL. The browser never sees an API key. */
  endpoint: string;
  model?: string;
  headers?: Record<string, string>;
  maxSteps?: number;
  /** Mount the small control panel (task box, Stop, Take over). */
  ui?: boolean;
  confirmHandler?: (message: string) => boolean | Promise<boolean>;
  fetch?: typeof fetch;
  document?: Document;
}

export type AgentEvent = "step" | "pause" | "resume" | "done";
type Handler = (data: unknown) => void;

export interface Run extends RunResult {
  task: string;
}

export class InPageAgent {
  private handlers = new Map<string, Set<Handler>>();
  private ctl: AbortController | null = null;
  private gateWaiters: (() => void)[] = [];
  private epochN = 0;
  paused = false;
  private doc: Document;
  private off: (() => void) | null = null;

  constructor(private o: AgentOptions) {
    this.doc = o.document ?? document;
    if (o.ui) this.off = mountPanel(this, this.doc);
  }

  on(event: AgentEvent, h: Handler): () => void {
    const set = this.handlers.get(event) ?? new Set();
    set.add(h);
    this.handlers.set(event, set);
    return () => set.delete(h);
  }

  private emit = (event: string, data: unknown): void => {
    for (const h of this.handlers.get(event) ?? []) h(data);
  };

  pause(): void {
    if (this.paused) return;
    this.paused = true;
    this.emit("pause", {});
  }

  /** The loop observes the page again after a resume: nothing is done with ids from before the takeover. */
  resume(): void {
    if (!this.paused) return;
    this.paused = false;
    this.epochN++;
    for (const w of this.gateWaiters.splice(0)) w();
    this.emit("resume", {});
  }

  stop(): void {
    this.ctl?.abort();
    this.resume();
  }

  destroy(): void {
    this.stop();
    this.off?.();
  }

  private gate = (): Promise<void> =>
    this.paused ? new Promise((r) => this.gateWaiters.push(r)) : Promise.resolve();
  private confirm = async (m: string): Promise<boolean> =>
    this.o.confirmHandler ? this.o.confirmHandler(m) : (this.doc.defaultView?.confirm(m) ?? false);

  private guardOrigin(): void {
    if (!originOk(this.o, this.doc.location?.origin ?? ""))
      throw new Error(`this agent is locked to ${this.o.origins?.join(", ")}`);
  }

  async execute(task: string): Promise<Run> {
    this.guardOrigin();
    this.ctl = new AbortController();
    const res = await runLoop({
      doc: this.doc,
      task,
      endpoint: this.o.endpoint,
      model: this.o.model,
      headers: this.o.headers,
      fetchImpl: this.o.fetch ?? fetch.bind(globalThis),
      policy: this.o,
      confirm: this.confirm,
      maxSteps: this.o.maxSteps ?? 25,
      signal: this.ctl.signal,
      gate: this.gate,
      epoch: () => this.epochN,
      emit: this.emit,
    });
    const run: Run = { ...res, task };
    this.emit("done", run);
    return run;
  }

  /** Runs recorded steps without the model. Each target is found again and its role and name verified first. */
  async replay(script: Script | Step[]): Promise<{ ok: boolean; stepsRun: number; error?: string }> {
    this.guardOrigin();
    const steps = Array.isArray(script) ? script : script.steps;
    let n = 0;
    for (const s of steps) {
      await this.gate();
      if (s.action === "scroll") act.scroll(this.doc.defaultView as Window, s.direction ?? "down");
      else if (s.action === "wait_for") {
        const r = await act.waitFor(this.doc, s.text ?? "");
        if (!r.ok) return { ok: false, stepsRun: n, error: r.message };
      } else {
        if (!s.target) return { ok: false, stepsRun: n, error: `step ${n + 1} has no target` };
        const f = find(this.doc, s.target);
        if (!f.ok) return { ok: false, stepsRun: n, error: `step ${n + 1}: ${f.error}` };
        const v = check(this.o, s.action, f.el, s.target.name);
        if (v.kind === "deny") return { ok: false, stepsRun: n, error: `step ${n + 1} refused: ${v.why}` };
        if (v.kind === "confirm" && !(await this.confirm(`${v.why}. Allow ${s.action}?`)))
          return { ok: false, stepsRun: n, error: `step ${n + 1} declined by the user` };
        const r =
          s.action === "click"
            ? act.click(f.el)
            : s.action === "type"
              ? act.type(f.el, s.text ?? "")
              : act.select(f.el, s.value ?? "");
        if (!r.ok) return { ok: false, stepsRun: n, error: `step ${n + 1}: ${r.message}` };
      }
      n++;
      this.emit("step", {
        step: n,
        action: s.action,
        target: s.target ? `${s.target.role} "${s.target.name}"` : "",
        detail: "replayed",
      });
    }
    return { ok: true, stepsRun: n };
  }
}

export const exportScript = (task: string, steps: Step[], origin: string): Script => ({
  version: 1,
  task,
  origin,
  steps,
});
