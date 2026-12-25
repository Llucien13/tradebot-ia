import { z } from "zod";
import { GOLD_M15_SIGNAL_RULES } from "./gold-m15-signals";

// GOLD M15 Cloud PAPER account. PAPER ONLY, LIVE OFF: nothing here can reach a broker.
//
// Two layers, shown separately in the interface:
// - "reference": frozen.py signals and the trade mechanics/costs of src/ftmo/reference/FTMO_20K_EUR_RUN.py
//   (entry at the next M15 open, SL 2.5 x ATR14, TP 2.5R, 32-bar expiry, spread 0.30, slippage 0.05/side,
//   commission 3 USD/lot/side, EUR/USD conversion, 0.5 % risk, leverage 20).
// - "cloudOverlay": account rules requested for the Cloud PAPER account, absent from frozen.py
//   (2 positions, 1 % open risk, 300 € daily block, London/New York sessions, weekend).
//   Results are therefore not 1:1 comparable to the reference backtest (one position at a time).
export const GOLD_M15_RULES = {
  id: "GOLD_M15_FROZEN_V1",
  name: "GOLD M15 · référence figée",
  symbol: "XAU/USD",
  source: "src/ftmo/frozen.py",
  reference: {
    ...GOLD_M15_SIGNAL_RULES,
    takeProfitR: 2.5,
    expiryBars: 32,
    riskPercent: 0.5,
    spreadUSD: 0.3,
    slippageUSDPerSide: 0.05,
    commissionUSDPerLotPerSide: 3,
    contractSize: 100,
    minLot: 0.01,
    lotStep: 0.01,
    leverage: 20,
  },
  cloudOverlay: {
    maxPositions: 2,
    maxOpenRiskPercent: 1,
    dailyLossBlockEUR: 300,
    dailyLossMode: "BLOCK_NEW_ENTRIES",
    dayTimeZone: "Europe/Paris",
    sessionsUTC: [{ name: "Londres", from: 7, to: 16 }, { name: "New York", from: 13, to: 22 }],
    fridayLastEntryHourUTC: 19,
    weekendCloseUTC: { weekday: 5, hour: 20, minute: 45 },
    /** NFP, CPI, FOMC : aucune nouvelle entrée 30 min avant / après (gold-m15-news.ts). */
    newsFilter: "NFP_CPI_FOMC_30MIN",
  },
} as const;

export type GoldM15Rules = typeof GOLD_M15_RULES;

/** Twelve Data credits: XAU/USD 15min + EUR/USD 15min per cycle (higher timeframes rebuilt from M15). */
export const GOLD_M15_CREDITS = {
  perCycle: 2,
  cyclesPerDay: 96,
  vercelDailyCycles: 1,
  dailyLimit: 800,
  get perDay() { return this.perCycle * (this.cyclesPerDay + this.vercelDailyCycles); },
};

export const GOLD_M15_CAPITAL_OPTIONS = [20000, 40000, 45000, 80000] as const;
export const goldCapitalSchema = z.union([z.literal(20000), z.literal(40000), z.literal(45000), z.literal(80000)]);
export type GoldCapital = z.infer<typeof goldCapitalSchema>;

/**
 * Comptes PAPER parallèles : mêmes signaux, capital et risque différents. « main » = compte historique 20k à 0,5 %.
 * Les comptes « -075 » risquent 0,75 % par trade (test comparatif du 06/12/2026).
 */
export const GOLD_SLOTS = ["main", "40k", "80k", "20k-075", "40k-075", "80k-075", "eurusd-h4", "eurusd-h4-40k", "eurusd-h4-80k", "xau-h1", "xau-h1-40k", "xau-h1-80k", "asia-usdjpy", "asia-gbpusd", "asia-eurusd", "asia-usdjpy-40k", "asia-usdjpy-80k", "asia-gbpusd-40k", "asia-gbpusd-80k", "asia-eurusd-40k", "asia-eurusd-80k", "mix-gold", "mix-h1", "mix-eurh4", "mix-usdjpy", "mix-gbpusd", "mix-eurusd", "mix20-gold", "mix20-h1", "mix20-eurh4", "mix20-usdjpy", "mix20-gbpusd", "mix20-eurusd", "mix40-gold", "mix40-h1", "mix40-eurh4", "mix40-usdjpy", "mix40-gbpusd", "mix40-eurusd", "usdcad-h4", "usdchf-ema-h4", "usdchf-bb-h4"] as const;
export type GoldSlot = typeof GOLD_SLOTS[number];
export const goldSlotSchema = z.enum(GOLD_SLOTS);
export const GOLD_SLOT_CAPITAL: Record<GoldSlot, GoldCapital> = { main: 20000, "40k": 40000, "80k": 80000, "20k-075": 20000, "40k-075": 40000, "80k-075": 80000, "eurusd-h4": 20000, "eurusd-h4-40k": 40000, "eurusd-h4-80k": 80000, "xau-h1": 20000, "xau-h1-40k": 40000, "xau-h1-80k": 80000, "asia-usdjpy": 20000, "asia-gbpusd": 20000, "asia-eurusd": 20000, "asia-usdjpy-40k": 40000, "asia-usdjpy-80k": 80000, "asia-gbpusd-40k": 40000, "asia-gbpusd-80k": 80000, "asia-eurusd-40k": 40000, "asia-eurusd-80k": 80000, "mix-gold": 80000, "mix-h1": 80000, "mix-eurh4": 80000, "mix-usdjpy": 80000, "mix-gbpusd": 80000, "mix-eurusd": 80000, "mix20-gold": 20000, "mix20-h1": 20000, "mix20-eurh4": 20000, "mix20-usdjpy": 20000, "mix20-gbpusd": 20000, "mix20-eurusd": 20000, "mix40-gold": 40000, "mix40-h1": 40000, "mix40-eurh4": 40000, "mix40-usdjpy": 40000, "mix40-gbpusd": 40000, "mix40-eurusd": 40000, "usdcad-h4": 80000, "usdchf-ema-h4": 80000, "usdchf-bb-h4": 80000 };
export const GOLD_SLOT_RISK: Record<GoldSlot, number> = { main: 0.5, "40k": 0.5, "80k": 0.5, "20k-075": 0.75, "40k-075": 0.75, "80k-075": 0.75, "eurusd-h4": 0.5, "eurusd-h4-40k": 0.5, "eurusd-h4-80k": 0.5, "xau-h1": 0.5, "xau-h1-40k": 0.5, "xau-h1-80k": 0.5, "asia-usdjpy": 0.5, "asia-gbpusd": 0.5, "asia-eurusd": 0.5, "asia-usdjpy-40k": 0.5, "asia-usdjpy-80k": 0.5, "asia-gbpusd-40k": 0.5, "asia-gbpusd-80k": 0.5, "asia-eurusd-40k": 0.5, "asia-eurusd-80k": 0.5, "mix-gold": 0.25, "mix-h1": 0.25, "mix-eurh4": 0.25, "mix-usdjpy": 0.25, "mix-gbpusd": 0.25, "mix-eurusd": 0.25, "mix20-gold": 0.25, "mix20-h1": 0.25, "mix20-eurh4": 0.25, "mix20-usdjpy": 0.25, "mix20-gbpusd": 0.25, "mix20-eurusd": 0.25, "mix40-gold": 0.25, "mix40-h1": 0.25, "mix40-eurh4": 0.25, "mix40-usdjpy": 0.25, "mix40-gbpusd": 0.25, "mix40-eurusd": 0.25, "usdcad-h4": 0.25, "usdchf-ema-h4": 0.25, "usdchf-bb-h4": 0.25 };
export const GOLD_SLOT_LABEL: Record<GoldSlot, string> = { main: "20k", "40k": "40k", "80k": "80k", "20k-075": "20k · 0,75 %", "40k-075": "40k · 0,75 %", "80k-075": "80k · 0,75 %", "eurusd-h4": "EUR/USD H4 · 20k", "eurusd-h4-40k": "EUR/USD H4 · 40k", "eurusd-h4-80k": "EUR/USD H4 · 80k", "xau-h1": "Or H1 · 20k", "xau-h1-40k": "Or H1 · 40k", "xau-h1-80k": "Or H1 · 80k", "asia-usdjpy": "USD/JPY · 20k", "asia-gbpusd": "GBP/USD · 20k", "asia-eurusd": "EUR/USD · 20k", "asia-usdjpy-40k": "USD/JPY · 40k", "asia-usdjpy-80k": "USD/JPY · 80k", "asia-gbpusd-40k": "GBP/USD · 40k", "asia-gbpusd-80k": "GBP/USD · 80k", "asia-eurusd-40k": "EUR/USD · 40k", "asia-eurusd-80k": "EUR/USD · 80k", "mix-gold": "Tout-en-un · or M15", "mix-h1": "Tout-en-un · or H1", "mix-eurh4": "Tout-en-un · EUR/USD H4", "mix-usdjpy": "Tout-en-un · range USD/JPY", "mix-gbpusd": "Tout-en-un · range GBP/USD", "mix-eurusd": "Tout-en-un · range EUR/USD", "mix20-gold": "Tout-en-un 20k · or M15", "mix20-h1": "Tout-en-un 20k · or H1", "mix20-eurh4": "Tout-en-un 20k · EUR/USD H4", "mix20-usdjpy": "Tout-en-un 20k · range USD/JPY", "mix20-gbpusd": "Tout-en-un 20k · range GBP/USD", "mix20-eurusd": "Tout-en-un 20k · range EUR/USD", "mix40-gold": "Tout-en-un 40k · or M15", "mix40-h1": "Tout-en-un 40k · or H1", "mix40-eurh4": "Tout-en-un 40k · EUR/USD H4", "mix40-usdjpy": "Tout-en-un 40k · range USD/JPY", "mix40-gbpusd": "Tout-en-un 40k · range GBP/USD", "mix40-eurusd": "Tout-en-un 40k · range EUR/USD", "usdcad-h4": "USD/CAD canal H4 · essai 80k", "usdchf-ema-h4": "USD/CHF croisement H4 · essai 80k", "usdchf-bb-h4": "USD/CHF rebond Bollinger H4 · essai 80k" };
/** Libellé court (notifications). */
export const GOLD_SLOT_SHORT: Record<GoldSlot, string> = { main: "20k", "40k": "40k", "80k": "80k", "20k-075": "20k·0,75", "40k-075": "40k·0,75", "80k-075": "80k·0,75", "eurusd-h4": "EUR 20k", "eurusd-h4-40k": "EUR 40k", "eurusd-h4-80k": "EUR 80k", "xau-h1": "Or H1 20k", "xau-h1-40k": "Or H1 40k", "xau-h1-80k": "Or H1 80k", "asia-usdjpy": "USDJPY 20k", "asia-gbpusd": "GBPUSD 20k", "asia-eurusd": "EURUSD 20k", "asia-usdjpy-40k": "USDJPY 40k", "asia-usdjpy-80k": "USDJPY 80k", "asia-gbpusd-40k": "GBPUSD 40k", "asia-gbpusd-80k": "GBPUSD 80k", "asia-eurusd-40k": "EURUSD 40k", "asia-eurusd-80k": "EURUSD 80k", "mix-gold": "Mix or", "mix-h1": "Mix or H1", "mix-eurh4": "Mix EUR H4", "mix-usdjpy": "Mix USDJPY", "mix-gbpusd": "Mix GBPUSD", "mix-eurusd": "Mix EURUSD", "mix20-gold": "Mix20 or", "mix20-h1": "Mix20 or H1", "mix20-eurh4": "Mix20 EUR H4", "mix20-usdjpy": "Mix20 USDJPY", "mix20-gbpusd": "Mix20 GBPUSD", "mix20-eurusd": "Mix20 EURUSD", "mix40-gold": "Mix40 or", "mix40-h1": "Mix40 or H1", "mix40-eurh4": "Mix40 EUR H4", "mix40-usdjpy": "Mix40 USDJPY", "mix40-gbpusd": "Mix40 GBPUSD", "mix40-eurusd": "Mix40 EURUSD", "usdcad-h4": "USDCAD H4", "usdchf-ema-h4": "USDCHF EMA H4", "usdchf-bb-h4": "USDCHF BB H4" };
/** Comptes d'essai à signaux injectés (src/lib/paper/swing-pullback.ts) : EUR/USD repli H4, or cassure Donchian H1. */
export const SWING_SLOTS: Partial<Record<GoldSlot, "EURUSD_H4" | "XAUUSD_DONCH_H1" | "USDCAD_REG_H4" | "USDCHF_EMA_H4" | "USDCHF_BB_H4">> = {
  "eurusd-h4": "EURUSD_H4", "eurusd-h4-40k": "EURUSD_H4", "eurusd-h4-80k": "EURUSD_H4",
  "xau-h1": "XAUUSD_DONCH_H1", "xau-h1-40k": "XAUUSD_DONCH_H1", "xau-h1-80k": "XAUUSD_DONCH_H1",
  "mix-h1": "XAUUSD_DONCH_H1", "mix-eurh4": "EURUSD_H4",
  "mix20-h1": "XAUUSD_DONCH_H1", "mix20-eurh4": "EURUSD_H4", "mix40-h1": "XAUUSD_DONCH_H1", "mix40-eurh4": "EURUSD_H4",
  // Compte d'essai séparé (26/12/2026), hors Tout-en-un : n'entre pas dans la validation du compte 80k.
  "usdcad-h4": "USDCAD_REG_H4", "usdchf-ema-h4": "USDCHF_EMA_H4", "usdchf-bb-h4": "USDCHF_BB_H4",
};
export const isEurusdSwingSlot = (slot: string) => SWING_SLOTS[slot as GoldSlot] === "EURUSD_H4";
/** Comptes d'essai « cassure du range asiatique » (src/lib/paper/asian-range.ts). */
export const ASIA_SLOTS: Partial<Record<GoldSlot, "USDJPY_ASIA" | "GBPUSD_ASIA" | "EURUSD_ASIA">> = {
  "asia-usdjpy": "USDJPY_ASIA", "asia-usdjpy-40k": "USDJPY_ASIA", "asia-usdjpy-80k": "USDJPY_ASIA",
  "asia-gbpusd": "GBPUSD_ASIA", "asia-gbpusd-40k": "GBPUSD_ASIA", "asia-gbpusd-80k": "GBPUSD_ASIA",
  "asia-eurusd": "EURUSD_ASIA", "asia-eurusd-40k": "EURUSD_ASIA", "asia-eurusd-80k": "EURUSD_ASIA",
  "mix-usdjpy": "USDJPY_ASIA", "mix-gbpusd": "GBPUSD_ASIA", "mix-eurusd": "EURUSD_ASIA",
  "mix20-usdjpy": "USDJPY_ASIA", "mix20-gbpusd": "GBPUSD_ASIA", "mix20-eurusd": "EURUSD_ASIA",
  "mix40-usdjpy": "USDJPY_ASIA", "mix40-gbpusd": "GBPUSD_ASIA", "mix40-eurusd": "EURUSD_ASIA",
};
/**
 * Compte « Tout-en-un 80k » (06/12/2026) : 6 sous-comptes de 80 000 € à 0,25 % (or M15, or H1, EUR/USD H4, 3 ranges)
 * additionnés comme un seul capital ; les règles FTMO s'appliquent au total (pause de tous les sous-comptes).
 */
export const MIX_SLOTS = ["mix-gold", "mix-h1", "mix-eurh4", "mix-usdjpy", "mix-gbpusd", "mix-eurusd"] as const satisfies readonly GoldSlot[];
/** Tout-en-un 20k / 40k / 80k : groupe = préfixe du slot (mix20, mix40, mix). */
export const MIX_GROUPS = {
  mix20: ["mix20-gold", "mix20-h1", "mix20-eurh4", "mix20-usdjpy", "mix20-gbpusd", "mix20-eurusd"],
  mix40: ["mix40-gold", "mix40-h1", "mix40-eurh4", "mix40-usdjpy", "mix40-gbpusd", "mix40-eurusd"],
  mix: MIX_SLOTS,
} as const satisfies Record<string, readonly GoldSlot[]>;
export type MixGroup = keyof typeof MIX_GROUPS;
export const mixGroupOf = (slot: string): MixGroup | null => { const g = slot.split("-")[0]; return g in MIX_GROUPS ? g as MixGroup : null; };
export const isMixSlot = (slot: string) => mixGroupOf(slot) !== null;
export const isAsiaSlot = (slot: string) => slot in ASIA_SLOTS;
export const isGoldH1Slot = (slot: string) => SWING_SLOTS[slot as GoldSlot] === "XAUUSD_DONCH_H1";
export const isSwingSlot = (slot: string): slot is GoldSlot => slot in SWING_SLOTS;
/** Blocage de perte du jour = 3 pertes complètes : 1,5 % du capital à 0,5 % de risque (300 € sur 20 000 €, inchangé). */
export const GOLD_DAILY_LOSS_BLOCK_PCT = 1.5;

const finite = z.number().finite();
const time = z.number().int().positive();
const side = z.union([z.literal(1), z.literal(-1)]);

const sessionSchema = z.object({ name: z.string(), from: z.number().int(), to: z.number().int() });
export const goldRulesSchema = z.object({
  id: z.literal(GOLD_M15_RULES.id),
  name: z.string(),
  /** XAU/USD (GOLD M15) ; EUR/USD pour le compte d'essai « repli dans la tendance » H4. */
  symbol: z.enum(["XAU/USD", "EUR/USD", "USD/JPY", "GBP/USD", "USD/CAD", "USD/CHF"]),
  source: z.literal("src/ftmo/frozen.py"),
  reference: z.object({
    breakoutBars: z.literal(8), atrPeriod: z.literal(14), atrStopMultiplier: z.literal(2.5),
    minStopUSD: finite, maxStopUSD: finite, emaFast: z.literal(50), emaSlow: z.literal(200), momentumLag: z.literal(3),
    takeProfitR: finite.positive(), expiryBars: z.number().int().positive(), riskPercent: finite.positive().max(1),
    spreadUSD: finite.nonnegative(), slippageUSDPerSide: finite.nonnegative(), commissionUSDPerLotPerSide: finite.nonnegative(),
    contractSize: finite.positive(), minLot: finite.positive(), lotStep: finite.positive(), leverage: finite.min(1).max(30),
  }),
  cloudOverlay: z.object({
    maxPositions: z.number().int().min(1).max(2), maxOpenRiskPercent: finite.positive().max(1.5),
    dailyLossBlockEUR: finite.positive(), dailyLossMode: z.literal("BLOCK_NEW_ENTRIES"), dayTimeZone: z.literal("Europe/Paris"),
    sessionsUTC: z.array(sessionSchema).min(1), fridayLastEntryHourUTC: z.number().int().min(0).max(23),
    weekendCloseUTC: z.object({ weekday: z.number().int(), hour: z.number().int(), minute: z.number().int() }),
    newsFilter: z.enum(["NOT_IMPLEMENTED", "NFP_CPI_FOMC_30MIN"]),
    /** Aucune nouvelle entrée le jour (heure de New York) d'une annonce NFP / CPI / FOMC. Absent = désactivé. */
    newsDayBlock: z.boolean().optional(),
  }),
});

const positionShape = {
  id: z.string(), signalTime: time, entryTime: time, side, entry: finite.positive(), sl: finite.positive(), tp: finite.positive(),
  dist: finite.positive(), lots: finite.positive(), riskEUR: finite.positive(), marginEUR: finite.positive(),
  fxEntry: finite.positive(), barsHeld: z.number().int().nonnegative(),
};
export const goldPositionSchema = z.object(positionShape);
export const goldExitReasons = ["SL", "SL_GAP", "TP", "TP_GAP", "TIME", "WEEKEND_CLOSE"] as const;
export const goldTradeSchema = z.object({
  ...positionShape,
  exitTime: time, exit: finite.positive(), reason: z.enum(goldExitReasons),
  feeUSD: finite.nonnegative(), pnlUSD: finite, pnlEUR: finite, fxExit: finite.positive(), r: finite,
});
export const goldSignalSchema = z.object({
  id: z.string(), time, side, dist: finite.positive(), entry: finite.positive(),
  decision: z.enum(["OPENED", "REFUSED", "NOT_RUNNING"]), reasons: z.array(z.string()), positionId: z.string().nullable(),
});

export const goldStateSchema = z.object({
  version: z.literal(3),
  engine: z.literal("GOLD_M15"),
  rules: goldRulesSchema,
  account: z.object({ initialCapital: goldCapitalSchema, currency: z.literal("EUR"), createdAt: time }),
  balance: finite,
  running: z.boolean(),
  startedAt: time.nullable(),
  resumedAt: time.nullable(),
  cursor: time.nullable(),
  positions: z.array(goldPositionSchema).max(2),
  trades: z.array(goldTradeSchema),
  signals: z.array(goldSignalSchema),
  day: z.object({ key: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), startBalance: finite, blocked: z.boolean(), blockedAt: time.nullable() }).nullable(),
  equity: z.array(z.object({ time, equity: finite, balance: finite })),
  lastEvaluation: z.object({ time, side: z.union([side, z.literal(0)]), reasons: z.array(z.string()) }).nullable(),
  lastPrice: z.object({ price: finite.positive(), time }).nullable(),
  fx: z.object({ rate: finite.positive(), time }).nullable(),
  fetchedAt: time.nullable(),
  lastCycle: z.object({ at: time, barsProcessed: z.number().int().nonnegative(), lastClosedBar: time.nullable(), marketAgeMinutes: finite.nullable() }).nullable(),
  archive: z.object({ archivedAt: time, state: z.unknown(), strategy: z.unknown() }).nullable(),
});

export type GoldPosition = z.infer<typeof goldPositionSchema>;
export type GoldTrade = z.infer<typeof goldTradeSchema>;
export type GoldSignal = z.infer<typeof goldSignalSchema>;
export type GoldM15State = z.infer<typeof goldStateSchema>;

/** Mutable, schema-checked copy of the rules, as stored with each account (Current / Previous audit). */
export function goldRulesSnapshot(initialCapital: number = 20000, riskPercent = 0.5): GoldM15State["rules"] {
  const rules = structuredClone(GOLD_M15_RULES) as unknown as GoldM15State["rules"];
  // Risque par trade ; risque ouvert max = 2 trades ; blocage du jour = 3 pertes (inchangé à 0,5 %).
  rules.reference.riskPercent = riskPercent;
  rules.cloudOverlay.maxOpenRiskPercent = 2 * riskPercent;
  rules.cloudOverlay.dailyLossBlockEUR = Math.round(initialCapital * GOLD_DAILY_LOSS_BLOCK_PCT / 100 * riskPercent / 0.5);
  return goldRulesSchema.parse(rules);
}

export function isGoldM15State(state: unknown): state is GoldM15State {
  return !!state && typeof state === "object" && (state as { version?: unknown }).version === 3
    && (state as { engine?: unknown }).engine === "GOLD_M15";
}

export function createGoldM15State(initialCapital: GoldCapital, createdAt = Date.now(), archive: GoldM15State["archive"] = null, riskPercent = 0.5): GoldM15State {
  return {
    version: 3, engine: "GOLD_M15", rules: goldRulesSnapshot(initialCapital, riskPercent),
    account: { initialCapital, currency: "EUR", createdAt },
    balance: initialCapital, running: false, startedAt: null, resumedAt: null, cursor: null,
    positions: [], trades: [], signals: [], day: null,
    equity: [{ time: createdAt, equity: initialCapital, balance: initialCapital }],
    lastEvaluation: null, lastPrice: null, fx: null, fetchedAt: null, lastCycle: null, archive,
  };
}

export function validateGoldM15Integrity(state: GoldM15State): GoldM15State {
  const realized = state.trades.reduce((sum, trade) => sum + trade.pnlEUR, 0);
  if (Math.abs(state.balance - (state.account.initialCapital + realized)) > 0.000001) {
    throw new Error("Le solde GOLD M15 ne correspond pas aux trades clôturés.");
  }
  if (state.positions.length > state.rules.cloudOverlay.maxPositions) throw new Error("Plus de positions que la limite PAPER Cloud.");
  if (new Set([...state.positions.map(p => p.id), ...state.trades.map(t => t.id)]).size !== state.positions.length + state.trades.length) {
    throw new Error("Identifiant de position GOLD M15 dupliqué.");
  }
  return state;
}
