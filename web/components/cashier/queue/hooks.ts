"use client";
import { useEffect, useState } from "react";
import { deptLabelsFrom } from "@/lib/cashier/queue";
import { fetchCancelPinRequired, fetchConfirmAllOn, fetchDeptList } from "@/lib/cashier/settle";

/** slug → section name, loaded once from the menu. */
export function useDeptLabels(): Record<string, string> {
  const [labels, setLabels] = useState<Record<string, string>>({});
  useEffect(() => {
    let active = true;
    fetchDeptList().then((list) => {
      if (active) setLabels(deptLabelsFrom(list));
    });
    return () => {
      active = false;
    };
  }, []);
  return labels;
}

/**
 * Owner switch "Cashiers can confirm all at once". False until we know; asked
 * again every minute, so the button comes and goes without a reload.
 */
export function useConfirmAllOn(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let active = true;
    const load = () =>
      fetchConfirmAllOn().then((r) => {
        if (active && r !== null) setOn(r);
      });
    void load();
    const timer = setInterval(load, 60_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);
  return on;
}

/** True when this branch asks for the manager PIN before cancelling. */
export function useCancelPinRequired(): boolean {
  const [required, setRequired] = useState(false);
  useEffect(() => {
    let active = true;
    fetchCancelPinRequired().then((r) => {
      if (active) setRequired(r);
    });
    return () => {
      active = false;
    };
  }, []);
  return required;
}
