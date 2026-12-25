import type { GoldM15State } from "../paper/gold-m15-model";

/**
 * Détecteur d'anomalies (25/12/2026) : contrôles de cohérence des comptes PAPER, en lecture seule.
 * Il ne corrige rien et ne change aucune règle du bot : il signale seulement ce qui ne devrait jamais arriver.
 * Chaque anomalie a une étiquette stable, pour n'envoyer qu'une notification par anomalie.
 */
export interface Anomaly { tag: string; text: string }

const DAY = 86_400_000;

export function detectAnomalies(slot: string, label: string, state: GoldM15State, now: number): Anomaly[] {
  const out: Anomaly[] = [];
  const planned = state.account.initialCapital * state.rules.reference.riskPercent / 100;
  if (!Number.isFinite(state.balance)) out.push({ tag: `anomaly-${slot}-balance`, text: `${label} : solde illisible.` });
  for (const p of state.positions) {
    const okSide = p.side > 0 ? p.sl < p.entry && p.entry < p.tp : p.sl > p.entry && p.entry > p.tp;
    if (!okSide) out.push({ tag: `anomaly-${slot}-${p.id}-levels`, text: `${label} : stop ou objectif du mauvais côté du prix d'entrée.` });
    if (planned > 0 && p.riskEUR > planned * 1.5) out.push({ tag: `anomaly-${slot}-${p.id}-risk`, text: `${label} : risque de ${Math.round(p.riskEUR)} € pour ${Math.round(planned)} € prévus.` });
    if (now - p.entryTime > 5 * DAY) out.push({ tag: `anomaly-${slot}-${p.id}-age`, text: `${label} : position ouverte depuis plus de 5 jours.` });
  }
  for (const t of state.trades) {
    if (now - t.exitTime > DAY) continue; // seulement les trades récents, pas tout l'historique
    if (Number.isFinite(t.r) && t.r < -2) out.push({ tag: `anomaly-${slot}-${t.id}-loss`, text: `${label} : perte de ${t.r.toFixed(1).replace(".", ",")} R sur un trade (stop dépassé de beaucoup).` });
  }
  return out;
}
