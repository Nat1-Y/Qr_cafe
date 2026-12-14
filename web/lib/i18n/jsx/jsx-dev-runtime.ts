// GENERATED FILE — do not edit. Edit shared/i18n/react/jsx-dev-runtime.ts and run `node scripts/sync-shared.mjs`.
// Development twin of ./jsx-runtime.
import * as R from "react/jsx-dev-runtime";
import { translateProps } from "./translate-props";

export type { JSX } from "react/jsx-dev-runtime";
export const Fragment = R.Fragment;

type Props = Record<string, unknown>;

export function jsxDEV(
  type: React.ElementType,
  props: Props,
  key: React.Key | undefined,
  isStatic: boolean,
  source?: unknown,
  self?: unknown,
) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (R.jsxDEV as any)(type, translateProps(type, props), key, isStatic, source, self);
}
