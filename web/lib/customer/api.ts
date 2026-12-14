// Client for the guest QR API. Public: no staff auth, no cookies — the café's
// QR token in the URL plus a session token header are the only credentials.
import type {
  CheckoutStarted,
  CheckoutState,
  GuestOrder,
  Landing,
  Menu,
  MenuChange,
  OrderLineInput,
  PaymentOption,
} from "./types";

const CONFIGURED_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:5000/api";
const LOOPBACK = new Set(["localhost", "127.0.0.1"]);

/**
 * API base URL. When the build points at localhost but the page was opened
 * from another device on the LAN (a phone scanning a test QR at
 * http://192.168.x.x:3000), "localhost" would mean the phone itself — swap in
 * the host the page came from. Production URLs are never loopback, so this is
 * a no-op there.
 */
export function apiBase(): string {
  if (typeof window === "undefined") return CONFIGURED_BASE;
  try {
    const u = new URL(CONFIGURED_BASE);
    if (LOOPBACK.has(u.hostname) && !LOOPBACK.has(window.location.hostname)) {
      u.hostname = window.location.hostname;
      return u.toString().replace(/\/+$/, "");
    }
  } catch {
    // fall through
  }
  return CONFIGURED_BASE.replace(/\/+$/, "");
}

/** Origin of the API (for sockets and server-relative image URLs). */
export function apiOrigin(): string {
  return new URL(apiBase()).origin;
}

/** Item images can be absolute, or server-relative (/api/public/...). */
export function resolveImageUrl(url: string | null): string | null {
  if (!url) return null;
  if (url.startsWith("/api/")) return `${apiOrigin()}${url}`;
  return url;
}

/**
 * Point the café's logo at this web app's own /c/<token>/logo, which relays
 * the uploaded logo from the API. Same-origin, so it works in the first
 * server-rendered HTML and from any phone on the network.
 */
export function withLogoSrc<T extends { cafe: { logo_version?: string | null; logo_url: string | null } }>(token: string, info: T): T {
  if (!info.cafe.logo_version) return info;
  return { ...info, cafe: { ...info.cafe, logo_url: `/c/${encodeURIComponent(token)}/logo?v=${encodeURIComponent(info.cafe.logo_version)}` } };
}

export class GuestApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string | null,
    readonly changes: MenuChange[] | null,
    readonly retryAfter: number | null,
  ) {
    super(message);
  }

  /** No response at all — offline, DNS, server down. */
  get isNetwork(): boolean {
    return this.status === 0;
  }
}

interface Envelope<T> {
  status: string;
  data: T;
}

async function call<T>(
  path: string,
  init: RequestInit & { session?: string | null } = {},
): Promise<T> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (init.body) headers["Content-Type"] = "application/json";
  if (init.session) headers["X-Customer-Session"] = init.session;
  let res: Response;
  try {
    res = await fetch(`${apiBase()}${path}`, {
      ...init,
      headers: { ...headers, ...(init.headers as Record<string, string> | undefined) },
      credentials: "omit",
      cache: "no-store",
    });
  } catch {
    throw new GuestApiError("network", 0, null, null, null);
  }
  if (!res.ok) {
    let body: { message?: unknown; code?: unknown; changes?: unknown; retry_after?: unknown } = {};
    try {
      body = (await res.json()) as typeof body;
    } catch {
      // non-JSON error
    }
    const message = Array.isArray(body.message) ? String(body.message[0]) : String(body.message ?? "");
    throw new GuestApiError(
      message,
      res.status,
      typeof body.code === "string" ? body.code : null,
      Array.isArray(body.changes) ? (body.changes as MenuChange[]) : null,
      typeof body.retry_after === "number" ? body.retry_after : Number(res.headers.get("Retry-After")) || null,
    );
  }
  return ((await res.json()) as Envelope<T>).data;
}

const t = (token: string) => `/public/c/${encodeURIComponent(token)}`;

let menuCache: { token: string; etag: string; menu: Menu } | null = null;

export const guestApi = {
  async landing(token: string, session: string | null) {
    return withLogoSrc(token, await call<Landing>(t(token), { session }));
  },

  /** Revalidates with the ETag, so a reload costs a 304 when nothing changed. */
  async menu(token: string): Promise<Menu> {
    const headers: Record<string, string> = {};
    if (menuCache?.token === token) headers["If-None-Match"] = menuCache.etag;
    let res: Response;
    try {
      res = await fetch(`${apiBase()}${t(token)}/menu`, { headers, credentials: "omit", cache: "no-store" });
    } catch {
      if (menuCache?.token === token) return menuCache.menu;
      throw new GuestApiError("network", 0, null, null, null);
    }
    if (res.status === 304 && menuCache?.token === token) return menuCache.menu;
    if (!res.ok) throw new GuestApiError("", res.status, null, null, null);
    const menu = ((await res.json()) as Envelope<Menu>).data;
    const etag = res.headers.get("ETag");
    if (etag) menuCache = { token, etag, menu };
    return menu;
  },

  /**
   * The only way to order: price the cart and get the payment page. Nothing
   * is ordered until the payment goes through. `provider` picks Chapa or
   * EthSwitch when the café offers both.
   */
  startCheckout(
    token: string,
    session: string,
    body: {
      client_order_id: string;
      table_id: string;
      items: OrderLineInput[];
      order_note?: string;
      return_url: string;
      provider?: string;
    },
  ) {
    return call<CheckoutStarted>(`${t(token)}/checkout`, { method: "POST", session, body: JSON.stringify(body) });
  },

  /** Back from paying: has it gone through, and is the order in? */
  checkoutStatus(token: string, session: string, intentId: string) {
    return call<CheckoutState>(`${t(token)}/checkout/${encodeURIComponent(intentId)}`, { session });
  },

  async orders(token: string, session: string): Promise<GuestOrder[]> {
    return (await call<{ orders: GuestOrder[] }>(`${t(token)}/orders`, { session })).orders;
  },

  assist(token: string, session: string, type: "call_waiter" | "request_bill", tableId: string) {
    return call<{ received: boolean }>(`${t(token)}/assist`, {
      method: "POST",
      session,
      body: JSON.stringify({ type, table_id: tableId }),
    });
  },

  /** The ways guests can pay right now (Chapa, EthSwitch…). */
  paymentOptions(token: string) {
    return call<{ options: PaymentOption[] }>(`${t(token)}/payment-options`);
  },
};

/** The mock payment gateway's checkout page calls (see backend mock.provider.ts). */
export const testGateway = {
  details(ref: string) {
    return call<{ reference: string; merchant: string; amount: number; currency: string; status: string; return_url: string | null }>(
      `/public/payments/mock-gateway/${encodeURIComponent(ref)}`,
    );
  },
  complete(ref: string, outcome: "success" | "failed" | "cancelled") {
    return call<{ status: string; return_url: string | null }>(`/public/payments/mock-gateway/${encodeURIComponent(ref)}/complete`, {
      method: "POST",
      body: JSON.stringify({ outcome }),
    });
  },
};

export type TransferMethod = "telebirr" | "cbe" | "boa" | "awash" | "dashen";

export interface TransferDetails {
  reference: string;
  merchant: string;
  amount: number;
  currency: string;
  status: string;
  /** Still payable here (waiting, or given up on only recently). */
  open: boolean;
  return_url: string | null;
  /** The café's own accounts to send the money to. */
  methods: Array<{ id: TransferMethod; account: string; name: string }>;
  /** Whose receipts the café takes: those banks, plus Awash and Dashen for money sent to the café's CBE. */
  receipts?: TransferMethod[];
  has_photo: boolean;
}

/** "Pay by transfer" page calls (see backend transfer-checkout.controller.ts). */
export const transferPayment = {
  details(ref: string) {
    return call<TransferDetails>(`/public/payments/transfer/${encodeURIComponent(ref)}`);
  },
  /** The receipt photo, already shrunk on the phone. */
  photo(ref: string, image: Blob) {
    return call<{ has_photo: boolean }>(`/public/payments/transfer/${encodeURIComponent(ref)}/photo`, {
      method: "PUT",
      body: image,
      headers: { "Content-Type": image.type || "image/jpeg" },
    });
  },
  verify(ref: string, method: TransferMethod, reference: string) {
    return call<{ status: string; return_url: string | null }>(`/public/payments/transfer/${encodeURIComponent(ref)}/verify`, {
      method: "POST",
      body: JSON.stringify({ method, reference }),
    });
  },
  /** "My bank isn't here": a waiter comes to the table. */
  help(ref: string) {
    return call<{ received: boolean }>(`/public/payments/transfer/${encodeURIComponent(ref)}/help`, { method: "POST" });
  },
};
