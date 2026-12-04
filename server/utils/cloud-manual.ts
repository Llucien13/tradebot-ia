import { createError } from "nitro/h3";
import { z } from "zod";
import { serviceRequest } from "./cloud-paper";

// Journal des trades manuels de l'utilisateur (saisis à la main, aucun ordre envoyé). LIVE OFF.
type Settings = Parameters<typeof serviceRequest>[0];

const iso = z.string().datetime({ offset: true });
export const manualCreateSchema = z.object({
  symbol: z.string().trim().min(1).max(20).regex(/^[A-Za-z0-9./ _-]+$/),
  side: z.enum(["BUY", "SELL"]),
  lots: z.number().positive().max(100),
  entry: z.number().positive().max(1e7),
  exit: z.number().positive().max(1e7).nullable(),
  openedAt: iso,
  closedAt: iso.nullable(),
  pnlEUR: z.number().min(-1e7).max(1e7).nullable(),
  note: z.string().trim().max(500).nullable(),
}).strict();

export const manualCloseSchema = z.object({
  id: z.string().uuid(),
  exit: z.number().positive().max(1e7),
  closedAt: iso,
  pnlEUR: z.number().min(-1e7).max(1e7),
}).strict();

const rowSchema = z.object({
  id: z.string(), symbol: z.string(), side: z.enum(["BUY", "SELL"]),
  lots: z.coerce.number(), entry: z.coerce.number(), exit: z.coerce.number().nullable(),
  opened_at: z.string(), closed_at: z.string().nullable(), pnl_eur: z.coerce.number().nullable(), note: z.string().nullable(),
});

export type ManualTrade = {
  id: string; symbol: string; side: "BUY" | "SELL"; lots: number; entry: number; exit: number | null;
  openedAt: number; closedAt: number | null; pnlEUR: number | null; note: string | null;
};

const toTrade = (r: z.infer<typeof rowSchema>): ManualTrade => ({
  id: r.id, symbol: r.symbol, side: r.side, lots: r.lots, entry: r.entry, exit: r.exit,
  openedAt: Date.parse(r.opened_at), closedAt: r.closed_at ? Date.parse(r.closed_at) : null, pnlEUR: r.pnl_eur, note: r.note,
});

const cols = "id,symbol,side,lots,entry,exit,opened_at,closed_at,pnl_eur,note";
const uid = (userId: string) => `user_id=eq.${encodeURIComponent(userId)}`;

export async function listManualTrades(settings: Settings, userId: string): Promise<ManualTrade[]> {
  const rows = z.array(rowSchema).safeParse(await serviceRequest<unknown>(settings, `cloud_manual_trades?select=${cols}&${uid(userId)}&order=opened_at.desc&limit=500`));
  if (!rows.success) throw createError({ statusCode: 502, statusMessage: "Journal manuel illisible." });
  return rows.data.map(toTrade);
}

export async function createManualTrade(settings: Settings, userId: string, t: z.infer<typeof manualCreateSchema>) {
  if (t.closedAt && Date.parse(t.closedAt) < Date.parse(t.openedAt)) throw createError({ statusCode: 422, statusMessage: "La clôture doit suivre l’ouverture." });
  if ((t.exit === null) !== (t.closedAt === null)) throw createError({ statusCode: 422, statusMessage: "Prix et date de sortie vont ensemble." });
  await serviceRequest(settings, "cloud_manual_trades", {
    method: "POST",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({ user_id: userId, symbol: t.symbol.toUpperCase(), side: t.side, lots: t.lots, entry: t.entry, exit: t.exit, opened_at: t.openedAt, closed_at: t.closedAt, pnl_eur: t.pnlEUR, note: t.note || null }),
  });
}

export async function closeManualTrade(settings: Settings, userId: string, c: z.infer<typeof manualCloseSchema>) {
  await serviceRequest(settings, `cloud_manual_trades?id=eq.${encodeURIComponent(c.id)}&${uid(userId)}`, {
    method: "PATCH",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({ exit: c.exit, closed_at: c.closedAt, pnl_eur: c.pnlEUR }),
  });
}

export async function deleteManualTrade(settings: Settings, userId: string, id: string) {
  await serviceRequest(settings, `cloud_manual_trades?id=eq.${encodeURIComponent(id)}&${uid(userId)}`, { method: "DELETE", headers: { Prefer: "return=minimal" } });
}
