import type { IncomingMessage, ServerResponse } from "node:http";
import { type RelayOptions, relayFetch } from "./fetch.ts";

const MAX_BODY = 256 * 1024;

/** The same relay as a `node:http` handler: `http.createServer(relayNode({...})).listen(8787)`. */
export function relayNode(o: RelayOptions): (req: IncomingMessage, res: ServerResponse) => void {
  const handler = relayFetch(o);
  return (req, res) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size <= MAX_BODY) chunks.push(c);
    });
    req.on("end", async () => {
      if (size > MAX_BODY) {
        res.writeHead(413, { "content-type": "application/json" }).end('{"error":"request too large"}');
        return;
      }
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers.set(k, v);
      if (!headers.has("x-forwarded-for") && req.socket.remoteAddress)
        headers.set("x-forwarded-for", req.socket.remoteAddress);
      const r = await handler(
        new Request(`http://relay${req.url ?? "/"}`, {
          method: req.method,
          headers,
          body: req.method === "POST" ? Buffer.concat(chunks) : undefined,
        }),
      );
      res.writeHead(r.status, { "content-type": "application/json" }).end(await r.text());
    });
  };
}
