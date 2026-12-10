import { eq } from "drizzle-orm";
import { db } from "../../../db/drizzle";
import { paymentIntents } from "../../../db/tables/payment-intents.table";
import { hasTransferAccount, readTransferAccounts } from "../transfer/transfer-accounts";
import type {
  CreateIntentInput,
  CreateIntentResult,
  IntentRef,
  PaymentIntentStatus,
  PaymentProvider,
  WebhookResult,
} from "./payment-provider";

/**
 * "Pay by transfer": the guest sends the money with telebirr or CBE mobile
 * banking to the café's own account, then on our page (/pay/transfer/<id>)
 * attaches a photo of the receipt and types the transaction number. We check
 * that number against the bank's public receipt (modules/payment/transfer) and
 * only then mark the payment succeeded — after which the order goes in like
 * any paid QR order. No gateway calls us back, so the status lives here.
 *
 * Offered at a branch once its owner has entered a telebirr number or CBE
 * account (Settings › QR ordering).
 */
export class TransferProvider implements PaymentProvider {
  readonly id = "transfer" as const;
  readonly displayName = "telebirr or CBE transfer";
  readonly implemented = true;
  readonly external = true;

  async isEnabled(branchId: string): Promise<boolean> {
    return hasTransferAccount(await readTransferAccounts(branchId));
  }

  async createIntent(input: CreateIntentInput): Promise<CreateIntentResult> {
    // Our own page; a same-origin path, so it works from any phone.
    return { status: "pending", providerRef: input.intentId, checkoutUrl: `/pay/transfer/${input.intentId}` };
  }

  /** Only our own check (TransferCheckoutService) moves it; report what it recorded. */
  async getStatus(intent: IntentRef): Promise<PaymentIntentStatus> {
    const [row] = await db
      .select({ status: paymentIntents.status })
      .from(paymentIntents)
      .where(eq(paymentIntents.id, intent.id))
      .limit(1);
    return (row?.status as PaymentIntentStatus) ?? "pending";
  }

  async handleWebhook(): Promise<WebhookResult | null> {
    return null; // nobody calls back
  }
}
