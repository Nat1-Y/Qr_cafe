import { useCallback, useEffect, useState } from "react";
import api from "@/application";
import { useSyncRefetch } from "@/hooks/useSyncRefetch";

/** Owner switch "Cashiers can confirm all at once". Read again after each sync. */
export function useConfirmAllOn(): boolean {
  const [on, setOn] = useState(false);

  const load = useCallback(
    () => api.settings.getLocalConfirmAllSettings().then((s) => setOn(s.cashier_confirm_all)),
    [],
  );

  useEffect(() => {
    void load();
  }, [load]);
  useSyncRefetch(() => void load());

  return on;
}
