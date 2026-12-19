export interface RelayOptions {
  /** OpenAI-compatible base URL, e.g. https://api.openai.com/v1 */
  baseUrl: string;
  /** Name of the environment variable that holds the key (read at request time). */
  apiKeyEnv?: string;
  apiKey?: string;
  models: string[];
  maxTokens?: number;
  /** Requests per minute per client IP. */
  perMinute?: number;
  getEnv?: (name: string) => string | undefined;
  fetch?: typeof fetch;
  now?: () => number;
}

const FIELDS = [
  "model",
  "messages",
  "tools",
  "tool_choice",
  "temperature",
  "max_tokens",
  "response_format",
] as const;
const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** A fetch-style handler for Next.js routes, Workers, Deno and Bun: adds the key server-side, allowlists models, caps tokens, rate-limits. */
export function relayFetch(o: RelayOptions): (req: Request) => Promise<Response> {
  const hits = new Map<string, number[]>();
  const now = o.now ?? Date.now;
  const env =
    o.getEnv ??
    ((n: string) =>
      (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.[n]);
  return async (req) => {
    if (req.method !== "POST") return json(405, { error: "POST only" });
    const key = o.apiKey ?? (o.apiKeyEnv ? env(o.apiKeyEnv) : undefined);
    if (!key) return json(500, { error: "the relay has no API key configured" });
    const ip = (req.headers.get("x-forwarded-for") ?? "unknown").split(",")[0]?.trim() ?? "unknown";
    const t = now();
    const recent = (hits.get(ip) ?? []).filter((x) => t - x < 60_000);
    if (recent.length >= (o.perMinute ?? 30))
      return json(429, { error: "rate limit exceeded; try again in a minute" });
    hits.set(ip, [...recent, t]);
    let body: Record<string, unknown>;
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      return json(400, { error: "the body must be JSON" });
    }
    const model = typeof body.model === "string" ? body.model : o.models[0];
    if (!model || !o.models.includes(model))
      return json(400, { error: `model not allowed; use one of: ${o.models.join(", ")}` });
    const out: Record<string, unknown> = {};
    for (const f of FIELDS) if (body[f] !== undefined) out[f] = body[f];
    out.model = model;
    out.stream = false;
    const cap = o.maxTokens ?? 2048;
    out.max_tokens = typeof body.max_tokens === "number" ? Math.min(body.max_tokens, cap) : cap;
    const res = await (o.fetch ?? fetch)(`${o.baseUrl.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify(out),
    });
    return new Response(await res.text(), {
      status: res.status,
      headers: { "content-type": "application/json" },
    });
  };
}
