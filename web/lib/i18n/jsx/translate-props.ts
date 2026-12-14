// GENERATED FILE — do not edit. Edit shared/i18n/react/translate-props.ts and run `node scripts/sync-shared.mjs`.
// Every element the app draws passes through here (tsconfig jsxImportSource).
// Plain English text and a few text props (placeholder, title, label…) are
// swapped for Amharic, so labels kept in lists and data are covered too.
import * as React from "react";
import { i18n } from "../index";

// Server components (the "react-server" build has no useState) cannot see the
// language cookie here, so they are left alone: translate them with t().
const serverLayer = typeof (React as { useState?: unknown }).useState !== "function";

const TEXT_PROPS = [
  "placeholder",
  "title",
  "aria-label",
  "alt",
  "label",
  "description",
  "hint",
  "subtitle",
  "emptyMessage",
  "emptyText",
  "emptyTitle",
  "emptyDescription",
  "searchPlaceholder",
  "confirm",
  "confirmLabel",
  "confirmText",
  "cancelLabel",
  "cancelText",
  "ariaLabel",
  "helper",
  "helperText",
  "heading",
  "blurb",
  "caption",
  "tooltip",
  "note",
  "sub",
  "unit",
  "action",
  "actionLabel",
  "body",
  "message",
  "text",
];

const SKIP_TAGS = new Set(["code", "pre", "kbd", "script", "style", "textarea", "input"]);

const tr = (s: string) => i18n.tr(s);

function translateChildren(c: unknown): unknown {
  if (typeof c === "string") return tr(c);
  if (Array.isArray(c)) {
    let out: unknown[] | null = null;
    for (let i = 0; i < c.length; i++) {
      const v = c[i];
      if (typeof v !== "string") continue;
      const n = tr(v);
      if (n !== v) (out ??= c.slice())[i] = n;
    }
    return out ?? c;
  }
  return c;
}

export function translateProps(type: unknown, props: Record<string, unknown> | null | undefined) {
  if (!props || serverLayer || i18n.getLang() === "en") return props;
  if (typeof type === "string" && SKIP_TAGS.has(type)) return props;
  if (props["data-no-translate"] !== undefined || props.translate === "no") return props;
  let out: Record<string, unknown> | null = null;
  if (props.children !== undefined) {
    const c = translateChildren(props.children);
    if (c !== props.children) (out ??= { ...props }).children = c;
  }
  for (const p of TEXT_PROPS) {
    const v = props[p];
    if (typeof v === "string" && v) {
      const n = tr(v);
      if (n !== v) (out ??= { ...props })[p] = n;
    }
  }
  return out ?? props;
}
