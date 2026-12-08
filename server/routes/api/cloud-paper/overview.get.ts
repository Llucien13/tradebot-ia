import { defineHandler } from "nitro";
import { setResponseHeader } from "nitro/h3";
import { getCloudPaperAccount, requireCloudPaperUser } from "../../../utils/cloud-paper";
import { GOLD_SLOTS, type GoldM15State, type GoldSlot } from "../../../../src/lib/paper/gold-m15-model";
import { computeOverview, TIERS } from "../../../../src/lib/pro/overview";

/** Bilan par stratégie (aujourd'hui, semaine, total, gagnés / perdus) pour les comptes 20k, 40k et 80k. PAPER. */
export default defineHandler(async event => {
  setResponseHeader(event, "Cache-Control", "no-store");
  const { id, settings } = await requireCloudPaperUser(event);
  const rows = await Promise.all(GOLD_SLOTS.map(slot => getCloudPaperAccount(settings, id, slot)));
  const states: Partial<Record<GoldSlot, { state: GoldM15State; running: boolean }>> = {};
  GOLD_SLOTS.forEach((slot, i) => { const r = rows[i]; if (r && r.kind === "GOLD_M15") states[slot] = { state: r.state, running: r.running }; });
  const now = Date.now();
  return { at: now, tiers: TIERS.map(tier => computeOverview(states, tier, now)) };
});
