import * as act from "./actions.ts";
import { decide, type Msg, type Reply, SYSTEM } from "./llm.ts";
import { type ActionName, check, type PolicyOptions } from "./policy.ts";
import { ladderOf, type Step } from "./record.ts";
import { render, type Snapshot, snapshot } from "./snapshot.ts";

export interface Ctx {
  doc: Document;
  task: string;
  endpoint: string;
  model?: string;
  headers?: Record<string, string>;
  fetchImpl: typeof fetch;
  policy: PolicyOptions;
  confirm(message: string): Promise<boolean>;
  maxSteps: number;
  signal: AbortSignal;
  /** Resolves when the agent is not paused. */
  gate(): Promise<void>;
  /** Changes every time the user resumes after a takeover. */
  epoch(): number;
  emit(event: string, data: unknown): void;
  /** Overridable for tests: the model call. */
  decideFn?: typeof decide;
}

export interface RunResult {
  ok: boolean;
  summary: string;
  steps: number;
  script: Step[];
}

function trim(messages: Msg[]): void {
  const obs = messages
    .map((m, i) => (m.role === "user" && m.content.startsWith("URL:") ? i : -1))
    .filter((i) => i >= 0);
  for (const i of obs.slice(0, -2)) (messages[i] as Msg).content = "[earlier observation omitted]";
}

export async function runLoop(c: Ctx): Promise<RunResult> {
  const messages: Msg[] = [
    { role: "system", content: SYSTEM },
    { role: "user", content: `Task: ${c.task}` },
  ];
  const script: Step[] = [];
  let useTools = true;
  const model = c.decideFn ?? decide;
  for (let step = 1; step <= c.maxSteps; ) {
    if (c.signal.aborted) return { ok: false, summary: "stopped", steps: step - 1, script };
    await c.gate();
    const epoch = c.epoch();
    const snap = snapshot(c.doc);
    messages.push({ role: "user", content: render(snap) });
    trim(messages);
    const r = await model(
      { endpoint: c.endpoint, model: c.model, headers: c.headers, fetchImpl: c.fetchImpl, signal: c.signal },
      messages,
      useTools,
    );
    useTools = r.useTools;
    const reply: Reply = r.reply;
    await c.gate();
    if (c.epoch() !== epoch) {
      messages.pop();
      continue; // the user took over while the model was thinking: observe the page again instead of acting on stale ids
    }
    messages.push({
      role: "assistant",
      content: reply.text,
      ...(reply.call && useTools
        ? {
            tool_calls: [
              {
                id: reply.call.id,
                type: "function",
                function: { name: reply.call.name, arguments: JSON.stringify(reply.call.args) },
              },
            ],
          }
        : {}),
    });
    if (!reply.call) {
      messages.push({ role: "user", content: "Call a tool, or call done." });
      step++;
      continue;
    }
    if (reply.call.name === "done")
      return { ok: true, summary: String(reply.call.args.summary ?? reply.text), steps: step, script };
    const out = await execute(c, snap, reply, script, step);
    messages.push(
      useTools
        ? { role: "tool", tool_call_id: reply.call.id, content: out }
        : { role: "user", content: `Result: ${out}` },
    );
    step++;
  }
  return { ok: false, summary: `stopped after ${c.maxSteps} steps`, steps: c.maxSteps, script };
}

async function execute(c: Ctx, snap: Snapshot, reply: Reply, script: Step[], step: number): Promise<string> {
  const call = reply.call as NonNullable<Reply["call"]>;
  const name = call.name as ActionName;
  if (name === "scroll") {
    const dir = String(call.args.direction ?? "down");
    const r = act.scroll(c.doc.defaultView as Window, dir);
    script.push({ action: "scroll", direction: dir });
    c.emit("step", { step, action: "scroll", target: dir, detail: r.message });
    return r.message;
  }
  if (name === "wait_for") {
    const text = String(call.args.text ?? "");
    const r = await act.waitFor(c.doc, text);
    if (r.ok) script.push({ action: "wait_for", text });
    c.emit("step", { step, action: "wait_for", target: text, detail: r.message });
    return r.message;
  }
  if (name !== "click" && name !== "type" && name !== "select") return `error: unknown tool ${call.name}`;
  const item = snap.items.find((i) => i.id === Number(call.args.id));
  if (!item) return `error: no element ${call.args.id}; use an id from the latest observation`;
  const v = check(c.policy, name, item.el, item.name);
  if (v.kind === "deny") return `refused: ${v.why}`;
  if (v.kind === "confirm" && !(await c.confirm(`${v.why}. Allow ${name} on "${item.name}"?`)))
    return "the user declined";
  const ladder = ladderOf(item.el);
  const text = typeof call.args.text === "string" ? call.args.text : undefined;
  const value = typeof call.args.value === "string" ? call.args.value : undefined;
  const r =
    name === "click"
      ? act.click(item.el)
      : name === "type"
        ? act.type(item.el, text ?? "", call.args.clear !== false)
        : act.select(item.el, value ?? "");
  c.emit("step", { step, action: name, target: `${item.role} "${item.name}"`, detail: r.message });
  if (!r.ok) return `error: ${r.message}`;
  script.push({
    action: name,
    target: ladder,
    ...(text !== undefined ? { text } : {}),
    ...(value !== undefined ? { value } : {}),
  });
  return r.message;
}
