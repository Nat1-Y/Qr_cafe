import { timingSafeEqual } from "crypto";
import { GatewayError } from "./payment-provider";

/** How long a gateway gets to answer before we give up (and retry later). */
export const GATEWAY_TIMEOUT_MS = 15_000;

export interface GatewayResponse {
  status: number;
  body: Record<string, unknown> | null;
  text: string;
}

/**
 * One HTTP call to a payment gateway. Never throws on an HTTP error status
 * (the adapter decides what it means); throws GatewayError when the gateway
 * can't be reached or doesn't answer in time.
 */
export async function gatewayRequest(
  url: string,
  init: { method: "GET" | "POST"; headers?: Record<string, string>; body?: string },
  name: string,
): Promise<GatewayResponse> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: init.method,
      headers: { Accept: "application/json", ...(init.headers ?? {}) },
      body: init.body,
      signal: AbortSignal.timeout(GATEWAY_TIMEOUT_MS),
      redirect: "error",
    });
  } catch (err) {
    throw new GatewayError(`We couldn't reach ${name}. Please try again.`, (err as Error)?.message ?? err);
  }
  const text = await res.text().catch(() => "");
  let body: Record<string, unknown> | null = null;
  try {
    const parsed = JSON.parse(text) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) body = parsed as Record<string, unknown>;
  } catch {
    body = null;
  }
  return { status: res.status, body, text };
}

/** Constant-time compare of two hex/ascii strings. */
export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}
