export interface Msg {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  tool_calls?: unknown[];
  tool_call_id?: string;
}

export interface Call {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export interface Reply {
  text: string;
  call: Call | null;
}

export const TOOLS = [
  {
    name: "click",
    description: "Click the element with this id.",
    parameters: { type: "object", properties: { id: { type: "integer" } }, required: ["id"] },
  },
  {
    name: "type",
    description: "Type text into an input, textarea or editable element.",
    parameters: {
      type: "object",
      properties: { id: { type: "integer" }, text: { type: "string" }, clear: { type: "boolean" } },
      required: ["id", "text"],
    },
  },
  {
    name: "select",
    description: "Choose an option of a select by value or visible text.",
    parameters: {
      type: "object",
      properties: { id: { type: "integer" }, value: { type: "string" } },
      required: ["id", "value"],
    },
  },
  {
    name: "scroll",
    description: "Scroll the page.",
    parameters: {
      type: "object",
      properties: { direction: { enum: ["up", "down", "top", "bottom"] } },
      required: ["direction"],
    },
  },
  {
    name: "wait_for",
    description: "Wait until this text appears on the page.",
    parameters: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
  },
  {
    name: "done",
    description: "Finish and report the result.",
    parameters: { type: "object", properties: { summary: { type: "string" } }, required: ["summary"] },
  },
];

export const SYSTEM = `You operate the web page the user is looking at. Each turn you get its elements as [id] role "name" and its text. Use only ids from the latest observation, one action at a time. Never guess passwords or payment details. Call done when the task is finished or cannot be done.`;
export const JSON_SYSTEM = `${SYSTEM}\nReply with one JSON object only: {"tool": "click|type|select|scroll|wait_for|done", "args": {...}}. Tools: ${TOOLS.map((t) => `${t.name}(${Object.keys((t.parameters.properties as object) ?? {}).join(", ")})`).join("; ")}.`;

type Json = Record<string, unknown>;

export function parseReply(json: Json): Reply {
  const msg = ((json.choices as Json[] | undefined)?.[0]?.message ?? {}) as Json;
  const text = typeof msg.content === "string" ? msg.content : "";
  const tc = (msg.tool_calls as Json[] | undefined)?.[0];
  if (tc) {
    const fn = tc.function as Json;
    let args: Json = {};
    try {
      args = JSON.parse(String(fn.arguments ?? "{}"));
    } catch {
      args = {};
    }
    return { text, call: { id: String(tc.id ?? "call_0"), name: String(fn.name), args } };
  }
  const m = /\{[\s\S]*\}/.exec(text);
  if (m) {
    try {
      const j = JSON.parse(m[0]) as Json;
      const name = String(j.tool ?? j.action ?? "");
      if (TOOLS.some((t) => t.name === name))
        return {
          text,
          call: {
            id: "call_json",
            name,
            args:
              (j.args as Json) ??
              Object.fromEntries(Object.entries(j).filter(([k]) => k !== "tool" && k !== "action")),
          },
        };
    } catch {
      // not JSON: plain text
    }
  }
  return { text, call: null };
}

export interface DecideOptions {
  endpoint: string;
  model?: string;
  headers?: Record<string, string>;
  fetchImpl: typeof fetch;
  signal?: AbortSignal;
}

/** POSTs to the relay (never to a provider with a key). If the server rejects `tools`, falls back to JSON replies. */
export async function decide(
  o: DecideOptions,
  messages: Msg[],
  useTools: boolean,
): Promise<{ reply: Reply; useTools: boolean }> {
  const body = (tools: boolean): string =>
    JSON.stringify({
      ...(o.model ? { model: o.model } : {}),
      messages: tools ? messages : messages.map((m, i) => (i === 0 ? { ...m, content: JSON_SYSTEM } : m)),
      ...(tools ? { tools: TOOLS.map((t) => ({ type: "function", function: t })), tool_choice: "auto" } : {}),
    });
  const post = (tools: boolean): Promise<Response> =>
    o.fetchImpl(o.endpoint, {
      method: "POST",
      headers: { "content-type": "application/json", ...o.headers },
      body: body(tools),
      signal: o.signal,
    });
  let res = await post(useTools);
  let tools = useTools;
  if (!res.ok && tools && res.status === 400) {
    tools = false;
    res = await post(false);
  }
  if (!res.ok)
    throw new Error(`the model endpoint returned ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return { reply: parseReply((await res.json()) as Json), useTools: tools };
}
