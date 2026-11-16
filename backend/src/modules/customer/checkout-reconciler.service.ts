import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from "@nestjs/common";
import { GuestCheckoutService } from "./guest-checkout.service";

const DEFAULT_INTERVAL_MS = 20_000;

/**
 * Keeps guest payments moving when nobody is looking: every few seconds it
 * asks the gateways about open checkouts, so a guest who paid and then closed
 * the page (or whose gateway notice never arrived) still gets their order —
 * created once, and printed automatically. Also finishes any paid checkout
 * that stopped before becoming an order (e.g. a restart mid-way).
 *
 * PAYMENT_RECONCILE_INTERVAL_MS changes how often (0 switches it off — the
 * tests drive it by hand through runOnce()).
 */
@Injectable()
export class CheckoutReconciler implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(CheckoutReconciler.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(private readonly checkout: GuestCheckoutService) {}

  onApplicationBootstrap() {
    const raw = process.env.PAYMENT_RECONCILE_INTERVAL_MS;
    const every = raw === undefined || raw === "" ? DEFAULT_INTERVAL_MS : Number(raw);
    if (!Number.isFinite(every) || every <= 0 || process.env.JEST_WORKER_ID) return;
    this.timer = setInterval(() => void this.runOnce(), Math.max(every, 5_000));
    this.timer.unref?.();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** One pass. Never overlaps itself; never throws. */
  async runOnce(): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    try {
      return await this.checkout.reconcile();
    } catch (err) {
      this.logger.warn(`Payment check failed: ${(err as Error)?.message}`);
      return 0;
    } finally {
      this.running = false;
    }
  }
}
