"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "@/lib/i18n/toast";
import {
  keepPhoneAlerts,
  phoneState,
  testPhoneAlert,
  turnOffPhoneAlerts,
  turnOnPhoneAlerts,
  type PhoneApp,
  type PhoneState,
} from "./phone-alerts";

export type { PhoneApp };

export interface PhoneAlerts {
  state: PhoneState;
  busy: boolean;
  turnOn: () => Promise<void>;
  turnOff: () => Promise<void>;
  test: () => Promise<void>;
}

/** Alerts on this phone while the web app is closed: the state and the switch. */
export function usePhoneAlerts(bearer: string | null, app: PhoneApp): PhoneAlerts {
  const [state, setState] = useState<PhoneState>("not-possible");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const kick = window.setTimeout(() => setState(phoneState()), 0);
    // Offline or the server is busy: the next visit tries again.
    if (bearer) void keepPhoneAlerts(bearer, app).catch(() => undefined);
    return () => window.clearTimeout(kick);
  }, [bearer, app]);

  const during = useCallback(async (fn: () => Promise<void>, problem: string) => {
    setBusy(true);
    try {
      await fn();
    } catch {
      toast.error(problem);
    } finally {
      setBusy(false);
    }
  }, []);

  const turnOn = useCallback(
    () =>
      during(async () => {
        if (!bearer) return;
        const next = await turnOnPhoneAlerts(bearer, app);
        setState(next);
        if (next === "on") toast.success("Phone alerts are on.");
      }, "We couldn't turn on phone alerts. Please try again."),
    [bearer, app, during],
  );

  const turnOff = useCallback(
    () =>
      during(async () => {
        if (!bearer) return;
        setState("off");
        await turnOffPhoneAlerts(bearer);
      }, "Something went wrong. Please try again."),
    [bearer, during],
  );

  const test = useCallback(
    () =>
      during(async () => {
        if (!bearer) return;
        await testPhoneAlert(bearer);
        toast.success("Test sent. It comes in a few seconds.");
      }, "We couldn't send the test. Please try again."),
    [bearer, during],
  );

  return { state, busy, turnOn, turnOff, test };
}
