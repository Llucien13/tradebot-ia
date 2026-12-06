import { defineHandler } from "nitro";
import { createError, readBody, setResponseHeader } from "nitro/h3";
import { z } from "zod";
import { accountInputSchema, PAPER_DEFAULT_CAPITAL, paperCapitalSchema } from "../../../../src/lib/paper/model";
import { createGoldM15State, goldCapitalSchema, goldRulesSnapshot, goldSlotSchema, GOLD_SLOT_CAPITAL, GOLD_SLOT_RISK, SWING_SLOTS, ASIA_SLOTS } from "../../../../src/lib/paper/gold-m15-model";
import { ASIA_CONFIGS, createAsiaState } from "../../../../src/lib/paper/asian-range";
import { createSwingState, SWING_CONFIGS } from "../../../../src/lib/paper/swing-pullback";
import { strategySchema } from "../../../../src/lib/strategies";
import {
  commitCloudPaperCycle,
  createCloudPaperAccount,
  fetchPaperFxRate,
  getCloudPaperAccount,
  requireCloudPaperUser,
} from "../../../utils/cloud-paper";
import { createCloudPaperInitialState } from "../../../utils/cloud-paper-state";
import { getTwelveDataApiKey } from "../../../utils/paper-market-feed";

const legacySetupSchema = z.object({
  account: accountInputSchema.extend({
    initialCapital: paperCapitalSchema.default(PAPER_DEFAULT_CAPITAL),
  }),
  strategy: strategySchema,
}).strict();

const goldSetupSchema = z.object({
  engine: z.literal("GOLD_M15"),
  initialCapital: goldCapitalSchema.default(20000),
  /** Compte parallèle : 40k et 80k ont un capital fixe ; « main » garde le choix historique. */
  account: goldSlotSchema.default("main"),
  /** Replace a stopped, flat legacy account. Its full state and strategy are kept in state.archive. */
  migrateLegacy: z.boolean().default(false),
}).strict();

export default defineHandler(async event => {
  setResponseHeader(event, "Cache-Control", "no-store");
  const { id, settings } = await requireCloudPaperUser(event);
  const raw: unknown = await readBody(event);

  const gold = goldSetupSchema.safeParse(raw);
  if (gold.success) {
    const slot = gold.data.account;
    const capital = slot === "main" ? gold.data.initialCapital : GOLD_SLOT_CAPITAL[slot];
    const existing = await getCloudPaperAccount(settings, id, slot);
    if (!existing) {
      const risk = GOLD_SLOT_RISK[slot];
      const swing = SWING_SLOTS[slot], asiaId = ASIA_SLOTS[slot];
      const state = asiaId ? createAsiaState(ASIA_CONFIGS[asiaId], capital, Date.now(), risk) : swing ? createSwingState(SWING_CONFIGS[swing], capital, Date.now(), risk) : createGoldM15State(capital, Date.now(), null, risk);
      await createCloudPaperAccount(settings, id, state, swing || asiaId ? state.rules : goldRulesSnapshot(capital, risk), slot);
      return { configured: true, running: false, engine: "GOLD_M15", initialCapital: state.account.initialCapital, currency: "EUR", account: slot };
    }
    if (slot !== "main") throw createError({ statusCode: 409, statusMessage: "Ce compte PAPER existe déjà." });
    if (existing.kind === "GOLD_M15") throw createError({ statusCode: 409, statusMessage: "Un compte GOLD M15 Cloud PAPER existe déjà." });
    if (!gold.data.migrateLegacy) throw createError({ statusCode: 409, statusMessage: "Un compte Cloud PAPER existe déjà : confirmez la migration vers GOLD M15." });
    if (existing.running || existing.state.position || existing.state.pending) {
      throw createError({ statusCode: 409, statusMessage: "Migration refusée : mettez d’abord le compte en pause, sans position ni entrée en attente." });
    }
    const archive = { archivedAt: Date.now(), state: existing.state, strategy: existing.strategy };
    const state = createGoldM15State(gold.data.initialCapital, Date.now(), archive);
    if (!await commitCloudPaperCycle(settings, existing, state, [])) {
      throw createError({ statusCode: 409, statusMessage: "Conflit de révision Cloud PAPER. Rechargez l’état avant de migrer." });
    }
    return { configured: true, running: false, engine: "GOLD_M15", initialCapital: state.account.initialCapital, currency: "EUR", migrated: true };
  }

  const parsed = legacySetupSchema.safeParse(raw);
  if (!parsed.success) throw createError({ statusCode: 422, statusMessage: "Paramètres Cloud PAPER invalides. Aucun compte n’a été créé." });
  const { account: input, strategy } = parsed.data;
  const fx = await fetchPaperFxRate(getTwelveDataApiKey());
  const state = createCloudPaperInitialState(input, strategy, fx);
  await createCloudPaperAccount(settings, id, state, strategy);
  return { configured: true, running: false, initialCapital: state.account!.initialCapital, currency: state.account!.currency };
});
