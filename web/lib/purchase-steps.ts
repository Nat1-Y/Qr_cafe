// "F&B manager checks purchases" (platform admin → Businesses → Purchase
// steps). The F&B manager's side menu shows "Purchases to check" only when it
// is on. The menu is drawn at once, so the last answer is kept on this device
// and asked again from the server when the menu opens.

const KEY = "pa_fb_check";
const listeners = new Set<() => void>();

/** The last answer this device got (false until the server says). */
export function fbCheckOn(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export function setFbCheckOn(on: boolean) {
  if (on === fbCheckOn()) return;
  try {
    localStorage.setItem(KEY, on ? "1" : "0");
  } catch {
    // Private mode: the link just shows after the next answer.
  }
  listeners.forEach((l) => l());
}

export function onFbCheckChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
