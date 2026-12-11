"use client";

// How a new alert gets attention: a chime, a short spoken message and a phone
// vibration. Each can be switched off per device (saved in this browser).
//
// Browsers only allow sound after the person has touched the page once, so
// the first tap anywhere "unlocks" sound for the rest of the visit. Before
// that the chime is skipped quietly; vibration and the toast still work.

export interface AlertPrefs {
  sound: boolean;
  voice: boolean;
  vibrate: boolean;
}

const PREFS_KEY = "qr_alert_prefs";
const DEFAULT_PREFS: AlertPrefs = { sound: true, voice: true, vibrate: true };
const listeners = new Set<(p: AlertPrefs) => void>();

export function getAlertPrefs(): AlertPrefs {
  if (typeof window === "undefined") return DEFAULT_PREFS;
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY) || "null") as Partial<AlertPrefs> | null;
    return { ...DEFAULT_PREFS, ...(saved ?? {}) };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function setAlertPrefs(patch: Partial<AlertPrefs>): AlertPrefs {
  const next = { ...getAlertPrefs(), ...patch };
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(next));
  } catch {
    // private window: still works for this visit
  }
  listeners.forEach((l) => l(next));
  return next;
}

export function onAlertPrefs(fn: (p: AlertPrefs) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// ── Sound ──────────────────────────────────────────────────────────────────

let ctx: AudioContext | null = null;
let unlockBound = false;

function audio(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!ctx) {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return null;
    try {
      ctx = new Ctx();
    } catch {
      return null;
    }
  }
  return ctx;
}

/** Call once on screens that ring: the first tap or key press allows sound. */
export function unlockAlertSound(): void {
  if (unlockBound || typeof window === "undefined") return;
  unlockBound = true;
  const unlock = () => {
    const c = audio();
    if (c && c.state === "suspended") void c.resume().catch(() => undefined);
    // iOS also wants speech started from a tap once.
    try {
      if ("speechSynthesis" in window) window.speechSynthesis.getVoices();
    } catch {
      // ignore
    }
  };
  window.addEventListener("pointerdown", unlock, { passive: true });
  window.addEventListener("keydown", unlock);
}

export type Tone = "normal" | "urgent";

/** A short chime made in the browser (no sound file to load). */
export function ring(tone: Tone = "normal"): void {
  const c = audio();
  if (!c) return;
  try {
    if (c.state === "suspended") void c.resume().catch(() => undefined);
    const now = c.currentTime;
    const notes = tone === "urgent" ? [880, 660, 880, 660] : [660, 880, 1046];
    notes.forEach((freq, i) => {
      const at = now + i * 0.16;
      const osc = c.createOscillator();
      const gain = c.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.3, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.3);
      osc.connect(gain).connect(c.destination);
      osc.start(at);
      osc.stop(at + 0.32);
    });
  } catch {
    // Sound blocked: the toast still shows.
  }
}

// ── Voice ──────────────────────────────────────────────────────────────────

/** Read a short message out loud with the device's own voice. */
export function speak(text: string): void {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  const words = text.replace(/\s+/g, " ").trim().slice(0, 200);
  if (!words) return;
  try {
    const synth = window.speechSynthesis;
    const u = new SpeechSynthesisUtterance(words);
    u.lang = "en-US";
    u.rate = 0.95;
    u.volume = 1;
    const voice = synth.getVoices().find((v) => v.lang?.toLowerCase().startsWith("en"));
    if (voice) u.voice = voice;
    // Let the chime finish first.
    window.setTimeout(() => synth.speak(u), 550);
  } catch {
    // no voice on this device
  }
}

// ── Vibrate ────────────────────────────────────────────────────────────────

export function buzz(tone: Tone = "normal"): void {
  if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") return;
  try {
    navigator.vibrate(tone === "urgent" ? [300, 120, 300, 120, 300] : [200, 100, 200]);
  } catch {
    // not allowed here
  }
}

/** Is a vibration motor reachable from this browser? (iPhones say no.) */
export function canVibrate(): boolean {
  return typeof navigator !== "undefined" && typeof navigator.vibrate === "function";
}

export function canSpeak(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

/**
 * Get attention for a new alert: chime, spoken words and vibration, as this
 * device's settings allow. `say` is what is read out loud.
 */
export function announce(say: string, tone: Tone = "normal"): void {
  const p = getAlertPrefs();
  if (p.sound) ring(tone);
  if (p.vibrate) buzz(tone);
  if (p.voice) speak(say);
}
