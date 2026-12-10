import { Injectable } from "@nestjs/common";
import type { PaymentProvider, PaymentProviderId } from "./payment-provider";
import { GatewayConfigService } from "./gateway-config.service";
import { ChapaProvider } from "./chapa.provider";
import { EthSwitchProvider } from "./ethswitch.provider";
import { MockGatewayProvider } from "./mock.provider";
import { CounterProvider } from "./counter.provider";
import { TransferProvider } from "./transfer.provider";

export interface ProviderOption {
  id: PaymentProviderId;
  name: string;
}

/** Real ways to pay, in the order guests see them. "transfer" is the café's own telebirr/CBE account. */
const REAL_GATEWAYS: PaymentProviderId[] = ["chapa", "ethswitch", "transfer"];

/** Every way a guest can pay, by id. Injectable so tests can register fakes. */
@Injectable()
export class PaymentProviderRegistry {
  private readonly providers = new Map<string, PaymentProvider>();

  constructor(readonly config: GatewayConfigService) {
    // CHAPA_API_URL only points at another Chapa address (a staging proxy or
    // a local fake for testing); the keys always come from the dashboard.
    const chapaApi = String(process.env.CHAPA_API_URL ?? "").trim().replace(/\/+$/, "") || undefined;
    for (const p of [
      new ChapaProvider(config, chapaApi),
      new EthSwitchProvider(config),
      new TransferProvider(),
      new MockGatewayProvider(),
      new CounterProvider(config),
    ]) {
      this.register(p);
    }
  }

  register(provider: PaymentProvider): void {
    this.providers.set(provider.id, provider);
  }

  get(id: string): PaymentProvider | null {
    return this.providers.get(id) ?? null;
  }

  all(): PaymentProvider[] {
    return [...this.providers.values()];
  }

  /**
   * How guests can pay at this branch: every real gateway the platform admin
   * switched on (Chapa first). The test gateway is offered only while none
   * is — and only where it's allowed (never on a live server by default).
   * "Pay at the counter" (testing only) comes last, when switched on.
   * Empty means guests can't order from their phones.
   */
  async enabledOptions(branchId: string): Promise<ProviderOption[]> {
    const out: ProviderOption[] = [];
    const add = async (id: string) => {
      const p = this.providers.get(id);
      if (p?.implemented && (await p.isEnabled(branchId))) out.push({ id: p.id, name: p.displayName });
    };
    for (const id of REAL_GATEWAYS) await add(id);
    if (out.length === 0) await add("mock");
    await add("counter");
    return out;
  }

  /** For the owner's screens: every gateway and whether guests can use it here. */
  async describe(branchId: string) {
    const enabled = new Set((await this.enabledOptions(branchId)).map((o) => o.id));
    return this.all().map((p) => ({
      id: p.id,
      name: p.displayName,
      available: p.implemented,
      enabled: enabled.has(p.id),
      test: p.id === "mock" || p.id === "counter",
    }));
  }
}
