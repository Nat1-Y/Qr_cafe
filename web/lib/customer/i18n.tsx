"use client";

// Every word a guest sees, in English and Amharic. Short, warm, plain — no
// codes, no jargon ("cart", "session"), nothing a first-time phone user would
// have to guess at. Add a key to `en` and TypeScript requires it in `am`.
import { createContext, useCallback, useContext, useEffect, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { readJSON, storageKeys, writeJSON } from "./storage";

export type Lang = "en" | "am";

const en = {
  langName: "English",
  switchTo: "አማርኛ",
  switchToLabel: "Switch to Amharic",
  welcomeTitle: "Welcome to {cafe}",
  welcomeSub: "Order from your phone. We'll bring it to your table.",
  pickTableTitle: "Which table are you at?",
  pickTableHint: "Look for the number on your table.",
  table: "Table {n}",
  tableWord: "Table",
  changeTable: "Change table",
  change: "Change",
  tableAgain: "Please choose your table again.",
  closedTitle: "We're not taking phone orders right now",
  closed_not_available: "Please order with a member of staff.",
  closed_closed_now: "Please order with a member of staff.",
  closed_no_payment: "Paying from your phone isn't available right now. Please order with a member of staff.",
  closedHours: "Phone orders: {open} – {close}",
  callCafe: "Call the café",
  seeMenu: "Look at the menu",
  viewOnly: "You can look at the menu. To order, please ask a member of staff.",
  qrBrokenTitle: "This QR code isn't working",
  qrBrokenBody: "Please ask a member of staff for help.",
  steps: "Ordering steps",
  stepTable: "Table",
  stepChoose: "Choose",
  stepSend: "Send",
  menuTitle: "What would you like?",
  search: "Search the menu",
  clearSearch: "Clear search",
  noResults: "Nothing matches “{q}”.",
  categories: "Menu sections",
  allSections: "All",
  popular: "Popular",
  recommended: "Recommended",
  minutes: "About {n} min",
  soldOut: "Sold out",
  fewLeft: "Only a few left",
  add: "Add",
  addItem: "Add {name}",
  inOrder: "In your order",
  moreAbout: "More about {name}",
  quantity: "How many?",
  decrease: "One less",
  increase: "One more",
  remove: "Remove",
  removeItem: "Remove {name}",
  noteLabel: "Anything special?",
  notePlaceholder: "For example: no sugar",
  noteHint: "Optional",
  addToOrder: "Add to my order",
  addPrice: "Add to my order · {price}",
  close: "Close",
  itemCount: "{n} items",
  itemCountOne: "1 item",
  seeOrder: "See my order",
  addedLive: "{name} added. {count} in your order.",
  reviewTitle: "Check your order",
  back: "Back",
  backToMenu: "Back to the menu",
  bringTo: "We'll bring it to",
  addMoreFood: "Add more food or drinks",
  emptyOrder: "Nothing here yet.",
  addOrderNote: "Add a message for the kitchen",
  orderNote: "Message for the kitchen",
  orderNotePlaceholder: "For example: please bring everything together",
  total: "Total",
  sendOrder: "Send my order",
  sending: "Sending…",
  payNow: "Pay {amount}",
  payLater: "You pay at the counter. Your order goes to the kitchen now.",
  payAtCounter: "Pay at the counter when you're ready. Show your order number.",
  payFirstNote: "Pay first and your order goes straight to the kitchen.",
  securedOnline: "Safe online payment",
  openingPayment: "Opening the payment page…",
  confirmingPayment: "Confirming your payment…",
  confirmingHint: "This only takes a moment.",
  stillWaiting: "We're still waiting to hear from the payment service.",
  notPaidYet: "Your payment isn't confirmed yet.",
  continuePaying: "Continue paying",
  checkAgain: "Check again",
  paymentCancelled: "Payment cancelled. Nothing was ordered. Your dishes are still here.",
  paymentFailed: "The payment didn't go through, so nothing was ordered. Please try again.",
  paymentExpired: "That payment took too long, so nothing was ordered. Please try again.",
  paidSentBody: "Payment received. Your order is on its way to the kitchen.",
  paidNeedsHelpTitle: "We got your payment",
  paidNeedsHelp: "But we couldn't send your order. Please show this screen to a member of staff. They will fix it or give your money back.",
  paymentRef: "Payment number",
  pricesHidden: "Prices are shown at the counter.",
  changedTitle: "We updated your order",
  changedBody: "A few things changed while you were choosing. Check your order, then send it again.",
  changed_sold_out: "{name} just sold out. We took it out.",
  changed_unavailable: "{name} isn't available right now. We took it out.",
  changed_price_changed: "{name} now costs {price}.",
  reviewOrder: "Check my order",
  someItem: "An item",
  thanksTitle: "Thank you!",
  sentBody: "Your order is on its way to the kitchen.",
  addedTitle: "Added to your order",
  addedBody: "The kitchen has your new items.",
  yourNumber: "Your order number",
  orderNumber: "Order {n}",
  stepReceived: "We got your order",
  stepPreparing: "Being prepared",
  stepServed: "On your table",
  stepNow: "Now",
  paid: "Paid",
  notPaid: "Not paid yet",
  waitingStaff: "A member of staff will confirm your order in a moment.",
  cancelled: "This order was cancelled. Please ask a member of staff.",
  yourOrders: "Your orders",
  ordersCountOne: "1 order",
  ordersCount: "{n} orders",
  seeMyOrders: "See",
  billTitle: "Your bill",
  billPaid: "Paid",
  billToPay: "Left to pay",
  earlierOrders: "Earlier orders",
  orderMore: "Order more",
  callWaiter: "Call a waiter",
  askBill: "Ask for the bill",
  waiterComing: "A waiter is coming to {table}.",
  billComing: "We'll bring the bill to {table}.",
  howToPay: "How would you like to pay?",
  liveStatus: "Order {n}: {stage}",
  offline: "You have no internet. Your order is safe here until it comes back.",
  tryAgain: "Try again",
  errNetwork: "We couldn't reach the café. Check your connection and try again.",
  errSlowDown: "That's a lot of orders in a short time. Please wait a few minutes, or ask a member of staff.",
  errSession: "You waited too long. Scan the café's QR code again.",
  errInput: "Please check your order and try again.",
  errClosed: "We're not taking phone orders right now. Please order with a member of staff.",
  errGeneric: "Something went wrong. Please try again.",
  menuLoadError: "We couldn't load the menu.",
  imageOf: "Photo of {name}",
  poweredBy: "Powered by {company}",
  nytTitle: "Do you own a café or restaurant?",
  nytBody: "Get a QR menu like this one, plus a till and daily reports, from {company}.",
  nytCta: "Visit {site}",
} as const;

export type MessageKey = keyof typeof en;

const am: Record<MessageKey, string> = {
  langName: "አማርኛ",
  switchTo: "English",
  switchToLabel: "ወደ እንግሊዝኛ ቀይር",
  welcomeTitle: "እንኳን ወደ {cafe} በደህና መጡ",
  welcomeSub: "በስልክዎ ይዘዙ። ወደ ጠረጴዛዎ እናመጣለን።",
  pickTableTitle: "የትኛው ጠረጴዛ ላይ ነዎት?",
  pickTableHint: "በጠረጴዛዎ ላይ ያለውን ቁጥር ይመልከቱ።",
  table: "ጠረጴዛ {n}",
  tableWord: "ጠረጴዛ",
  changeTable: "ጠረጴዛ ቀይር",
  change: "ቀይር",
  tableAgain: "እባክዎ ጠረጴዛዎን እንደገና ይምረጡ።",
  closedTitle: "አሁን በስልክ ትዕዛዝ አንቀበልም",
  closed_not_available: "እባክዎ በአስተናጋጅ በኩል ይዘዙ።",
  closed_closed_now: "እባክዎ በአስተናጋጅ በኩል ይዘዙ።",
  closed_no_payment: "አሁን ከስልክዎ መክፈል አይቻልም። እባክዎ በአስተናጋጅ በኩል ይዘዙ።",
  closedHours: "በስልክ የምንቀበልበት ሰዓት፦ {open} – {close}",
  callCafe: "ካፌውን ይደውሉ",
  seeMenu: "ምናሌውን ይመልከቱ",
  viewOnly: "ምናሌውን ማየት ይችላሉ። ለማዘዝ እባክዎ አስተናጋጅ ይጠይቁ።",
  qrBrokenTitle: "ይህ QR ኮድ አይሰራም",
  qrBrokenBody: "እባክዎ አስተናጋጅ ይጠይቁ።",
  steps: "የማዘዣ ደረጃዎች",
  stepTable: "ጠረጴዛ",
  stepChoose: "ይምረጡ",
  stepSend: "ይላኩ",
  menuTitle: "ምን ይፈልጋሉ?",
  search: "ምናሌ ውስጥ ይፈልጉ",
  clearSearch: "ፍለጋውን አጽዳ",
  noResults: "ከ“{q}” ጋር የሚመሳሰል የለም።",
  categories: "የምናሌ ክፍሎች",
  allSections: "ሁሉም",
  popular: "ተወዳጅ",
  recommended: "የሚመከር",
  minutes: "{n} ደቂቃ ገደማ",
  soldOut: "አልቋል",
  fewLeft: "ጥቂት ብቻ ቀርቷል",
  add: "ጨምር",
  addItem: "{name} ጨምር",
  inOrder: "በትዕዛዝዎ ውስጥ",
  moreAbout: "ስለ {name} ተጨማሪ",
  quantity: "ስንት?",
  decrease: "አንድ ቀንስ",
  increase: "አንድ ጨምር",
  remove: "አስወግድ",
  removeItem: "{name} አስወግድ",
  noteLabel: "ልዩ ፍላጎት አለዎት?",
  notePlaceholder: "ለምሳሌ፦ ያለ ስኳር",
  noteHint: "ካስፈለገ",
  addToOrder: "ወደ ትዕዛዜ ጨምር",
  addPrice: "ወደ ትዕዛዜ ጨምር · {price}",
  close: "ዝጋ",
  itemCount: "{n} ዕቃ",
  itemCountOne: "1 ዕቃ",
  seeOrder: "ትዕዛዜን እይ",
  addedLive: "{name} ተጨምሯል። በትዕዛዝዎ ውስጥ {count}።",
  reviewTitle: "ትዕዛዝዎን ያረጋግጡ",
  back: "ተመለስ",
  backToMenu: "ወደ ምናሌው ተመለስ",
  bringTo: "የምናመጣው ወደ",
  addMoreFood: "ሌላ ምግብ ወይም መጠጥ ጨምር",
  emptyOrder: "እስካሁን ምንም የለም።",
  addOrderNote: "ለማብሰያ ቤቱ መልዕክት ጨምር",
  orderNote: "ለማብሰያ ቤቱ መልዕክት",
  orderNotePlaceholder: "ለምሳሌ፦ ሁሉንም አንድ ላይ አምጡልን",
  total: "ጠቅላላ",
  sendOrder: "ትዕዛዜን ላክ",
  sending: "እየተላከ ነው…",
  payNow: "{amount} ይክፈሉ",
  payLater: "ክፍያ ካውንተር ላይ ነው። ትዕዛዝዎ አሁን ወደ ማብሰያ ቤቱ ይሄዳል።",
  payAtCounter: "ሲጨርሱ ካውንተር ላይ ይክፈሉ። የትዕዛዝ ቁጥርዎን ያሳዩ።",
  payFirstNote: "መጀመሪያ ይክፈሉ፤ ትዕዛዝዎ ወዲያው ወደ ማብሰያ ቤቱ ይሄዳል።",
  securedOnline: "ደህንነቱ የተጠበቀ የኦንላይን ክፍያ",
  openingPayment: "የክፍያ ገጹን በመክፈት ላይ…",
  confirmingPayment: "ክፍያዎን በማረጋገጥ ላይ…",
  confirmingHint: "ትንሽ ብቻ ይጠብቁ።",
  stillWaiting: "ከክፍያ አገልግሎቱ መልስ እየጠበቅን ነው።",
  notPaidYet: "ክፍያዎ ገና አልተረጋገጠም።",
  continuePaying: "ክፍያውን ይቀጥሉ",
  checkAgain: "እንደገና አረጋግጥ",
  paymentCancelled: "ክፍያው ተሰርዟል። ምንም አልታዘዘም። የመረጧቸው ምግቦች እዚሁ አሉ።",
  paymentFailed: "ክፍያው አልተሳካም፤ ምንም አልታዘዘም። እባክዎ እንደገና ይሞክሩ።",
  paymentExpired: "የክፍያው ጊዜ አልፏል፤ ምንም አልታዘዘም። እባክዎ እንደገና ይሞክሩ።",
  paidSentBody: "ክፍያዎ ደርሷል። ትዕዛዝዎ ወደ ማብሰያ ቤቱ እየሄደ ነው።",
  paidNeedsHelpTitle: "ክፍያዎ ደርሶናል",
  paidNeedsHelp: "ነገር ግን ትዕዛዝዎን መላክ አልቻልንም። እባክዎ ይህን ገጽ ለአስተናጋጅ ያሳዩ፤ ያስተካክሉታል ወይም ገንዘብዎን ይመልሳሉ።",
  paymentRef: "የክፍያ መለያ",
  pricesHidden: "ዋጋዎቹ ካውንተር ላይ ይታያሉ።",
  changedTitle: "ትዕዛዝዎን አስተካክለናል",
  changedBody: "እየመረጡ ሳሉ ጥቂት ነገሮች ተቀይረዋል። ትዕዛዝዎን አይተው እንደገና ይላኩ።",
  changed_sold_out: "{name} አሁን አልቋል። አውጥተነዋል።",
  changed_unavailable: "{name} አሁን የለም። አውጥተነዋል።",
  changed_price_changed: "{name} አሁን {price} ነው።",
  reviewOrder: "ትዕዛዜን ልይ",
  someItem: "አንድ ዕቃ",
  thanksTitle: "እናመሰግናለን!",
  sentBody: "ትዕዛዝዎ ወደ ማብሰያ ቤቱ ተልኳል።",
  addedTitle: "ወደ ትዕዛዝዎ ተጨምሯል",
  addedBody: "አዲሶቹ ዕቃዎች ማብሰያ ቤት ደርሰዋል።",
  yourNumber: "የትዕዛዝ ቁጥርዎ",
  orderNumber: "ትዕዛዝ {n}",
  stepReceived: "ትዕዛዝዎ ደርሶናል",
  stepPreparing: "እየተዘጋጀ ነው",
  stepServed: "ጠረጴዛዎ ላይ ቀርቧል",
  stepNow: "አሁን",
  paid: "ተከፍሏል",
  notPaid: "ገና አልተከፈለም",
  waitingStaff: "አስተናጋጅ በቅርቡ ትዕዛዝዎን ያረጋግጣል።",
  cancelled: "ይህ ትዕዛዝ ተሰርዟል። እባክዎ አስተናጋጅ ይጠይቁ።",
  yourOrders: "ትዕዛዞችዎ",
  ordersCountOne: "1 ትዕዛዝ",
  ordersCount: "{n} ትዕዛዞች",
  seeMyOrders: "እይ",
  billTitle: "ሂሳብዎ",
  billPaid: "የተከፈለ",
  billToPay: "የሚቀር ክፍያ",
  earlierOrders: "ቀደም ያሉ ትዕዛዞች",
  orderMore: "ተጨማሪ እዘዝ",
  callWaiter: "አስተናጋጅ ጥራ",
  askBill: "ሂሳብ አምጡ",
  waiterComing: "አስተናጋጅ ወደ {table} እየመጣ ነው።",
  billComing: "ሂሳቡን ወደ {table} እናመጣለን።",
  howToPay: "እንዴት መክፈል ይፈልጋሉ?",
  liveStatus: "ትዕዛዝ {n}፦ {stage}",
  offline: "ኢንተርኔት የለም። እስኪመለስ ትዕዛዝዎ እዚሁ ይቆያል።",
  tryAgain: "እንደገና ሞክር",
  errNetwork: "ካፌውን ማግኘት አልቻልንም። ኢንተርኔትዎን አረጋግጠው እንደገና ይሞክሩ።",
  errSlowDown: "በአጭር ጊዜ ብዙ ትዕዛዝ ተልኳል። ጥቂት ደቂቃ ይጠብቁ ወይም አስተናጋጅ ይጠይቁ።",
  errSession: "ጊዜው አልፏል። የካፌውን QR ኮድ እንደገና ይቃኙ።",
  errInput: "እባክዎ ትዕዛዝዎን አረጋግጠው እንደገና ይሞክሩ።",
  errClosed: "አሁን በስልክ ትዕዛዝ አንቀበልም። እባክዎ በአስተናጋጅ በኩል ይዘዙ።",
  errGeneric: "የሆነ ችግር ተፈጥሯል። እባክዎ እንደገና ይሞክሩ።",
  menuLoadError: "ምናሌውን መጫን አልቻልንም።",
  imageOf: "የ{name} ፎቶ",
  poweredBy: "በ{company} የተሰራ",
  nytTitle: "ካፌ ወይም ምግብ ቤት አለዎት?",
  nytBody: "እንደዚህ ያለ የQR ምናሌ፣ የሽያጭ መመዝገቢያ እና የዕለት ሪፖርት ከ{company} ያግኙ።",
  nytCta: "{site} ይጎብኙ",
};

const dictionaries: Record<Lang, Record<MessageKey, string>> = { en, am };

/** Dictionary key for a tracker stage. */
export function stageLabelKey(stage: "sent" | "in_kitchen" | "served" | "cancelled"): MessageKey {
  return stage === "in_kitchen" ? "stepPreparing" : stage === "served" ? "stepServed" : stage === "cancelled" ? "cancelled" : "stepReceived";
}

export type Translate = (key: MessageKey, vars?: Record<string, string | number>) => string;

export function translate(lang: Lang, key: MessageKey, vars?: Record<string, string | number>): string {
  const template = dictionaries[lang][key] ?? en[key];
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (m, name: string) => (name in vars ? String(vars[name]) : m));
}

interface I18n {
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: Translate;
}

const I18nContext = createContext<I18n | null>(null);

// The chosen language lives in localStorage; React reads it as an external
// store so the server render ('en') and the client's remembered choice never
// fight during hydration.
const langListeners = new Set<() => void>();
let langCache: Lang | null = null;

function readLang(): Lang {
  if (langCache) return langCache;
  const saved = readJSON<Lang | null>(storageKeys.lang, null);
  langCache = saved === "am" ? "am" : "en";
  return langCache;
}

function subscribeLang(cb: () => void) {
  langListeners.add(cb);
  return () => langListeners.delete(cb);
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const lang = useSyncExternalStore(subscribeLang, readLang, () => "en" as Lang);

  useEffect(() => {
    document.documentElement.lang = lang === "am" ? "am" : "en";
  }, [lang]);

  const setLang = useCallback((next: Lang) => {
    langCache = next;
    writeJSON(storageKeys.lang, next);
    langListeners.forEach((cb) => cb());
  }, []);

  const value = useMemo<I18n>(
    () => ({ lang, setLang, t: (key, vars) => translate(lang, key, vars) }),
    [lang, setLang],
  );
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18n {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n must be used inside <I18nProvider>");
  return ctx;
}

/**
 * Quick-pick note chips when the owner hasn't set any on the item. They go to
 * the kitchen as written, in the guest's language — staff read both.
 */
export const DEFAULT_NOTE_CHIPS: Record<Lang, { drink: string[]; food: string[] }> = {
  en: {
    drink: ["No sugar", "Less sugar", "Extra hot", "Iced"],
    food: ["Not spicy", "Extra spicy", "No onions"],
  },
  am: {
    drink: ["ያለ ስኳር", "ትንሽ ስኳር", "በጣም ትኩስ", "በበረዶ"],
    food: ["ያለ ቃሪያ", "በጣም የሚያቃጥል", "ያለ ሽንኩርት"],
  },
};
