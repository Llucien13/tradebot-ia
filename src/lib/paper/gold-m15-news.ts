// Filtre actualités du compte PAPER Cloud GOLD M15 : aucune NOUVELLE entrée 30 min avant / après
// les publications NFP (Employment Situation), CPI et les décisions du FOMC.
// La gestion des positions déjà ouvertes (SL, TP, expiration) n'est jamais bloquée.
//
// Dates officielles relevées le 04/12/2026, heure de New York (convertie en UTC ci-dessous) :
//   NFP : https://www.bls.gov/schedule/news_release/empsit.htm (08:30 ET)
//   CPI : https://www.bls.gov/schedule/news_release/cpi.htm    (08:30 ET)
//   FOMC : https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm (communiqué 14:00 ET le 2e jour ;
//          dates 2027 « tentative » jusqu'à confirmation à la réunion précédente)
// Hors de la période couverte, rien n'est inventé : l'interface signale que le calendrier doit être prolongé.

export type NewsKind = "NFP" | "CPI" | "FOMC";
export interface NewsEvent { kind: NewsKind; timeUTC: number; label: string }

export const NEWS_WINDOW_MS = 30 * 60_000;
export const NEWS_COVERAGE = { fromUTC: Date.parse("2026-12-01T00:00:00Z"), untilUTC: Date.parse("2027-12-31T23:59:59Z") };

const nyParts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** Heure murale de New York -> UTC (ms), en tenant compte de l'heure d'été américaine. */
export function newYorkToUTC(date: string, hhmm: string): number {
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = hhmm.split(":").map(Number);
  const wall = Date.UTC(y, m - 1, d, hh, mm);
  let guess = wall + 5 * 3600_000;
  for (let i = 0; i < 2; i++) {
    const p = Object.fromEntries(nyParts.formatToParts(new Date(guess)).map(x => [x.type, x.value]));
    const seen = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute));
    guess += wall - seen;
  }
  return guess;
}

const NFP = ["2026-12-04", "2027-01-08", "2027-02-05", "2027-03-05", "2027-04-02", "2027-05-07", "2027-06-04", "2027-07-02", "2027-08-06", "2027-09-03", "2027-10-08", "2027-11-05", "2027-12-03"];
const CPI = ["2026-12-10", "2027-01-13", "2027-02-11", "2027-03-10", "2027-04-13", "2027-05-12", "2027-06-10", "2027-07-14", "2027-08-11", "2027-09-14", "2027-10-14", "2027-11-10", "2027-12-10"];
/** Deuxième jour de réunion (jour du communiqué). */
const FOMC = ["2026-12-09", "2027-01-27", "2027-03-17", "2027-04-28", "2027-06-09", "2027-07-28", "2027-09-15", "2027-10-27", "2027-11-17"];

export const NEWS_EVENTS: NewsEvent[] = [
  ...NFP.map(date => ({ kind: "NFP" as const, timeUTC: newYorkToUTC(date, "08:30"), label: "Emploi US (NFP)" })),
  ...CPI.map(date => ({ kind: "CPI" as const, timeUTC: newYorkToUTC(date, "08:30"), label: "Inflation US (CPI)" })),
  ...FOMC.map(date => ({ kind: "FOMC" as const, timeUTC: newYorkToUTC(date, "14:00"), label: "Décision Fed (FOMC)" })),
].sort((a, b) => a.timeUTC - b.timeUTC);

/** Annonce dont la fenêtre ±30 min contient `time` (début de la bougie d'entrée), sinon null. */
export function newsBlocking(time: number, events: NewsEvent[] = NEWS_EVENTS): NewsEvent | null {
  return events.find(event => Math.abs(time - event.timeUTC) <= NEWS_WINDOW_MS) ?? null;
}

export function nextNews(now: number, events: NewsEvent[] = NEWS_EVENTS): NewsEvent | null {
  return events.find(event => event.timeUTC + NEWS_WINDOW_MS >= now) ?? null;
}

/**
 * Filtre « jour d'annonce » (10/12/2026) : aucune NOUVELLE entrée de toute la journée (heure de New York)
 * d'une publication NFP, CPI ou d'une décision du FOMC. Test 2024–2026 (moteur réel, 135 challenges FTMO) :
 * échecs au test sévère 13 → 3 pour ~6 % de gains en moins. Appliqué seulement aux stratégies ci-dessous ;
 * l'Or M15 (moteur figé) et le Range EUR/USD n'en ont pas (le filtre leur coûtait trop).
 */
export const NEWS_DAY_BLOCK_IDS: ReadonlySet<string> = new Set(["XAUUSD_DONCH_H1", "EURUSD_H4", "USDJPY_ASIA", "GBPUSD_ASIA"]);
const nyDay = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" });

/** Annonce tombant le même jour (heure de New York) que `time`, sinon null. */
export function newsOnNewYorkDay(time: number, events: NewsEvent[] = NEWS_EVENTS): NewsEvent | null {
  const day = nyDay.format(time);
  return events.find(event => nyDay.format(event.timeUTC) === day) ?? null;
}
