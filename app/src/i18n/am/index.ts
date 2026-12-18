// All Amharic word lists for the till app. The shared lists are copies of
// shared/i18n/am (do not edit them here); till.ts holds words only the till uses.
import type { Dict } from "@/lib/shared/i18n-engine";
import { common } from "./common";
import { authBrand } from "./auth-brand";
import { cashierWaiter } from "./cashier-waiter";
import { settings } from "./settings";
import { buying } from "./buying";
import { buyingForms } from "./buying-forms";
import { storeMenu } from "./store-menu";
import { staff } from "./staff";
import { money } from "./money";
import { more } from "./more";
import { sentences } from "./sentences";
import { server } from "./server";
import { alerts } from "./alerts";
import { cashIn } from "./cash-in";
import { till } from "./till";

export const amharic: Dict[] = [common, authBrand, cashierWaiter, settings, buying, buyingForms, storeMenu, staff, money, more, sentences, server, alerts, cashIn, till];
