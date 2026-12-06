import { defineHandler } from "nitro";
import { setResponseHeader } from "nitro/h3";
import { getCloudPaperAccount, requireCloudPaperUser } from "../../../utils/cloud-paper";
import { GOLD_SLOT_CAPITAL, GOLD_SLOTS } from "../../../../src/lib/paper/gold-m15-model";

// Résumé des comptes PAPER parallèles (20k, 40k, 80k) de l'utilisateur connecté.
export default defineHandler(async event => {
  setResponseHeader(event, "Cache-Control", "no-store");
  const { id, settings } = await requireCloudPaperUser(event);
  const rows = await Promise.all(GOLD_SLOTS.map(slot => getCloudPaperAccount(settings, id, slot)));
  return {
    accounts: GOLD_SLOTS.map((slot, i) => {
      const row = rows[i];
      if (!row || row.kind !== "GOLD_M15") return { slot, configured: false, running: false, capital: GOLD_SLOT_CAPITAL[slot], balance: null, equity: null, trades: 0, positions: 0 };
      const s = row.state;
      return {
        slot, configured: true, running: row.running, capital: s.account.initialCapital, balance: s.balance,
        equity: s.equity[s.equity.length - 1]?.equity ?? s.balance, trades: s.trades.length, positions: s.positions.length,
      };
    }),
  };
});
