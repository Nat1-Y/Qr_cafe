// GENERATED FILE — do not edit. Edit shared/i18n/react/jsx-runtime.ts and run `node scripts/sync-shared.mjs`.
// Custom JSX runtime (tsconfig "jsxImportSource"): React's own, with English
// text swapped for the chosen language on the way through. See translate-props.
import * as R from "react/jsx-runtime";
import { translateProps } from "./translate-props";

export type { JSX } from "react/jsx-runtime";
export const Fragment = R.Fragment;

type Props = Record<string, unknown>;

export function jsx(type: React.ElementType, props: Props, key?: React.Key) {
  return R.jsx(type, translateProps(type, props) as Props, key);
}

export function jsxs(type: React.ElementType, props: Props, key?: React.Key) {
  return R.jsxs(type, translateProps(type, props) as Props, key);
}
