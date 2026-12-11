"use client";

// How a new alert gets attention: a soft bell chime and a strong phone
// vibration. No spoken words. Each can be switched off per device (saved in
// this browser).
//
// Browsers only allow sound after the person has touched the page once, so
// the first tap anywhere "unlocks" sound for the rest of the visit. Before
// that the chime is skipped quietly; vibration and the toast still work.

export interface AlertPrefs {
  sound: boolean;
  vibrate: boolean;
}

const PREFS_KEY = "qr_alert_prefs";
const DEFAULT_PREFS: AlertPrefs = { sound: true, vibrate: true };
const listeners = new Set<(p: AlertPrefs) => void>();

export function getAlertPrefs(): AlertPrefs {
  if (typeof window === "undefined") return DEFAULT_PREFS;
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY) || "null") as Partial<AlertPrefs> | null;
    return {
      sound: saved?.sound ?? DEFAULT_PREFS.sound,
      vibrate: saved?.vibrate ?? DEFAULT_PREFS.vibrate,
    };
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
  };
  window.addEventListener("pointerdown", unlock, { passive: true });
  window.addEventListener("keydown", unlock);
}

export type Tone = "normal" | "urgent";

/**
 * One soft bell note: a clean main tone with two quiet overtones, a fast
 * start and a long gentle fade, like a desk bell.
 */
function bell(c: AudioContext, out: AudioNode, freq: number, at: number, loud: number) {
  const parts: Array<[number, number, number]> = [
    // [times the main tone, loudness, fade in seconds]
    [1, 1, 1.1],
    [2, 0.28, 0.6],
    [3.01, 0.1, 0.35],
  ];
  for (const [mult, level, fade] of parts) {
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = "sine";
    osc.frequency.value = freq * mult;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(loud * level, at + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + fade);
    osc.connect(gain).connect(out);
    osc.start(at);
    osc.stop(at + fade + 0.05);
  }
}

/**
 * The alert chime, made in the browser (no sound file to load): two calm
 * rising bell notes, played twice so nobody misses it. "urgent" is quicker,
 * higher and plays three times.
 */
export function ring(tone: Tone = "normal"): void {
  const c = audio();
  if (!c) return;
  try {
    if (c.state === "suspended") void c.resume().catch(() => undefined);
    // Keeps the chime loud without crackling on small phone speakers.
    const squeeze = c.createDynamicsCompressor();
    squeeze.threshold.value = -10;
    squeeze.ratio.value = 4;
    const master = c.createGain();
    master.gain.value = 0.9;
    squeeze.connect(master).connect(c.destination);

    const start = c.currentTime + 0.02;
    const urgent = tone === "urgent";
    const notes = urgent ? [987.8, 1318.5] : [659.3, 987.8]; // B5→E6 / E5→B5
    const gap = urgent ? 0.14 : 0.2;
    const again = urgent ? 0.55 : 0.85;
    const times = urgent ? 3 : 2;
    for (let r = 0; r < times; r++) {
      notes.forEach((f, i) => bell(c, squeeze, f, start + r * again + i * gap, 0.7));
    }
  } catch {
    // Sound blocked: the toast still shows.
  }
}

// ── Vibrate ────────────────────────────────────────────────────────────────

export function buzz(tone: Tone = "normal"): void {
  if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") return;
  try {
    // Long, strong buzzes that match the chime.
    navigator.vibrate(tone === "urgent" ? [500, 150, 500, 150, 500, 150, 500] : [450, 180, 450]);
  } catch {
    // not allowed here
  }
}

/** Is a vibration motor reachable from this browser? (iPhones say no.) */
export function canVibrate(): boolean {
  return typeof navigator !== "undefined" && typeof navigator.vibrate === "function";
}

/**
 * Get attention for a new alert: chime and vibration, as this device's
 * settings allow. Nothing is read out loud.
 */
export function announce(tone: Tone = "normal"): void {
  const p = getAlertPrefs();
  if (p.sound) ring(tone);
  if (p.vibrate) buzz(tone);
}
