/**
 * Heures de marché forex / métaux : fermeture du vendredi 17:00 au dimanche 17:00, heure de New York
 * (22:00 UTC en hiver, 21:00 UTC pendant l'heure d'été américaine).
 * Twelve Data continue de publier des bougies plates pendant cette fermeture ; les exports FTMO utilisés pour
 * les tests n'en contiennent pas. Les stratégies d'essai les ignorent pour que l'ATR et les canaux restent ceux
 * des tests (constat du 07/12/2026 : stops trop serrés le lundi matin).
 */
const HOUR = 3_600_000;

/** Début (2e dimanche de mars) et fin (1er dimanche de novembre) de l'heure d'été américaine, à 2 h locale. */
function usDstRange(year: number): [number, number] {
  const marchFirst = new Date(Date.UTC(year, 2, 1)).getUTCDay();
  const secondSundayMarch = 1 + ((7 - marchFirst) % 7) + 7;
  const novFirst = new Date(Date.UTC(year, 10, 1)).getUTCDay();
  const firstSundayNov = 1 + ((7 - novFirst) % 7);
  return [Date.UTC(year, 2, secondSundayMarch, 7), Date.UTC(year, 10, firstSundayNov, 6)];
}

/** Décalage de New York par rapport à UTC, en heures (−4 l'été, −5 l'hiver). */
export function newYorkOffsetHours(utc: number): number {
  const [start, end] = usDstRange(new Date(utc).getUTCFullYear());
  return utc >= start && utc < end ? -4 : -5;
}

/** Vrai si la bougie commence pendant la fermeture du week-end (vendredi 17:00 → dimanche 17:00, New York). */
export function isWeekendClosedBar(time: number): boolean {
  const local = new Date(time + newYorkOffsetHours(time) * HOUR);
  const day = local.getUTCDay(), hour = local.getUTCHours();
  return day === 6 || (day === 5 && hour >= 17) || (day === 0 && hour < 17);
}

export const withoutWeekendBars = <T extends { time: number }>(bars: T[]): T[] => bars.filter(b => !isWeekendClosedBar(b.time));
