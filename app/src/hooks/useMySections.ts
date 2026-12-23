import { useCallback, useEffect, useState } from "react";
import { localDbTables } from "@/db/localDb";
import { mySections } from "@/infrastructure/adapters/cashier-sections";
import { readRows } from "@/infrastructure/database/local-db-query";
import { useSyncRefetch } from "@/hooks/useSyncRefetch";
import { sectionKey } from "@/lib/sections";
import { humanize } from "@/lib/format";

/** Names of the sections this cashier works for. Empty = all sections. */
export function useMySections(userId: unknown): string[] {
  const [names, setNames] = useState<string[]>([]);

  const load = useCallback(async () => {
    try {
      const sections = await mySections();
      if (!sections) return setNames([]);
      const saved = new Map<string, string>(
        (await readRows(localDbTables.mainCategories)).map((c: any) => [sectionKey(c.slug || c.name), String(c.name || c.slug)] as [string, string]),
      );
      // "other" = items with no section: nothing to show for it.
      setNames(sections.filter((s) => s !== "other").map((s) => saved.get(s) ?? humanize(s)));
    } catch {
      /* keep what is shown */
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, userId]);
  useSyncRefetch(() => void load());

  return names;
}
