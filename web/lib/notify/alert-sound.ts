"use client";

// How a new alert gets attention: a loud bell chime and a strong phone
// vibration for about 7 seconds (a tap anywhere stops it). No spoken words.
// Each can be switched off per device (saved in this browser).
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

/** How long one alert rings and vibrates. */
const ALERT_SECONDS = 7;

/** The alert that is ringing now, so a tap (or a newer alert) can stop it. */
let current: { master: GainNode | null; startedAt: number } | null = null;

/** Stop the ringing and the vibration at once. */
export function stopAlert(): void {
  const now = current;
  current = null;
  const master = now?.master;
  if (master) {
    try {
      const t = master.context.currentTime;
      master.gain.cancelScheduledValues(t);
      master.gain.setValueAtTime(master.gain.value, t);
      master.gain.linearRampToValueAtTime(0, t + 0.08);
      window.setTimeout(() => master.disconnect(), 150);
    } catch {
      // already gone
    }
  }
  try {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") navigator.vibrate(0);
  } catch {
    // not allowed here
  }
}

/** Call once on screens that ring: the first tap or key press allows sound. A tap also stops a ringing alert. */
export function unlockAlertSound(): void {
  if (unlockBound || typeof window === "undefined") return;
  unlockBound = true;
  const unlock = () => {
    const c = audio();
    if (c && c.state === "suspended") void c.resume().catch(() => undefined);
  };
  const tap = () => {
    unlock();
    // Ignore the tap that started it (the Try it button), then any tap stops it.
    if (current && Date.now() - current.startedAt > 400) stopAlert();
  };
  window.addEventListener("pointerdown", tap, { passive: true });
  window.addEventListener("keydown", unlock);
}

export type Tone = "normal" | "urgent";

/**
 * One bell note: a clean main tone, a little "edge" so it cuts through a busy
 * room, two quiet overtones, a fast start and a gentle fade.
 */
function bell(c: AudioContext, out: AudioNode, freq: number, at: number) {
  const parts: Array<[OscillatorType, number, number, number]> = [
    // [wave, times the main tone, loudness, fade in seconds]
    ["sine", 1, 1, 0.9],
    ["triangle", 1, 0.45, 0.5],
    ["sine", 2, 0.3, 0.5],
    ["sine", 3.01, 0.12, 0.3],
  ];
  for (const [wave, mult, level, fade] of parts) {
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = wave;
    osc.frequency.value = freq * mult;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(level, at + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + fade);
    osc.connect(gain).connect(out);
    osc.start(at);
    osc.stop(at + fade + 0.05);
  }
}

/**
 * The alert chime, made in the browser (no sound file to load): two rising
 * bell notes, again and again for about 7 seconds, loud. "urgent" is
 * quicker and higher.
 */
export function ring(tone: Tone = "normal"): void {
  const c = audio();
  if (!c) return;
  try {
    if (c.state === "suspended") void c.resume().catch(() => undefined);
    if (current) stopAlert();
    // Squeezes the loud parts so the whole chime can be turned up high
    // without crackling on small phone speakers.
    const squeeze = c.createDynamicsCompressor();
    squeeze.threshold.value = -20;
    squeeze.knee.value = 6;
    squeeze.ratio.value = 10;
    squeeze.attack.value = 0.002;
    squeeze.release.value = 0.2;
    const master = c.createGain();
    master.gain.value = 1;
    squeeze.connect(master).connect(c.destination);
    current = { master, startedAt: Date.now() };

    const start = c.currentTime + 0.02;
    const urgent = tone === "urgent";
    const notes = urgent ? [987.8, 1318.5] : [659.3, 987.8]; // B5→E6 / E5→B5
    const gap = urgent ? 0.12 : 0.18;
    const every = urgent ? 0.45 : 0.7;
    for (let at = 0; at + gap < ALERT_SECONDS - 0.4; at += every) {
      notes.forEach((f, i) => bell(c, squeeze, f, start + at + i * gap));
    }
    // Free the sound when it is over.
    const mine = current;
    window.setTimeout(() => {
      if (current === mine) current = null;
      try {
        master.disconnect();
      } catch {
        // already gone
      }
    }, (ALERT_SECONDS + 1) * 1000);
  } catch {
    // Sound blocked: the toast still shows.
  }
}

// ── Vibrate ────────────────────────────────────────────────────────────────

/** Long strong buzzes with short breaks, for about 7 seconds. */
export function buzz(tone: Tone = "normal"): void {
  if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") return;
  const [on, off] = tone === "urgent" ? [500, 120] : [900, 200];
  const pattern: number[] = [];
  for (let t = 0; t + on <= ALERT_SECONDS * 1000; t += on + off) pattern.push(on, off);
  pattern.pop();
  try {
    navigator.vibrate(pattern);
    // A phone with sound off can still be stopped with a tap.
    if (!current) current = { master: null, startedAt: Date.now() };
  } catch {
    // not allowed here
  }
}

/** Is a vibration motor reachable from this browser? (iPhones say no.) */
export function canVibrate(): boolean {
  return typeof navigator !== "undefined" && typeof navigator.vibrate === "function";
}

/**
 * Get attention for a new alert: about 7 seconds of loud chime and strong
 * vibration, as this device's settings allow. A tap anywhere stops it.
 * Nothing is read out loud.
 */
export function announce(tone: Tone = "normal"): void {
  const p = getAlertPrefs();
  if (p.sound) ring(tone);
  if (p.vibrate) buzz(tone);
}
