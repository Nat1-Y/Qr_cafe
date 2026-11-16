import { createServer, type IncomingMessage, type Server, type ServerResponse } from "http";
import { randomUUID } from "crypto";
import type { AddressInfo } from "net";

// Stand-ins for the real payment gateways' HTTP APIs, on 127.0.0.1 with a
// random port, so the real adapters (ChapaProvider, EthSwitchProvider) are
// exercised end to end without the internet.

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    let data = "";
    req.on("data", (c) => (data += c));
    req.on("end", () => resolve(data));
  });
}

function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

async function listen(server: Server): Promise<string> {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

export interface ChapaPayment {
  status: "pending" | "success" | "failed" | "cancelled";
  amount: string;
  currency: string;
}

/** Chapa's API: /transaction/initialize, /transaction/verify/:tx_ref, /banks. */
export class FakeChapa {
  url = "";
  readonly key = `CHASECK_TEST-${randomUUID().replace(/-/g, "")}`;
  /** What the guest did on Chapa's page, by tx_ref (absent = Chapa doesn't know it yet). */
  readonly payments = new Map<string, ChapaPayment>();
  readonly initialized: Array<Record<string, unknown>> = [];
  verifyCalls = 0;
  private server = createServer((req, res) => void this.handle(req, res));

  async start(): Promise<this> {
    this.url = await listen(this.server);
    return this;
  }

  stop(): Promise<void> {
    return new Promise((resolve) => this.server.close(() => resolve()));
  }

  /** The guest pays on Chapa's page (the full amount, unless told otherwise). */
  pay(txRef: string, amount: string, status: ChapaPayment["status"] = "success", currency = "ETB") {
    this.payments.set(txRef, { status, amount, currency });
  }

  private async handle(req: IncomingMessage, res: ServerResponse) {
    const authed = req.headers.authorization === `Bearer ${this.key}`;
    const url = new URL(req.url ?? "/", "http://x");
    if (!authed) return json(res, 401, { message: "Invalid API Key or User doesn't exist", status: "failed", data: null });
    if (req.method === "POST" && url.pathname === "/transaction/initialize") {
      const body = JSON.parse(await readBody(req)) as Record<string, unknown>;
      this.initialized.push(body);
      if (!body.tx_ref || !body.amount) return json(res, 400, { message: "Validation failed", status: "failed", data: null });
      return json(res, 200, {
        message: "Hosted Link",
        status: "success",
        data: { checkout_url: `https://checkout.chapa.test/checkout/payment/${String(body.tx_ref)}` },
      });
    }
    const verify = url.pathname.match(/^\/transaction\/verify\/(.+)$/);
    if (req.method === "GET" && verify) {
      this.verifyCalls++;
      const txRef = decodeURIComponent(verify[1]);
      const p = this.payments.get(txRef);
      if (!p) return json(res, 404, { message: "Invalid transaction or Transaction not found", status: "failed", data: null });
      return json(res, 200, {
        message: "Payment details",
        status: "success",
        data: { tx_ref: txRef, status: p.status, amount: p.amount, currency: p.currency, charge: "0.00", mode: "test" },
      });
    }
    if (req.method === "GET" && url.pathname === "/banks") {
      return json(res, 200, { message: "Banks retrieved", data: [] });
    }
    json(res, 404, { message: "Not found" });
  }
}

export interface EthSwitchOrder {
  orderNumber: string;
  amount: number;
  currency: string;
  returnUrl: string;
  /** 0 registered · 2 paid · 6 declined … */
  orderStatus: number;
  paidAmount?: number;
}

/** The gateway's e-commerce REST API: register.do, getOrderStatusExtended.do (form-encoded). */
export class FakeEthSwitch {
  url = "";
  readonly username = `merchant-${randomUUID().slice(0, 6)}`;
  readonly password = `pw-${randomUUID().replace(/-/g, "")}`;
  readonly orders = new Map<string, EthSwitchOrder>();
  readonly registered: Array<Record<string, string>> = [];
  statusCalls = 0;
  private server = createServer((req, res) => void this.handle(req, res));

  async start(): Promise<this> {
    this.url = await listen(this.server);
    return this;
  }

  get apiUrl(): string {
    return `${this.url}/payment/rest`;
  }

  stop(): Promise<void> {
    return new Promise((resolve) => this.server.close(() => resolve()));
  }

  /** The guest pays on the gateway's page. */
  pay(orderId: string, paidAmount?: number) {
    const o = this.orders.get(orderId)!;
    o.orderStatus = 2;
    o.paidAmount = paidAmount ?? o.amount;
  }

  private async handle(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? "/", "http://x");
    const params = Object.fromEntries(new URLSearchParams(await readBody(req)));
    const authed = params.userName === this.username && params.password === this.password;
    if (req.method !== "POST") return json(res, 405, {});
    if (url.pathname === "/payment/rest/register.do") {
      if (!authed) return json(res, 200, { errorCode: "5", errorMessage: "Access denied" });
      this.registered.push(params);
      const orderId = randomUUID();
      this.orders.set(orderId, {
        orderNumber: params.orderNumber,
        amount: Number(params.amount),
        currency: params.currency,
        returnUrl: params.returnUrl,
        orderStatus: 0,
      });
      return json(res, 200, { orderId, formUrl: `https://ecom.ethswitch.test/payment/merchants/test/payment_en.html?mdOrder=${orderId}` });
    }
    if (url.pathname === "/payment/rest/getOrderStatusExtended.do") {
      this.statusCalls++;
      if (!authed) return json(res, 200, { errorCode: "5", errorMessage: "Access denied" });
      const o = this.orders.get(params.orderId);
      if (!o) return json(res, 200, { errorCode: "6", errorMessage: "Order not found" });
      return json(res, 200, {
        errorCode: "0",
        errorMessage: "Success",
        orderNumber: o.orderNumber,
        orderStatus: o.orderStatus,
        amount: o.orderStatus === 2 ? (o.paidAmount ?? o.amount) : o.amount,
        currency: o.currency,
      });
    }
    json(res, 404, {});
  }
}
