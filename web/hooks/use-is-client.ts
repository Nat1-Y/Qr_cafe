import { useSyncExternalStore } from "react";

const noSubscribe = () => () => {};

/**
 * False on the server and during the first paint, true after. Use it to read
 * browser-only things (the sign-in cookie) without a page mismatch.
 */
export function useIsClient() {
  return useSyncExternalStore(
    noSubscribe,
    () => true,
    () => false,
  );
}
