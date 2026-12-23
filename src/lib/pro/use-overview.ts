import { useEffect, useSyncExternalStore } from "react";
import { readCloudOverview, type OverviewPayload } from "@/lib/cloud-paper-api";
import { useCloud } from "@/lib/pro/cloud-context";

/**
 * Bilan partagé (accueil, positions ouvertes, voyant du bot, comparaison avec les tests) :
 * une seule requête par minute pour toute l'appli, quel que soit le nombre de blocs affichés.
 */
type Store = { data: OverviewPayload | null; error: string };
let store: Store = { data: null, error: "" };
const listeners = new Set<() => void>();
let timer: number | undefined, users = 0;
let detach: (() => void) | undefined;
const emit = (next: Store) => { store = next; listeners.forEach(l => l()); };

export function useOverview(): Store {
  const { session } = useCloud();
  useEffect(() => {
    if (!session) return;
    users++;
    const load = () => readCloudOverview(session).then(data => emit({ data, error: "" })).catch(e => emit({ ...store, error: e instanceof Error ? e.message : "Bilan indisponible." }));
    // Appli en arrière-plan (iPhone verrouillé, onglet caché) : aucune requête ; au retour, mise à jour immédiate.
    const onVisible = () => { if (!document.hidden) void load(); };
    if (timer === undefined) {
      void load();
      timer = window.setInterval(() => { if (!document.hidden) void load(); }, 60_000);
      document.addEventListener("visibilitychange", onVisible);
      detach = () => document.removeEventListener("visibilitychange", onVisible);
    }
    return () => { users--; if (users === 0 && timer !== undefined) { window.clearInterval(timer); timer = undefined; detach?.(); detach = undefined; } };
  }, [session]);
  return useSyncExternalStore(l => { listeners.add(l); return () => listeners.delete(l); }, () => store);
}
