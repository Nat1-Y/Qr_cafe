// All Amharic word lists for the web app. Split by area only to keep files
// short; a key may live in any of them (the later list wins on a clash).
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
import { screens } from "./screens";
import { roles } from "./roles";

export const amharic: Dict[] = [common, authBrand, cashierWaiter, settings, buying, buyingForms, storeMenu, staff, money, more, sentences, server, alerts, cashIn, screens, roles];
