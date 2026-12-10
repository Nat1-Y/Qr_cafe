import { request as httpsRequest, Agent } from "https";

export interface HttpResult {
  status: number;
  contentType: string;
  body: Buffer;
}

/** The bank's receipt service didn't answer (timeout, refused, 5xx): try again later. */
export class ReceiptServiceDown extends Error {}

const MAX_BYTES = 5 * 1024 * 1024;

// CBE's receipt servers have long been served with certificates Node rejects.
// Certificate checks stay on unless the server owner turns them off on purpose.
const insecureAgent = new Agent({ rejectUnauthorized: false });

/**
 * One HTTPS GET to a bank's public receipt service. Only fixed https hosts
 * are ever passed in (the caller builds the URL from a validated reference),
 * so there is no way for a guest to make us fetch anything else.
 */
export function httpsGet(
  url: string,
  opts: { headers?: Record<string, string>; timeoutMs?: number; insecureTls?: boolean } = {},
): Promise<HttpResult> {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    if (u.protocol !== "https:") {
      reject(new Error("Only https receipt services are allowed."));
      return;
    }
    const req = httpsRequest(
      u,
      {
        method: "GET",
        headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)", ...opts.headers },
        agent: opts.insecureTls ? insecureAgent : undefined,
        timeout: opts.timeoutMs ?? 20_000,
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (c: Buffer) => {
          size += c.length;
          if (size > MAX_BYTES) {
            req.destroy(new Error("Receipt too large."));
            return;
          }
          chunks.push(c);
        });
        res.on("end", () =>
          resolve({
            status: res.statusCode ?? 0,
            contentType: String(res.headers["content-type"] ?? ""),
            body: Buffer.concat(chunks),
          }),
        );
        res.on("error", (e) => reject(new ReceiptServiceDown(e.message)));
      },
    );
    req.on("timeout", () => req.destroy(new ReceiptServiceDown("The receipt service took too long to answer.")));
    req.on("error", (e) => reject(e instanceof ReceiptServiceDown ? e : new ReceiptServiceDown(e.message)));
    req.end();
  });
}

export function cbeInsecureTls(): boolean {
  return process.env.CBE_RECEIPT_INSECURE_TLS === "true";
}
