// One receipt, looked up with its bank and matched: shared by the guest's
// "pay by transfer" page and the owner's bulk receipt check.
import { BadRequestException } from "@nestjs/common";
import { fetchTelebirrReceipt, TELEBIRR_REF } from "./telebirr";
import { fetchCbeReceipt, parseCbeInput } from "./cbe";
import { fetchBoaReceipt, parseBoaInput } from "./boa";
import { fetchAwashReceipt, parseAwashInput } from "./awash";
import { fetchDashenReceipt, parseDashenInput } from "./dashen";
import { accountsForMethod, matchAwash, matchBoa, matchCbe, matchDashen, matchTelebirr, type MatchInput, type MatchResult, type TransferMethod } from "./match";

export const METHOD_NAME: Record<TransferMethod, string> = {
  telebirr: "telebirr",
  cbe: "CBE",
  boa: "Bank of Abyssinia",
  awash: "Awash Bank",
  dashen: "Dashen Bank",
};

export interface ReceiptLookup {
  result: MatchResult;
  /** What the bank's receipt said (null when it has none). */
  receipt: unknown;
}

/**
 * Looks the typed (or QR-read) reference up with the bank and matches it.
 * `unused` runs before the bank is called whenever the reference is known
 * from the input itself (to skip a needless call for a receipt already used),
 * and after a successful match when only the bank's receipt gives it (Awash
 * links, new CBE links). It throws to stop. Throws ReceiptServiceDown when the
 * bank can't be reached and BadRequestException when the input isn't a
 * reference of that bank's shape.
 */
export async function lookupReceipt(
  method: TransferMethod,
  typed: string,
  input: MatchInput,
  unused: (reference: string) => Promise<void> = async () => {},
): Promise<ReceiptLookup> {
  const { accounts } = input;
  if (method === "telebirr") {
    const reference = typed.replace(/\s+/g, "").toUpperCase();
    if (!TELEBIRR_REF.test(reference)) {
      throw new BadRequestException("A telebirr transaction number is 10 letters and numbers, like CHU8KX3A1B.");
    }
    await unused(reference);
    const r = await fetchTelebirrReceipt(reference);
    return {
      receipt: r,
      result: r ? matchTelebirr(reference, r, input) : { ok: false, reason: "telebirr has no payment with that number. Check it and try again." },
    };
  }
  if (method === "awash") {
    const link = parseAwashInput(typed);
    if (!link) throw new BadRequestException("Paste the receipt link from Awash Bank's SMS (it starts with awashpay.awashbank.com).");
    const r = await fetchAwashReceipt(link);
    const result: MatchResult = r ? matchAwash(r, input) : { ok: false, reason: "Awash Bank has no receipt at that link. Check it and try again." };
    // The link doesn't show the transaction ID: check it once Awash has given it.
    if (result.ok) await unused(result.reference);
    return { receipt: r, result };
  }
  if (method === "dashen") {
    const reference = parseDashenInput(typed);
    if (!reference) throw new BadRequestException("Enter the Transaction Reference from your Dashen Bank receipt, like 173WDTS2631301Yz.");
    await unused(reference.toUpperCase());
    const r = await fetchDashenReceipt(reference);
    return {
      receipt: r,
      result: r
        ? matchDashen(r, reference, input)
        : { ok: false, reason: "Dashen Bank has no payment with that reference. Check it, letter for letter, and try again." },
    };
  }
  if (method === "boa") {
    const boa = parseBoaInput(typed);
    if (!boa) throw new BadRequestException("Enter the Bank of Abyssinia reference (it starts with FT).");
    await unused(boa.reference);
    const boaAccounts = accountsForMethod(accounts, "boa");
    let r: Awaited<ReturnType<typeof fetchBoaReceipt>> = null;
    for (const acc of boaAccounts.length ? boaAccounts : [{ account: accounts.boaAccount, name: "" }]) {
      r = await fetchBoaReceipt(boa, acc.account);
      if (r) break;
    }
    return {
      receipt: r,
      result: r ? matchBoa(r, boa.reference, input) : { ok: false, reason: "Bank of Abyssinia has no payment with that reference. Check it and try again." },
    };
  }
  const cbe = parseCbeInput(typed);
  if (!cbe) throw new BadRequestException("Enter the CBE reference (it starts with FT) or paste the receipt link.");
  if (cbe.kind === "legacy") await unused(cbe.reference);
  const cbeAccounts = accountsForMethod(accounts, "cbe");
  let r: Awaited<ReturnType<typeof fetchCbeReceipt>> = null;
  if (cbe.kind === "new" || cbe.suffix) {
    r = await fetchCbeReceipt(cbe, cbeAccounts[0]?.account ?? accounts.cbeAccount);
  } else {
    for (const acc of cbeAccounts.length ? cbeAccounts : [{ account: accounts.cbeAccount, name: "" }]) {
      r = await fetchCbeReceipt(cbe, acc.account);
      if (r) break;
    }
  }
  const result: MatchResult = r
    ? matchCbe(r, cbe.kind === "legacy" ? cbe.reference : null, input)
    : { ok: false, reason: "CBE has no payment with that reference. Check it and try again." };
  if (result.ok && cbe.kind === "new") await unused(result.reference);
  return { receipt: r, result };
}
