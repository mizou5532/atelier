import { useCallback, useEffect, useState } from "react";
import type { ResetsVue } from "../shared/types";
import { api } from "./api";

/** Les resets annoncés (bandeau, historique, sources). Une API muette ne casse rien : on n'affiche simplement pas le bandeau. */
export function useResets(): { resets: ResetsVue | null; reclamer: (id: string, compteId: number, reclame: boolean) => void } {
  const [resets, setResets] = useState<ResetsVue | null>(null);
  const charger = useCallback(async () => {
    try {
      const v = await api.resets();
      setResets(v && Array.isArray(v.bandeau) ? v : null);
    } catch {
      setResets(null);
    }
  }, []);
  useEffect(() => { charger(); }, [charger]);
  const reclamer = useCallback((id: string, compteId: number, reclame: boolean) => {
    api.reclamer(id, compteId, reclame).then(charger, () => undefined);
  }, [charger]);
  return { resets, reclamer };
}
