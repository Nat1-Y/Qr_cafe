import {
  cbeAccountMatches,
  cbeDateCandidates,
  matchCbe,
  matchTelebirr,
  nameMatches,
  normalisePhone,
  parseBirr,
  parseTelebirrDate,
  telebirrAccountMatches,
  type MatchInput,
} from "../src/modules/payment/transfer/match";
import { parseTelebirrReceipt, type TelebirrReceipt } from "../src/modules/payment/transfer/telebirr";
import { parseCbeInput, parseCbePdfText, type CbeReceipt } from "../src/modules/payment/transfer/cbe";
import { applyTransferAccountBody, transferAccountListWrites, transferAccountWrites } from "../src/modules/payment/transfer/transfer-accounts";
import { accountsForMethod } from "../src/modules/payment/transfer/match";
import { mapBoaRow, parseBoaInput, type BoaReceipt } from "../src/modules/payment/transfer/boa";
import { boaDateCandidates, matchAwash, matchBoa, matchDashen, maskedAccountMatches } from "../src/modules/payment/transfer/match";
import { parseAwashInput, parseAwashReceipt } from "../src/modules/payment/transfer/awash";
import { parseDashenInput, parseDashenReceipt } from "../src/modules/payment/transfer/dashen";

const accounts = {
  telebirrPhone: "0911223344",
  telebirrName: "Abebe Kebede",
  cbeAccount: "1000123455678",
  cbeName: "Abebe Kebede Cafe",
  boaAccount: "81234567",
  boaName: "Abebe Kebede Cafe",
  awashAccount: "",
  awashName: "",
  dashenAccount: "",
  dashenName: "",
};
const startedAt = new Date("2026-12-10T10:00:00Z"); // 13:00 in Addis Ababa
const input: MatchInput = { totalBirr: 450, accounts, startedAt, now: new Date("2026-12-10T10:20:00Z") };

const telebirr = (over: Partial<TelebirrReceipt> = {}): TelebirrReceipt => ({
  payerName: "Sara Tesfaye",
  payerTelebirrNo: "2519****8877",
  creditedPartyName: "Abebe Kebede",
  creditedPartyAccountNo: "2519****3344",
  transactionStatus: "Completed",
  receiptNo: "CHU8KX3A1B",
  paymentDate: "10-12-2026 13:05:10",
  settledAmount: "450.00 Birr",
  totalPaidAmount: "452.00 Birr",
  bankName: "",
  ...over,
});

const cbe = (over: Partial<CbeReceipt> = {}): CbeReceipt => ({
  payer: "Sara Tesfaye",
  payerAccount: "1****9911",
  receiver: "Abebe Kebede Cafe",
  receiverAccount: "1****5678",
  amount: 1450,
  dateText: "12/10/2026, 1:07:00 PM",
  reference: "FT26344ABCDE",
  reason: "Order",
  ...over,
});

describe("transfer: small helpers", () => {
  it("reads amounts with thousands separators (the original code read 1,500 as 1)", () => {
    expect(parseBirr("1,500.00 Birr")).toBe(1500);
    expect(parseBirr("")).toBeNull();
  });
  it("normalises phone numbers", () => {
    expect(normalisePhone("0911 22 33 44")).toBe("251911223344");
    expect(normalisePhone("+251911223344")).toBe("251911223344");
    expect(normalisePhone("911223344")).toBe("251911223344");
  });
  it("matches masked telebirr numbers, fail-closed", () => {
    expect(telebirrAccountMatches("2519****3344", "0911223344")).toBe(true);
    expect(telebirrAccountMatches("09****3344", "0911223344")).toBe(true);
    expect(telebirrAccountMatches("251911223344", "0911223344")).toBe(true);
    expect(telebirrAccountMatches("2519****9999", "0911223344")).toBe(false);
    expect(telebirrAccountMatches("2517****3344", "0911223344")).toBe(false);
    expect(telebirrAccountMatches("", "0911223344")).toBe(false);
  });
  it("matches masked CBE accounts, fail-closed", () => {
    expect(cbeAccountMatches("1****5678", "1000123455678")).toBe(true);
    expect(cbeAccountMatches("1000123455678", "1000123455678")).toBe(true);
    expect(cbeAccountMatches("2****5678", "1000123455678")).toBe(false);
    expect(cbeAccountMatches("1****5679", "1000123455678")).toBe(false);
    expect(cbeAccountMatches("1****5678", "")).toBe(false);
  });
  it("checks names loosely, and only when the café set one", () => {
    expect(nameMatches("ABEBE KEBEDE", "Abebe Kebede")).toBe(true);
    expect(nameMatches("Someone Else", "Abebe Kebede")).toBe(false);
    expect(nameMatches("Anyone", "")).toBe(true);
  });
  it("reads dates as Ethiopian time", () => {
    expect(parseTelebirrDate("10-12-2026 13:05:10")?.toISOString()).toBe("2026-12-10T10:05:10.000Z");
    expect(parseTelebirrDate("nonsense")).toBeNull();
    expect(cbeDateCandidates("12/10/2026, 1:07:00 PM").map((d) => d.toISOString())).toEqual([
      "2026-12-10T10:07:00.000Z",
      "2026-10-12T10:07:00.000Z",
    ]);
    expect(cbeDateCandidates("2026-12-10T13:07:00")[0].toISOString()).toBe("2026-12-10T10:07:00.000Z");
  });
});

describe("transfer: telebirr receipts", () => {
  it("accepts a completed payment of the full amount to the café", () => {
    const r = matchTelebirr("chu8kx3a1b", telebirr(), input);
    expect(r).toMatchObject({ ok: true, reference: "CHU8KX3A1B", amount: 450 });
  });
  it("accepts paying a little more", () => {
    expect(matchTelebirr("CHU8KX3A1B", telebirr({ settledAmount: "500.00 Birr" }), input).ok).toBe(true);
  });
  it("accepts a telebirr payment that landed in the café's CBE account", () => {
    const r = matchTelebirr(
      "CHU8KX3A1B",
      telebirr({
        bankName: "Commercial Bank of Ethiopia",
        creditedPartyAccountNo: "1000123455678",
        creditedPartyName: "Abebe Kebede Cafe",
      }),
      input,
    );
    expect(r).toMatchObject({ ok: true, reference: "CHU8KX3A1B", amount: 450 });
  });
  it.each([
    ["less than the order", { settledAmount: "449.00 Birr" }, /receipt is for 449.00/],
    ["another receiver", { creditedPartyAccountNo: "2519****0000" }, /isn't one of the café's telebirr numbers/],
    ["no receiver shown", { creditedPartyAccountNo: "" }, /didn't go to any of the café's telebirr numbers/],
    ["a different name", { creditedPartyName: "Someone Else" }, /telebirr account/],
    ["not completed", { transactionStatus: "Failed" }, /isn't completed/],
    ["paid to a bank that isn't the café's", { bankName: "Commercial Bank of Ethiopia", creditedPartyAccountNo: "1000999999999", creditedPartyName: "Someone Else" }, /bank account/],
    ["an old receipt", { paymentDate: "09-12-2026 09:00:00" }, /before you placed/],
    ["no date", { paymentDate: "" }, /date/],
    ["a different number", { receiptNo: "ZZZ8KX3A1B" }, /doesn't match/],
  ])("refuses %s", (_label, over, reason) => {
    const r = matchTelebirr("CHU8KX3A1B", telebirr(over), input);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(reason);
  });
  it("refuses when the café has no telebirr number", () => {
    expect(matchTelebirr("CHU8KX3A1B", telebirr(), { ...input, accounts: { ...accounts, telebirrPhone: "" } }).ok).toBe(false);
  });
  it("reads telebirr's receipt page", () => {
    const html = `<table>
      <tr><td>የከፋይ ስም/Payer Name</td><td class="x">Sara Tesfaye</td></tr>
      <tr><td>የከፋይ ቴሌብር ቁ./Payer telebirr no.</td><td>2519****8877</td></tr>
      <tr><td>የገንዘብ ተቀባይ ስም/Credited Party name</td><td>Abebe Kebede</td></tr>
      <tr><td>የገንዘብ ተቀባይ ቴሌብር ቁ./Credited party account no</td><td>2519****3344</td></tr>
      <tr><td>የክፍያው ሁኔታ/transaction status</td><td>Completed</td></tr>
      <tr><td class="receipttableTd receipttableTd2">CHU8KX3A1B</td><td class="receipttableTd">10-12-2026 13:05:10</td>
          <td>የተከፈለው መጠን/Settled Amount</td><td class="receipttableTd receipttableTd2">1,450.00 Birr</td></tr>
    </table>`;
    const r = parseTelebirrReceipt(html);
    expect(r).toMatchObject({
      payerName: "Sara Tesfaye",
      creditedPartyAccountNo: "2519****3344",
      transactionStatus: "Completed",
      receiptNo: "CHU8KX3A1B",
      paymentDate: "10-12-2026 13:05:10",
      settledAmount: "1,450.00 Birr",
      bankName: "",
    });
    expect(matchTelebirr("CHU8KX3A1B", r, { ...input, totalBirr: 1450 }).ok).toBe(true);
  });

  // The live page's layout (receipt checked by hand 2026-12-13, names changed): the
  // status label's cell has no </td>, and empty rows sit between filled ones.
  it("reads telebirr's real page, where the status label's cell isn't closed", () => {
    const html = `
      <tr><td style="width: 390px; text-align: left;">
        የከፋይ ስም/Payer Name
      </td>
      <td style="text-align: left"> Sara Tesfaye</td></tr>
      <tr><td class="auto-style3" style="text-align: left; width: 300px;">
        የከፋይ ቲን ቁ./ Payer TIN No
      </td>
      <td class="auto-style3" style="text-align: left"> </td></tr>
      <tr><td style="text-align: left; width: 300px;">

        የገንዘብ ተቀባይ ስም/Credited Party name
      </td>
      <td style="text-align: left">  Abebe Kebede</label></td></tr>
      <tr><td class="auto-style3" style="text-align: left; width: 300px;">
        የገንዘብ ተቀባይ ቴሌብር ቁ./Credited party account no
      </td>
      <td class="auto-style3" style="text-align: left"> 2519****3344
      </td></tr>

      <tr>
      <tr><td style="text-align: left; width: 300px;">
        የክፍያው ሁኔታ/transaction status
      <td style="text-align: left">Completed</td></tr>
      </table>
      <table>
      <tr><td class="receipttableTd receipttableTd2">
        የክፍያ ቁጥር/Invoice No.
      </td><td class="receipttableTd">
        የክፍያ ቀን/Payment date
      </td><td class="receipttableTd">
        የተከፈለው መጠን/Settled Amount
      </td></tr>
      <tr><td class="receipttableTd receipttableTd2"> CHU8KX3A1B</td>
      <td class="receipttableTd"> 10-12-2026 13:05:10</td>
      <td class="receipttableTd"> 4,160 Birr</td></tr>
      <tr><td>&nbsp;</td><td class="receipttableTd1">
        ጠቅላላ የተከፈለ/Total Paid Amount &nbsp;&nbsp;
      </td>
      <td class="receipttableTd receipttableTd2"> 4,166 Birr</td></tr>`;
    const r = parseTelebirrReceipt(html);
    expect(r).toEqual({
      payerName: "Sara Tesfaye",
      payerTelebirrNo: "",
      creditedPartyName: "Abebe Kebede",
      creditedPartyAccountNo: "2519****3344",
      transactionStatus: "Completed",
      receiptNo: "CHU8KX3A1B",
      paymentDate: "10-12-2026 13:05:10",
      settledAmount: "4,160 Birr",
      totalPaidAmount: "4,166 Birr",
      bankName: "",
    });
    expect(matchTelebirr("CHU8KX3A1B", r, { ...input, totalBirr: 4160 }).ok).toBe(true);
  });

  it("reads a telebirr-to-bank receipt whose account sits inside a label", () => {
    const html = `
      <tr><td>የከፋይ ስም/Payer Name</td><td> Sara Tesfaye</td></tr>
      <tr><td>የገንዘብ ተቀባይ ስም/Credited Party name</td><td> Commercial Bank of Ethiopia</label></td></tr>
      <tr><td>የገንዘብ ተቀባይ ቴሌብር ቁ./Credited party account no</td><td> 0003</td></tr>
      <tr><td>የክፍያው ሁኔታ/transaction status<td>Completed</td></tr>
      <tr><td>የባንክ አካውንት ቁጥር/Bank account number
        <td><label id="paid_reference_number">1000123455678   Abebe Kebede Cafe</label></td></tr>
      <tr><td>የተከፈለው መጠን/Settled Amount</td></tr>
      <tr><td class="receipttableTd receipttableTd2"> CHU8KX3A1B</td>
      <td class="receipttableTd"> 10-12-2026 13:05:10</td>
      <td class="receipttableTd"> 450.00 Birr</td></tr>`;
    const r = parseTelebirrReceipt(html);
    expect(r).toMatchObject({
      bankName: "Commercial Bank of Ethiopia",
      creditedPartyAccountNo: "1000123455678",
      creditedPartyName: "Abebe Kebede Cafe",
      receiptNo: "CHU8KX3A1B",
    });
    expect(matchTelebirr("CHU8KX3A1B", r, input).ok).toBe(true);
  });

  it("reads a label with no value cell as empty, not as the next row's text", () => {
    const html = `
      <tr><td>የክፍያው ሁኔታ/transaction status</td></tr>
      <tr><td>Completed</td></tr>`;
    expect(parseTelebirrReceipt(html).transactionStatus).toBe("");
  });
});

describe("transfer: CBE receipts", () => {
  it("accepts a payment of the full amount to the café's account", () => {
    expect(matchCbe(cbe(), "FT26344ABCDE", { ...input, totalBirr: 1450 })).toMatchObject({ ok: true, amount: 1450 });
  });
  it.each([
    ["less than the order", { amount: 100 }, /receipt is for 100.00/],
    ["another account", { receiverAccount: "1****0000" }, /CBE account/],
    ["another name", { receiver: "Other Person" }, /CBE account/],
    ["an old receipt", { dateText: "1/5/2026, 9:00:00 AM" }, /before you placed/],
    ["no date", { dateText: null }, /date/],
  ])("refuses %s", (_label, over, reason) => {
    const r = matchCbe(cbe(over as Partial<CbeReceipt>), "FT26344ABCDE", { ...input, totalBirr: 1450 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(reason);
  });
  it("refuses a receipt for a different reference", () => {
    expect(matchCbe(cbe(), "FT00000XXXXX", { ...input, totalBirr: 1450 }).ok).toBe(false);
  });
  it("reads what guests type or paste", () => {
    expect(parseCbeInput("ft26344abcde")).toEqual({ kind: "legacy", reference: "FT26344ABCDE", suffix: null });
    expect(parseCbeInput("FT26344ABCDE55678123")).toEqual({ kind: "legacy", reference: "FT26344ABCDE", suffix: "55678123" });
    expect(parseCbeInput("https://apps.cbe.com.et:100/?id=FT26344ABCDE55678123")).toEqual({
      kind: "legacy",
      reference: "FT26344ABCDE",
      suffix: "55678123",
    });
    expect(parseCbeInput("https://mbreciept.cbe.com.et/abc123def456ghi789")).toEqual({ kind: "new", token: "abc123def456ghi789" });
    expect(parseCbeInput("https://evil.example.com/?id=FT26344ABCDE55678123")).toBeNull();
    expect(parseCbeInput("hello")).toBeNull();
  });
  it("reads the PDF receipt's text", () => {
    const text = `Payer SARA TESFAYE Account 1****9911 Receiver ABEBE KEBEDE CAFE Account 1****5678
      Payment Date & Time 12/10/2026, 1:07:00 PM Reference No. (VAT Invoice No) FT26344ABCDE
      Reason / Type of service Order Transferred Amount 1,450.00 ETB`;
    expect(parseCbePdfText(text)).toMatchObject({
      payer: "Sara Tesfaye",
      receiver: "Abebe Kebede Cafe",
      receiverAccount: "1****5678",
      amount: 1450,
      reference: "FT26344ABCDE",
      dateText: "12/10/2026, 1:07:00 PM",
    });
    expect(parseCbePdfText("nothing useful")).toBeNull();
  });
});

describe("transfer: the café's accounts", () => {
  it("stores the telebirr number in one form and checks the CBE account", () => {
    expect(transferAccountWrites({ transferAccounts: { telebirrPhone: "+251 911 22 33 44", cbeAccount: "1000-1234-55678" } })).toEqual([
      ["transfer_telebirr_phone", "0911223344"],
      ["transfer_cbe_account", "1000123455678"],
    ]);
    expect(() => transferAccountWrites({ transferAccounts: { telebirrPhone: "12345" } })).toThrow();
    expect(() => transferAccountWrites({ transferAccounts: { cbeAccount: "abc" } })).toThrow();
    expect(transferAccountWrites({})).toEqual([]);
  });

  it("lets a waiter save their own accounts with the same checks", () => {
    const empty = {
      telebirrPhone: "",
      telebirrName: "",
      cbeAccount: "",
      cbeName: "",
      boaAccount: "",
      boaName: "",
      awashAccount: "",
      awashName: "",
      dashenAccount: "",
      dashenName: "",
    };
    expect(applyTransferAccountBody(empty, { transferAccounts: { telebirrPhone: "0911223344", cbeAccount: "1000123455678", cbeName: "Dawit" } })).toMatchObject({
      telebirrPhone: "0911223344",
      cbeAccount: "1000123455678",
      cbeName: "Dawit",
    });
    expect(() => applyTransferAccountBody(empty, { transferAccounts: { telebirrPhone: "12345" } })).toThrow();
  });

  it("stores several accounts of the same bank", () => {
    const writes = transferAccountListWrites({
      transferAccounts: {
        lists: {
          cbe: [
            { account: "1000123455678", name: "Abebe Cafe" },
            { account: "1000987654321", name: "Kebede Cafe" },
          ],
        },
      },
    });
    expect(writes).toEqual([
      ["transfer_cbe_list", JSON.stringify([
        { account: "1000123455678", name: "Abebe Cafe" },
        { account: "1000987654321", name: "Kebede Cafe" },
      ])],
      ["transfer_cbe_account", "1000123455678"],
      ["transfer_cbe_name", "Abebe Cafe"],
    ]);
    expect(() =>
      transferAccountListWrites({
        transferAccounts: { lists: { cbe: [{ account: "1000123455678", name: "A" }, { account: "1000123455678", name: "B" }] } },
      }),
    ).toThrow();
  });
});

describe("transfer: more than one account of the same bank", () => {
  const twoCbe = {
    ...accounts,
    lists: {
      telebirr: [{ account: accounts.telebirrPhone, name: accounts.telebirrName }],
      cbe: [
        { account: "1000123455678", name: "Abebe Kebede Cafe" },
        { account: "1000987612345", name: "Kebede Cafe" },
      ],
      boa: [{ account: accounts.boaAccount, name: accounts.boaName }],
      awash: [],
      dashen: [],
    },
  };

  it("accepts a CBE payment to the second account", () => {
    const r = matchCbe(cbe({ receiver: "Kebede Cafe", receiverAccount: "1****2345", amount: 450 }), "FT26344ABCDE", {
      ...input,
      accounts: twoCbe,
    });
    expect(r.ok).toBe(true);
  });

  it("still refuses a CBE payment to an account the café does not have", () => {
    const r = matchCbe(cbe({ receiver: "Someone Else", receiverAccount: "1****9999", amount: 450 }), "FT26344ABCDE", {
      ...input,
      accounts: twoCbe,
    });
    expect(r.ok).toBe(false);
  });

  it("reads the list, or the old single account", () => {
    expect(accountsForMethod(twoCbe, "cbe")).toHaveLength(2);
    expect(accountsForMethod(accounts, "cbe")).toEqual([{ account: accounts.cbeAccount, name: accounts.cbeName }]);
  });

  const twoTelebirr = {
    ...accounts,
    lists: {
      telebirr: [
        { account: "0911223344", name: "Abebe Kebede" },
        { account: "0935153865", name: "Natnael Yohanis Bogale" },
      ],
      cbe: [
        { account: "1000123455678", name: "Abebe Kebede Cafe" },
        { account: "1000223054367", name: "Natnael Yohanis Bogale" },
      ],
      boa: [{ account: accounts.boaAccount, name: accounts.boaName }],
      awash: [],
      dashen: [],
    },
  };

  it("accepts a telebirr payment to the second café telebirr number", () => {
    const r = matchTelebirr(
      "CHU8KX3A1B",
      telebirr({ creditedPartyName: "Natnael Yohannes Bogale", creditedPartyAccountNo: "2519****3865" }),
      { ...input, accounts: twoTelebirr },
    );
    expect(r.ok).toBe(true);
  });

  it("accepts a telebirr payment that landed in the second café CBE account", () => {
    const r = matchTelebirr(
      "CHU8KX3A1B",
      telebirr({
        bankName: "Commercial Bank of Ethiopia",
        creditedPartyAccountNo: "1000223054367",
        creditedPartyName: "Natnael Yohanis Bogale",
      }),
      { ...input, accounts: twoTelebirr },
    );
    expect(r.ok).toBe(true);
  });

  it("refuses a telebirr payment whose number is on neither café telebirr", () => {
    const r = matchTelebirr(
      "DLJ5SWML3T",
      telebirr({
        receiptNo: "DLJ5SWML3T",
        creditedPartyName: "Natnael Yohannes Bogale",
        creditedPartyAccountNo: "2519****0384",
      }),
      { ...input, accounts: twoTelebirr },
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/2519\*\*\*\*0384/);
  });
});

describe("transfer: Bank of Abyssinia receipts", () => {
  const boa = (over: Partial<BoaReceipt> = {}): BoaReceipt => ({
    payer: "Sara Tesfaye",
    payerAccount: "7****1111",
    receiver: "ABEBE KEBEDE CAFE",
    receiverAccount: "8****4567",
    amount: 450,
    dateText: "10/12/26 13:05",
    reference: "FT26344ABC12",
    reason: null,
    ...over,
  });

  it("reads the reference from what the guest typed or the receipt link", () => {
    expect(parseBoaInput("ft26344abc12")).toEqual({ reference: "FT26344ABC12", suffix: null });
    expect(parseBoaInput("FT26344ABC12 34567")).toEqual({ reference: "FT26344ABC12", suffix: "34567" });
    expect(parseBoaInput("https://cs.bankofabyssinia.com/slip/?trx=FT26344ABC1234567")).toEqual({
      reference: "FT26344ABC12",
      suffix: "34567",
    });
    // BOA's links sometimes repeat the reference at the end.
    expect(parseBoaInput("https://cs.bankofabyssinia.com/slip/?trx=FT26344ABC1234567FT26344ABC12")).toEqual({
      reference: "FT26344ABC12",
      suffix: "34567",
    });
    expect(parseBoaInput("https://evil.example/slip/?trx=FT26344ABC1234567")).toBeNull();
    expect(parseBoaInput("CHU8KX3A1B")).toBeNull();
  });

  // The shape of BOA's real answer for a telebirr → BOA payment (checked by
  // hand 2026-12-14; names and numbers changed).
  it("reads BOA's real answer and accepts it for the café's account", () => {
    const r = mapBoaRow({
      "VAT (15%)": "0",
      "Transferred Amount in word": "FOUR HUNDRED FIFTY ETB ONLY",
      "Transaction Type": "Acct Transfer Telebirr to Accounts",
      "Receiver's Account": "8*****67",
      "Service Charge": "0",
      "Payment Reference": "20261210130512",
      "Tel.": "+251****51",
      Narrative: "Transfer",
      "Transferred Amount": "450.00",
      currency: "ETB",
      "Transaction Reference": "FT26344ABC12",
      "Transaction Date": "10/12/26 13:05",
      "Receiver's Name": "ABEBE KEBEDE CAFE",
      "Total Amount including VAT": "450.00",
    });
    expect(r).toMatchObject({ reference: "FT26344ABC12", amount: 450, receiverAccount: "8*****67", payer: null });
    expect(matchBoa(r!, "FT26344ABC12", input)).toMatchObject({ ok: true, amount: 450 });
    // BOA's answer for a wrong reference has no amount: not a receipt.
    expect(mapBoaRow({ "Tel.": "+251****51", "Payer's Name": "Invalid reference number" })).toBeNull();
  });

  it("maps BOA's rows and refuses one without a reference or amount", () => {
    expect(
      mapBoaRow({
        "Transaction Reference": "ft26344abc12",
        "Transferred Amount": "1,450.00 ETB",
        "Receiver's Name": "Abebe Kebede Cafe",
        "Receiver's Account": "8****4567",
        "Transaction Date": "10/12/26 13:05",
      }),
    ).toMatchObject({ reference: "FT26344ABC12", amount: 1450, receiverAccount: "8****4567" });
    expect(mapBoaRow({ "Transferred Amount": "450" })).toBeNull();
    expect(mapBoaRow({ "Transaction Reference": "FT26344ABC12" })).toBeNull();
  });

  it("matches masked accounts of any bank, fail-closed", () => {
    expect(maskedAccountMatches("8****4567", "81234567")).toBe(true);
    expect(maskedAccountMatches("812***567", "81234567")).toBe(true);
    expect(maskedAccountMatches("81234567", "81234567")).toBe(true);
    expect(maskedAccountMatches("9****4567", "81234567")).toBe(false);
    expect(maskedAccountMatches("****67", "81234567")).toBe(false);
    // BOA's receipts show the first digit and the last 2 (seen on a real one).
    expect(maskedAccountMatches("8*****67", "81234567")).toBe(true);
    expect(maskedAccountMatches("8*****57", "81234567")).toBe(false);
    expect(maskedAccountMatches("9*****67", "81234567")).toBe(false);
    expect(maskedAccountMatches("8*****7", "81234567")).toBe(false);
    expect(maskedAccountMatches("", "81234567")).toBe(false);
  });

  it("reads BOA dates as Ethiopian time", () => {
    const at = (s: string) => boaDateCandidates(s).map((d) => d.toISOString());
    expect(at("13-Dec-2026 09:51")).toEqual(["2026-12-13T06:51:00.000Z"]);
    expect(at("Dec 13, 2026 9:51 AM")).toEqual(["2026-12-13T06:51:00.000Z"]);
    expect(at("13/12/26 09:51")).toEqual(["2026-12-13T06:51:00.000Z"]);
    // Day first only: a real receipt's "11/12/26 08:53" is 11 December, never 12 November.
    expect(at("11/12/26 08:53")).toEqual(["2026-12-11T05:53:00.000Z"]);
    expect(at("2026-12-13T06:51:00Z")).toEqual(["2026-12-13T06:51:00.000Z"]);
    expect(at("yesterday")).toEqual([]);
  });

  it("accepts a payment to the café made for this order", () => {
    expect(matchBoa(boa(), "FT26344ABC12", input)).toMatchObject({ ok: true, reference: "FT26344ABC12", amount: 450 });
  });

  it("refuses everything else", () => {
    const no = (r: BoaReceipt, ref = "FT26344ABC12") => matchBoa(r, ref, input).ok;
    expect(no(boa(), "FT26344ZZZ99")).toBe(false);
    expect(no(boa({ receiverAccount: null }))).toBe(false); // never skip the receiver check
    expect(no(boa({ receiverAccount: "8****9999" }))).toBe(false);
    expect(no(boa({ receiver: "Someone Else" }))).toBe(false);
    expect(no(boa({ amount: 400 }))).toBe(false);
    expect(no(boa({ amount: null }))).toBe(false);
    expect(no(boa({ dateText: "01/12/26 09:00" }))).toBe(false); // before the order
    expect(no(boa({ dateText: null }))).toBe(false);
    expect(matchBoa(boa(), "FT26344ABC12", { ...input, accounts: { ...accounts, boaAccount: "" } }).ok).toBe(false);
  });

  it("stores the BOA account as digits", () => {
    expect(transferAccountWrites({ transferAccounts: { boaAccount: "8123 4567", boaName: " Abebe  Cafe " } })).toEqual([
      ["transfer_boa_account", "81234567"],
      ["transfer_boa_name", "Abebe Cafe"],
    ]);
    expect(() => transferAccountWrites({ transferAccounts: { boaAccount: "12ab" } })).toThrow();
  });
});

// Awash's public receipt page, laid out as a real one (checked by hand 2026-12-14;
// names and numbers changed): rows of label | ":" | value, and the title.
const awashPage = (over: { title?: string; receiver?: string; account?: string; amount?: string; date?: string } = {}) => `
<html><head><title>${over.title ?? "Transfer successful"}</title><style>td { padding: 2px; }</style></head><body>
<table class="info-table">
<tr><td><tt><span>Customer Name </span></tt></td><td><tt><span>: </span></tt></td><td><tt><span>SARA TESFAYE ALEMU</span></tt></td></tr>
<tr><td><tt><span>Account No </span></tt></td><td><tt><span>: </span></tt></td><td><tt><span>01320******200/BANK</span></tt></td></tr>
</table>
<table class="info-table">
<tr><td><tt><span>Transaction Date </span></tt></td><td><tt><span>: </span></tt></td><td><tt><span>${over.date ?? "2026-12-10 13:05:10"}</span></tt></td></tr>
<tr><td><tt><span>Transaction Type </span></tt></td><td><tt><span>: </span></tt></td><td><tt><span>Send To Bank</span></tt></td></tr>
<tr><td><tt><span>Amount </span></tt></td><td><tt><span>: </span></tt></td><td><tt><span>${over.amount ?? "1,450 ETB"}</span></tt></td></tr>
<tr><td><tt><span>Charge </span></tt></td><td><tt><span>: </span></tt></td><td><tt><span>4.00 ETB</span></tt></td></tr>
<tr><td><tt><span>Sender Account </span></tt></td><td><tt><span>: </span></tt></td><td><tt><span>01320******200/BANK</span></tt></td></tr>
<tr><td><tt><span>Sender Name </span></tt></td><td><tt><span>: </span></tt></td><td><tt><span>SARA TESFAYE ALEMU</span></tt></td></tr>
<tr><td><tt><span>Receiver Account </span></tt></td><td><tt><span>: </span></tt></td><td><tt><span>${over.account ?? "01320******8800"}</span></tt></td></tr>
<tr><td><tt><span>Receiver Name </span></tt></td><td><tt><span>: </span></tt></td><td><tt><span>${over.receiver ?? "ABEBE KEBEDE CAFE"}</span></tt></td></tr>
<tr><td><tt><span>Reason </span></tt></td><td><tt><span>: </span></tt></td><td><tt><span>Order</span></tt></td></tr>
<tr><td><tt><span>Transaction ID </span></tt></td><td><tt><span>: </span></tt></td><td><tt><span>261210130510184</span></tt></td></tr>
</table></body></html>`;

describe("transfer: Awash receipts", () => {
  const awashAccounts = { ...accounts, awashAccount: "013201234568800", awashName: "Abebe Kebede Cafe" };
  const awashInput: MatchInput = { ...input, totalBirr: 1450, accounts: awashAccounts };

  it("reads Awash's receipt page", () => {
    expect(parseAwashReceipt(awashPage())).toEqual({
      successful: true,
      transactionType: "Send To Bank",
      payer: "SARA TESFAYE ALEMU",
      payerAccount: "01320******200/BANK",
      receiver: "ABEBE KEBEDE CAFE",
      receiverAccount: "01320******8800",
      amount: 1450,
      dateText: "2026-12-10 13:05:10",
      reference: "261210130510184",
      reason: "Order",
    });
    expect(parseAwashReceipt("<html><title>Error</title></html>")).toBeNull();
  });

  it("accepts a payment to the café's Awash account made for this order", () => {
    expect(matchAwash(parseAwashReceipt(awashPage())!, awashInput)).toMatchObject({ ok: true, reference: "261210130510184", amount: 1450 });
  });

  it("accepts Awash → the café's CBE account (the receiver is the CBE account)", () => {
    const r = parseAwashReceipt(awashPage({ account: "10001******5678" }))!;
    expect(matchAwash(r, { ...awashInput, accounts: { ...accounts, awashAccount: "", awashName: "" } }).ok).toBe(true);
  });

  it.each([
    ["not successful", { title: "Transfer failed" }, /didn't go through/],
    ["another account", { account: "01320******9900" }, /café's account/],
    ["another name", { receiver: "SOMEONE ELSE" }, /café's account/],
    ["less than the order", { amount: "1,000 ETB" }, /receipt is for 1,000.00/],
    ["an old receipt", { date: "2026-12-01 09:00:00" }, /before you placed/],
    ["no date", { date: "" }, /date/],
  ])("refuses %s", (_label, over, reason) => {
    const r = matchAwash(parseAwashReceipt(awashPage(over))!, awashInput);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(reason);
  });

  it("refuses everything when the café has no Awash or CBE account", () => {
    const none = { ...accounts, cbeAccount: "", awashAccount: "", awashName: "" };
    expect(matchAwash(parseAwashReceipt(awashPage())!, { ...awashInput, accounts: none }).ok).toBe(false);
  });

  it("only ever fetches Awash's receipt page", () => {
    const link = "https://awashpay.awashbank.com:8225/-2KL7HM344O-6QGJAP";
    expect(parseAwashInput(`${link}.`)).toBe(link); // the SMS puts a full stop after it
    expect(parseAwashInput("awashpay.awashbank.com:8225/-2KL7HM344O-6QGJAP")).toBe(link);
    expect(parseAwashInput("https://evil.example:8225/-2KL7HM344O-6QGJAP")).toBeNull();
    expect(parseAwashInput("https://awashpay.awashbank.com:9999/-2KL7HM344O-6QGJAP")).toBeNull();
    expect(parseAwashInput("https://awashpay.awashbank.com:8225/awashbirrpro/receipts/x")).toBeNull();
    expect(parseAwashInput("261204061430184")).toBeNull();
  });

  it("stores the Awash account as digits", () => {
    expect(transferAccountWrites({ transferAccounts: { awashAccount: "0132 0123 4568 800", awashName: " Abebe  Cafe " } })).toEqual([
      ["transfer_awash_account", "013201234568800"],
      ["transfer_awash_name", "Abebe Cafe"],
    ]);
    expect(() => transferAccountWrites({ transferAccounts: { awashAccount: "12ab" } })).toThrow();
  });
});

// Dashen's public receipt page, laid out as a real one (checked by hand
// 2026-12-14; names and numbers changed).
const dashenPage = (over: { bank?: string; account?: string; receiver?: string; amount?: string; date?: string; ref?: string } = {}) => `
<html><head><title>Receipt</title></head><body><section><div>
<p><strong>Sender Name:</strong> Sara Tesfaye Alemu</p><p><strong>Sender Account Number:</strong> 5002******011</p><p><strong>Service Type:</strong> Transfer to Dashen Bank</p><p><strong>Transaction Channel:</strong> Dashen Bank Super App</p><p><strong>Narrative:</strong> Transfer to Dashen Bank</p><p><strong>Receiver Name:</strong> ${over.receiver ?? "Abebe Kebede Cafe"}</p><p><strong>Beneficiary Bank Name: </strong> ${over.bank ?? "Dashen Bank Sc"}</p><p><strong>Institution Name: </strong> Dashen Bank sc</p><p><strong>Receiver Account Number: </strong> ${over.account ?? "5173******011"}</p><p><strong>Transaction Reference:</strong> ${over.ref ?? "173WDTS2634401Ab"}</p><p><strong>Transfer Reference:</strong> WDTS3176504701240938668</p><p><strong>Transaction Date:</strong> ${over.date ?? "Dec 10, 2026, 01:05:39 pm"}</p>
</div></section>
<table><tr>
<td>Transaction Amount</td>
<td >${over.amount ?? "ETB 1450.00"}</td>
</tr><tr><td>Service Charge</td><td >ETB 0.00</td></tr>
<tr class="total"><td>Total</td><td>ETB 1,450.00</td></tr></table></body></html>`;

describe("transfer: Dashen receipts", () => {
  const dashenInput: MatchInput = { ...input, totalBirr: 1450, accounts: { ...accounts, dashenAccount: "5173123456011", dashenName: "Abebe Kebede Cafe" } };
  const ref = "173WDTS2634401Ab";

  it("reads Dashen's receipt page", () => {
    expect(parseDashenReceipt(dashenPage())).toEqual({
      payer: "Sara Tesfaye Alemu",
      payerAccount: "5002******011",
      receiver: "Abebe Kebede Cafe",
      receiverAccount: "5173******011",
      receiverBank: "Dashen Bank Sc",
      serviceType: "Transfer to Dashen Bank",
      amount: 1450,
      dateText: "Dec 10, 2026, 01:05:39 pm",
      reference: ref,
    });
    expect(parseDashenReceipt("<html>prod app!</html>")).toBeNull();
  });

  it("accepts a payment to the café's Dashen account, in capitals so it can't be reused by changing case", () => {
    const r = parseDashenReceipt(dashenPage())!;
    expect(matchDashen(r, ref, dashenInput)).toMatchObject({ ok: true, reference: "173WDTS2634401AB", amount: 1450 });
    expect(matchDashen(r, ref.toLowerCase(), dashenInput)).toMatchObject({ ok: true, reference: "173WDTS2634401AB" });
  });

  it("accepts Dashen → the café's CBE account only when the receipt names CBE", () => {
    const toCbe = parseDashenReceipt(dashenPage({ bank: "Commercial Bank of Ethiopia", account: "10001******5678" }))!;
    expect(matchDashen(toCbe, ref, dashenInput).ok).toBe(true);
    // CBE-looking digits, but the receipt says the money went to Dashen.
    const cafeCbeOnly = { ...dashenInput, accounts: { ...accounts, cbeAccount: "5173123456011" } };
    expect(matchDashen(parseDashenReceipt(dashenPage())!, ref, cafeCbeOnly).ok).toBe(false);
  });

  it.each([
    ["another account", { account: "5173******999" }, /café's account/],
    ["another bank", { bank: "Awash Bank" }, /café's account/],
    ["another name", { receiver: "Someone Else" }, /café's account/],
    ["less than the order", { amount: "ETB 1000.00" }, /receipt is for 1,000.00/],
    ["an old receipt", { date: "Dec 1, 2026, 09:00:00 am" }, /before you placed/],
    ["a different reference", { ref: "173WDTS2634401Zz" }, /doesn't match/],
  ])("refuses %s", (_label, over, reason) => {
    const r = matchDashen(parseDashenReceipt(dashenPage(over))!, ref, dashenInput);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(reason);
  });

  it("takes a typed reference or Dashen's receipt link, and nothing else", () => {
    expect(parseDashenInput(" 173WDTS2634401Ab ")).toBe(ref);
    expect(parseDashenInput("https://receipts.dashenbanksc.com/receipt/173WDTS2634401Ab")).toBe(ref);
    expect(parseDashenInput("https://evil.example/receipt/173WDTS2634401Ab")).toBeNull();
    expect(parseDashenInput("https://receipts.dashenbanksc.com/other/173WDTS2634401Ab")).toBeNull();
    expect(parseDashenInput("superappreceipt_979a.edef")).toBeNull();
  });

  it("stores the Dashen account as digits", () => {
    expect(transferAccountWrites({ transferAccounts: { dashenAccount: "5173 1234 56011", dashenName: " Abebe  Cafe " } })).toEqual([
      ["transfer_dashen_account", "5173123456011"],
      ["transfer_dashen_name", "Abebe Cafe"],
    ]);
    expect(() => transferAccountWrites({ transferAccounts: { dashenAccount: "12ab" } })).toThrow();
  });
});

describe("transfer: the owner's bulk check (any amount, last 24 hours)", () => {
  const now = new Date("2026-12-10T10:20:00Z");
  const owner: MatchInput = {
    totalBirr: 0,
    accounts,
    startedAt: new Date(now.getTime() - 24 * 60 * 60_000),
    now,
    staleReason: "This receipt is more than 24 hours old.",
  };

  it("accepts any amount paid within the last 24 hours", () => {
    const r = matchTelebirr("CHU8KX3A1B", telebirr({ settledAmount: "12.00 Birr", paymentDate: "09-12-2026 14:00:00" }), owner);
    expect(r).toMatchObject({ ok: true, amount: 12 });
  });

  it("refuses a receipt older than 24 hours, in the owner's words", () => {
    const r = matchTelebirr("CHU8KX3A1B", telebirr({ paymentDate: "08-12-2026 13:05:10" }), owner);
    expect(r).toEqual({ ok: false, reason: "This receipt is more than 24 hours old." });
    const c = matchCbe(cbe({ dateText: "12/8/2026, 1:07:00 PM" }), "FT26344ABCDE", owner);
    expect(c).toEqual({ ok: false, reason: "This receipt is more than 24 hours old." });
  });

  it("keeps the guest's wording when no reason is given", () => {
    const r = matchTelebirr("CHU8KX3A1B", telebirr({ paymentDate: "08-12-2026 13:05:10" }), input);
    expect(r).toEqual({ ok: false, reason: "This receipt is from before you placed this order." });
  });
});
