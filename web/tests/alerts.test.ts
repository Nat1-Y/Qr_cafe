import { expect, it } from "vitest";
import { createI18n } from "@/lib/shared/i18n-engine";
import { alerts } from "@/lib/i18n/am/alerts";

// The server sends these sentences ready-made, on the bell and to phones.
it.each([
  ["Buying request PR-0001 waits for your OK", "የግዢ ጥያቄ PR-0001 የእርስዎን ፈቃድ ይጠብቃል"],
  ["Abebe K. sent it. “For the weekend”. Approve, send back or reject.", "የላከው Abebe K.። “For the weekend”። ያጽድቁ፣ ይመልሱ ወይም ውድቅ ያድርጉ።"],
  ["Abebe fixed it and sent it again. Approve, send back or reject.", "Abebe አስተካክሎ እንደገና ልኳል። ያጽድቁ፣ ይመልሱ ወይም ውድቅ ያድርጉ።"],
  ["By Meron. Fix this: Ask for 300", "በMeron። ይህን ያስተካክሉ፦ Ask for 300"],
  ["Table 5 is asking for the bill", "ጠረጴዛ 5 ቢል እየጠየቀ ነው"],
  ["Table 5 can't finish paying by telebirr", "ጠረጴዛ 5 በtelebirr መክፈል አልቻለም"],
  ["3 cleaning jobs are not done", "3 የጽዳት ስራዎች አልተሰሩም"],
  ["Abebe owes 500 ETB", "Abebe 500 ETB ዱቤ አለበት"],
  ["Bought: request #4 for Bar 2. Please receive it.", "ተገዝቷል፦ ጥያቄ #4 ለBar 2። እባክዎ ይቀበሉ።"],
])("says %s in Amharic", (english, amharic) => {
  const i = createI18n([alerts]);
  i.setLang("am");
  expect(i.tr(english)).toBe(amharic);
});
