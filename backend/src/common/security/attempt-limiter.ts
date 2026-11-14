import { HttpException, HttpStatus } from "@nestjs/common";

export interface AttemptRule {
  /** Wrong tries allowed inside the window before the key is locked. */
  limit: number;
  windowMs: number;
}

const MINUTE = 60_000;

// Only WRONG tries count, so staff who type the right PIN are never slowed.
// A café's whole staff often shares one Wi-Fi address, so the per-address
// rule is loose; the per-account rule is the one that stops PIN guessing
// (4 digits = 10,000 PINs; 8 tries per 15 minutes makes that take weeks).
export const ATTEMPT_RULES = {
  loginPerAccount: { limit: 8, windowMs: 15 * MINUTE },
  loginPerDevice: { limit: 30, windowMs: 15 * MINUTE },
  loginPerIp: { limit: 60, windowMs: 15 * MINUTE },
  enrollPerIp: { limit: 10, windowMs: 15 * MINUTE },
} satisfies Record<string, AttemptRule>;

export const TOO_MANY_TRIES = "Too many wrong tries. Please wait a few minutes and try again.";

/**
 * Counts failed sign-in tries per key (account, device, address) in memory.
 * One backend instance runs today; several instances behind a load balancer
 * would need a shared store behind this same interface.
 */
export class AttemptLimiter {
  private readonly fails = new Map<string, number[]>();
  private lastSweep = 0;

  constructor(private readonly now: () => number = Date.now) {}

  /** Throws 429 if any of these keys is locked. Call BEFORE checking the secret. */
  assertAllowed(checks: Array<[key: string, rule: AttemptRule]>): void {
    const now = this.now();
    let wait = 0;
    for (const [key, rule] of checks) {
      const list = this.recent(key, rule, now);
      if (list.length >= rule.limit) {
        wait = Math.max(wait, Math.ceil((list[0] + rule.windowMs - now) / 1000));
      }
    }
    if (wait > 0) {
      throw new HttpException(
        { statusCode: 429, message: TOO_MANY_TRIES, retry_after: Math.max(1, wait) },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  /** Records one wrong try against each key. */
  fail(checks: Array<[key: string, rule: AttemptRule]>): void {
    const now = this.now();
    this.sweep(now);
    for (const [key, rule] of checks) {
      const list = this.recent(key, rule, now);
      list.push(now);
      this.fails.set(key, list);
    }
  }

  /** A right answer clears that key's count. */
  succeed(key: string): void {
    this.fails.delete(key);
  }

  reset(): void {
    this.fails.clear();
  }

  private recent(key: string, rule: AttemptRule, now: number): number[] {
    const since = now - rule.windowMs;
    return (this.fails.get(key) ?? []).filter((t) => t > since);
  }

  // Drop stale keys now and then so memory stays bounded.
  private sweep(now: number) {
    if (now - this.lastSweep < MINUTE) return;
    this.lastSweep = now;
    const maxWindow = 15 * MINUTE;
    for (const [key, list] of this.fails) {
      if (!list.length || list[list.length - 1] < now - maxWindow) this.fails.delete(key);
    }
  }
}

/** Shared by sign-in and device pairing. */
export const attemptLimiter = new AttemptLimiter();
