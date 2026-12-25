import { createError } from "nitro/h3";

// 25/12/2026 : les anciennes routes publiques (sans connexion) dépensent les crédits Twelve Data
// partagés avec le bot (800/jour sur l'offre gratuite). Ce garde-fou ne limite que les vrais
// téléchargements (le cache reste servi sans limite) : 2 rafraîchissements par heure et par route,
// 60 crédits par jour au total pour ces routes, par instance serveur.
const PER_HOUR = 2;
const DAILY_CREDITS = 60;
const hits = new Map<string, number[]>();
let day = "";
let spent = 0;

export function guardPublicRefresh(route: string, credits: number, now = Date.now()) {
  const today = new Date(now).toISOString().slice(0, 10);
  if (today !== day) { day = today; spent = 0; }
  const recent = (hits.get(route) ?? []).filter(t => now - t < 3_600_000);
  if (recent.length >= PER_HOUR || spent + credits > DAILY_CREDITS) {
    throw createError({ statusCode: 429, statusMessage: "Protection du quota Twelve Data du bot : réessayez plus tard (anciennes pages limitées)." });
  }
  recent.push(now);
  hits.set(route, recent);
  spent += credits;
}
