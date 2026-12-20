"use client";

// Sets the language before anything below it draws. On the server this runs
// once per page request (the cookie is read in app/layout.tsx), so the HTML
// and the phone agree.
import type { ReactNode } from "react";
import { i18n, type Lang } from "./index";

export function LangProvider({ lang, children }: { lang: Lang; children: ReactNode }) {
  i18n.setLang(lang);
  return children;
}
