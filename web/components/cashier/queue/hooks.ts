"use client";
import { useEffect, useState } from "react";
import { deptLabelsFrom } from "@/lib/cashier/queue";
import { fetchCancelPinRequired, fetchDeptList } from "@/lib/cashier/settle";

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
