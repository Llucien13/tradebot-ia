import { GOLD_SLOT_CAPITAL, GOLD_SLOT_LABEL } from "@/lib/paper/gold-m15-model";
import { COMBO_LABEL, COMBO_SLOTS, isComboSlot, type ViewSlot } from "@/lib/pro/combo";
import type { Tier } from "@/lib/pro/overview";

/**
 * Navigation simplifiée (demande du 08/12/2026 : appli « trop chargée »).
 * Une entrée par stratégie, une seule taille choisie (20k / 40k / 80k) pour toute l'appli,
 * et les 3 ranges asiatiques regroupés sous une seule entrée (choix de la paire ensuite).
 * Tous les comptes continuent de tourner : seule la façon de les afficher change.
 */
export type NavKey = "gold-m15" | "gold-h1" | "eurusd-h4" | "range" | "gold-m15-075" | "mix" | "usdcad-h4" | "usdchf-ema-h4" | "usdchf-bb-h4";
export interface NavDef { key: NavKey; label: string; slots: Record<Tier, ViewSlot[]>; pairs?: string[]; variant?: boolean }

const t = (a: ViewSlot, b: ViewSlot, c: ViewSlot): Record<Tier, ViewSlot[]> => ({ 20000: [a], 40000: [b], 80000: [c] });

export const NAV: NavDef[] = [
  { key: "gold-m15", label: "Or M15", slots: t("main", "40k", "80k") },
  { key: "gold-h1", label: "Or H1", slots: t("xau-h1", "xau-h1-40k", "xau-h1-80k") },
  { key: "eurusd-h4", label: "EUR/USD H4", slots: t("eurusd-h4", "eurusd-h4-40k", "eurusd-h4-80k") },
  { key: "range", label: "Range asiatique", pairs: ["USD/JPY", "GBP/USD", "EUR/USD"], slots: {
    20000: ["asia-usdjpy", "asia-gbpusd", "asia-eurusd"],
    40000: ["asia-usdjpy-40k", "asia-gbpusd-40k", "asia-eurusd-40k"],
    80000: ["asia-usdjpy-80k", "asia-gbpusd-80k", "asia-eurusd-80k"],
  } },
  { key: "mix", label: "Tout-en-un", slots: t("combo-mix20", "combo-mix40", "combo-mix"), variant: true },
  { key: "usdcad-h4", label: "USD/CAD H4 · essai", slots: t("usdcad-h4", "usdcad-h4", "usdcad-h4"), variant: true },
  { key: "usdchf-ema-h4", label: "USD/CHF croisement H4 · essai", slots: t("usdchf-ema-h4", "usdchf-ema-h4", "usdchf-ema-h4"), variant: true },
  { key: "usdchf-bb-h4", label: "USD/CHF Bollinger H4 · essai", slots: t("usdchf-bb-h4", "usdchf-bb-h4", "usdchf-bb-h4"), variant: true },
];

/** Clé du bilan (overview) → entrée de navigation et index de paire. */
export const OVERVIEW_NAV: Record<string, [NavKey, number]> = {
  "gold-m15": ["gold-m15", 0], "gold-h1": ["gold-h1", 0], "eurusd-h4": ["eurusd-h4", 0],
  "range-usdjpy": ["range", 0], "range-gbpusd": ["range", 1], "range-eurusd": ["range", 2],
  "gold-m15-075": ["gold-m15-075", 0], mix: ["mix", 0], "usdcad-h4": ["usdcad-h4", 0], "usdchf-ema-h4": ["usdchf-ema-h4", 0], "usdchf-bb-h4": ["usdchf-bb-h4", 0],
};

export function navOf(slot: ViewSlot): { def: NavDef; tier: Tier; index: number } | null {
  for (const def of NAV) for (const tier of [80000, 40000, 20000] as Tier[]) {
    const index = def.slots[tier].indexOf(slot);
    if (index >= 0) return { def, tier, index };
  }
  return null;
}

export function tierOfSlot(slot: ViewSlot): Tier {
  const nav = navOf(slot);
  if (nav) return nav.tier;
  const capital = GOLD_SLOT_CAPITAL[isComboSlot(slot) ? COMBO_SLOTS[slot][0] : slot] ?? 20000;
  return capital >= 80000 ? 80000 : capital >= 40000 ? 40000 : 20000;
}

export function slotFor(key: NavKey, tier: Tier, index = 0): ViewSlot {
  const list = NAV.find(d => d.key === key)!.slots[tier];
  return list[Math.min(Math.max(index, 0), list.length - 1)];
}

/** Nom lisible du compte affiché, ex. « Range USD/JPY · 40k ». */
export function slotTitle(slot: ViewSlot): string {
  const nav = navOf(slot);
  if (!nav) return isComboSlot(slot) ? COMBO_LABEL[slot] : GOLD_SLOT_LABEL[slot];
  const name = nav.def.pairs ? `Range ${nav.def.pairs[nav.index]}` : nav.def.label;
  return `${name} · ${nav.tier / 1000}k`;
}
