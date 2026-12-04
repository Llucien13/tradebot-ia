import { useCallback, useEffect, useMemo, useState } from "react";
import { NotebookPen, Plus, Trash2, X } from "lucide-react";
import { useCloud } from "@/lib/pro/cloud-context";
import { manualTradeCommand, readManualTrades, type ManualTrade } from "@/lib/cloud-paper-api";
import { dateTime, money, parisDay } from "@/lib/pro/metrics";
import { Empty, Panel, Row } from "./ui";

// Journal de mes trades manuels : saisie à la main pour comparer avec le bot. Aucun ordre n'est envoyé.

const input = "mt-1 min-h-11 w-full rounded-xl border border-violet-500/30 bg-black/30 px-3 text-sm text-white outline-none focus:border-violet-400";
const nowLocal = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
const toIso = (local: string) => new Date(local).toISOString();
const parseNum = (value: string) => { const n = Number(value.replace(",", ".").trim()); return value.trim() && Number.isFinite(n) ? n : null; };

function useManualTrades() {
  const { session } = useCloud();
  const [trades, setTrades] = useState<ManualTrade[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    if (!session) return;
    try { setTrades(await readManualTrades(session)); setError(""); }
    catch (e) { setError(e instanceof Error ? e.message : "Journal manuel indisponible."); }
    finally { setLoading(false); }
  }, [session]);
  useEffect(() => { void load(); }, [load]);
  const run = async (command: Parameters<typeof manualTradeCommand>[1]) => {
    if (!session) return false;
    try { setTrades(await manualTradeCommand(session, command)); setError(""); return true; }
    catch (e) { setError(e instanceof Error ? e.message : "Action impossible."); return false; }
  };
  return { trades, error, loading, run };
}

function AddForm({ onSubmit, onCancel }: { onSubmit: (t: Extract<Parameters<typeof manualTradeCommand>[1], { action: "create" }>["trade"]) => Promise<boolean>; onCancel: () => void }) {
  const [f, setF] = useState({ symbol: "XAUUSD", side: "BUY" as "BUY" | "SELL", lots: "0.10", entry: "", openedAt: nowLocal(), closed: false, exit: "", closedAt: nowLocal(), pnl: "", note: "" });
  const [msg, setMsg] = useState("");
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setF(v => ({ ...v, [k]: e.target.type === "checkbox" ? (e.target as HTMLInputElement).checked : e.target.value }));
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const lots = parseNum(f.lots), entry = parseNum(f.entry), exit = f.closed ? parseNum(f.exit) : null, pnl = f.closed ? parseNum(f.pnl) : null;
    if (!lots || !entry) return setMsg("Indiquez les lots et le prix d’entrée.");
    if (f.closed && (!exit || pnl === null)) return setMsg("Pour un trade clôturé, indiquez le prix de sortie et le résultat en €.");
    const ok = await onSubmit({ symbol: f.symbol.trim() || "XAUUSD", side: f.side, lots, entry, exit, openedAt: toIso(f.openedAt), closedAt: f.closed ? toIso(f.closedAt) : null, pnlEUR: pnl, note: f.note.trim() || null });
    if (ok) onCancel();
  };
  return <form onSubmit={e => void submit(e)} className="space-y-3 rounded-xl border border-violet-500/20 bg-black/20 p-3 text-xs text-violet-100/80">
    <div className="grid grid-cols-2 gap-3">
      <label>Marché<input className={input} value={f.symbol} onChange={set("symbol")} maxLength={20} /></label>
      <label>Sens<select className={input} value={f.side} onChange={set("side")}><option value="BUY">BUY (achat)</option><option value="SELL">SELL (vente)</option></select></label>
      <label>Lots<input className={input} inputMode="decimal" value={f.lots} onChange={set("lots")} /></label>
      <label>Prix d’entrée<input className={input} inputMode="decimal" value={f.entry} onChange={set("entry")} placeholder="3783,92" /></label>
      <label className="col-span-2">Ouverture<input className={input} type="datetime-local" value={f.openedAt} onChange={set("openedAt")} /></label>
    </div>
    <label className="flex min-h-11 items-center gap-2 text-sm text-violet-50"><input type="checkbox" checked={f.closed} onChange={set("closed")} className="h-5 w-5 accent-violet-500" />Trade déjà clôturé</label>
    {f.closed && <div className="grid grid-cols-2 gap-3">
      <label>Prix de sortie<input className={input} inputMode="decimal" value={f.exit} onChange={set("exit")} /></label>
      <label>Résultat (€)<input className={input} inputMode="decimal" value={f.pnl} onChange={set("pnl")} placeholder="-45,20" /></label>
      <label className="col-span-2">Clôture<input className={input} type="datetime-local" value={f.closedAt} onChange={set("closedAt")} /></label>
    </div>}
    <label>Note (facultatif)<textarea className={`${input} py-2`} rows={2} maxLength={500} value={f.note} onChange={set("note")} placeholder="Raison du trade, émotion, leçon…" /></label>
    {msg && <p className="text-amber-200" role="alert">{msg}</p>}
    <div className="flex gap-2">
      <button type="submit" className="min-h-11 flex-1 rounded-xl bg-violet-600 text-sm font-semibold text-white hover:bg-violet-500">Enregistrer</button>
      <button type="button" onClick={onCancel} className="min-h-11 rounded-xl border border-violet-400/30 px-4 text-sm text-violet-100">Annuler</button>
    </div>
  </form>;
}

function CloseForm({ trade, onSubmit, onCancel }: { trade: ManualTrade; onSubmit: (exit: number, pnl: number, closedAt: string) => Promise<boolean>; onCancel: () => void }) {
  const [exit, setExit] = useState(""); const [pnl, setPnl] = useState(""); const [at, setAt] = useState(nowLocal()); const [msg, setMsg] = useState("");
  return <form className="mt-2 grid grid-cols-2 gap-2 text-xs text-violet-100/80" onSubmit={e => { e.preventDefault(); const x = parseNum(exit), p = parseNum(pnl); if (!x || p === null) return setMsg("Prix de sortie et résultat requis."); void onSubmit(x, p, toIso(at)).then(ok => ok && onCancel()); }}>
    <label>Sortie<input className={input} inputMode="decimal" value={exit} onChange={e => setExit(e.target.value)} placeholder={String(trade.entry)} /></label>
    <label>Résultat (€)<input className={input} inputMode="decimal" value={pnl} onChange={e => setPnl(e.target.value)} /></label>
    <label className="col-span-2">Clôture<input className={input} type="datetime-local" value={at} onChange={e => setAt(e.target.value)} /></label>
    {msg && <p className="col-span-2 text-amber-200">{msg}</p>}
    <button className="min-h-11 rounded-xl bg-violet-600 font-semibold text-white">Clôturer</button>
    <button type="button" onClick={onCancel} className="min-h-11 rounded-xl border border-violet-400/30 text-violet-100">Annuler</button>
  </form>;
}

export function ManualTradesPanel() {
  const { gold } = useCloud();
  const { trades, error, loading, run } = useManualTrades();
  const [adding, setAdding] = useState(false);
  const [closing, setClosing] = useState<string | null>(null);

  const stats = useMemo(() => {
    const closed = trades.filter(t => t.pnlEUR !== null);
    const month = parisDay(Date.now()).month;
    const sum = (list: { pnl: number }[]) => list.reduce((a, t) => a + t.pnl, 0);
    const mine = closed.map(t => ({ pnl: t.pnlEUR ?? 0, month: parisDay(t.closedAt ?? t.openedAt).month }));
    const bot = (gold?.trades ?? []).map(t => ({ pnl: t.pnlEUR, month: parisDay(t.exitTime).month }));
    const rate = (list: { pnl: number }[]) => list.length ? Math.round(list.filter(t => t.pnl > 0).length / list.length * 100) : null;
    return {
      mine: { total: sum(mine), month: sum(mine.filter(t => t.month === month)), count: mine.length, rate: rate(mine) },
      bot: { total: sum(bot), month: sum(bot.filter(t => t.month === month)), count: bot.length, rate: rate(bot) },
      open: trades.filter(t => t.pnlEUR === null).length,
    };
  }, [trades, gold?.trades]);

  const tone = (v: number) => v > 0 ? "up" as const : v < 0 ? "down" as const : undefined;
  return <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[1fr_360px] [&>*]:min-w-0">
    <Panel title="Mes trades manuels" icon={NotebookPen} action={!adding && <button onClick={() => setAdding(true)} className="flex min-h-9 items-center gap-1 rounded-lg bg-violet-600 px-3 text-xs font-semibold text-white"><Plus size={14} />Ajouter</button>}>
      <p className="mb-3 text-xs text-violet-200/60">Notez ici les trades que vous passez vous-même (MT5, FTMO…). Journal uniquement : l’application n’envoie aucun ordre.</p>
      {adding && <div className="mb-4"><AddForm onSubmit={trade => run({ action: "create", trade })} onCancel={() => setAdding(false)} /></div>}
      {error && <p className="mb-3 rounded-xl bg-rose-500/10 p-3 text-sm text-rose-200" role="alert">{error}</p>}
      {loading ? <p className="text-sm text-violet-100/60">Chargement…</p> : !trades.length ? <Empty icon={NotebookPen} title="Aucun trade manuel" text="Touchez « Ajouter » pour noter votre premier trade." /> :
        <div className="divide-y divide-white/5">{trades.map(t => <div key={t.id} className="py-2.5 text-sm">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="font-medium text-white">{t.side} {t.symbol} · {t.lots} lot · {t.entry}{t.exit !== null ? ` → ${t.exit}` : ""}</p>
              <p className="truncate text-[11px] text-violet-200/60">{dateTime(t.openedAt)}{t.closedAt ? ` → ${dateTime(t.closedAt)}` : " · en cours"}{t.note ? ` · ${t.note}` : ""}</p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {t.pnlEUR !== null ? <span className={`font-semibold tabular-nums ${t.pnlEUR >= 0 ? "text-emerald-400" : "text-rose-400"}`}>{money(t.pnlEUR, true)}</span>
                : <button onClick={() => setClosing(c => c === t.id ? null : t.id)} className="min-h-9 rounded-lg border border-violet-400/40 px-2.5 text-xs text-violet-100">{closing === t.id ? <X size={14} /> : "Clôturer"}</button>}
              <button aria-label="Supprimer ce trade" onClick={() => { if (window.confirm("Supprimer définitivement ce trade du journal ?")) void run({ action: "delete", id: t.id }); }} className="min-h-9 min-w-9 rounded-lg text-violet-300/60 hover:bg-white/5 hover:text-rose-300"><Trash2 size={15} className="mx-auto" /></button>
            </div>
          </div>
          {closing === t.id && <CloseForm trade={t} onCancel={() => setClosing(null)} onSubmit={(exit, pnlEUR, closedAt) => run({ action: "close", close: { id: t.id, exit, pnlEUR, closedAt } })} />}
        </div>)}</div>}
    </Panel>
    <Panel title="Moi contre le bot">
      <div className="grid grid-cols-[1fr_auto_auto] gap-x-4 gap-y-2 text-sm">
        <span /><span className="text-right text-xs text-violet-200/60">Moi</span><span className="text-right text-xs text-violet-200/60">Bot</span>
        {([["Ce mois", stats.mine.month, stats.bot.month], ["Total", stats.mine.total, stats.bot.total]] as const).map(([l, a, b]) => <div key={l} className="contents">
          <span className="text-violet-100/80">{l}</span>
          <span className={`text-right tabular-nums ${tone(a) === "up" ? "text-emerald-400" : tone(a) === "down" ? "text-rose-400" : "text-white"}`}>{money(a, true)}</span>
          <span className={`text-right tabular-nums ${tone(b) === "up" ? "text-emerald-400" : tone(b) === "down" ? "text-rose-400" : "text-white"}`}>{money(b, true)}</span>
        </div>)}
        <span className="text-violet-100/80">Trades clôturés</span><span className="text-right text-white">{stats.mine.count}</span><span className="text-right text-white">{stats.bot.count}</span>
        <span className="text-violet-100/80">Taux de réussite</span><span className="text-right text-white">{stats.mine.rate ?? "—"}{stats.mine.rate !== null && " %"}</span><span className="text-right text-white">{stats.bot.rate ?? "—"}{stats.bot.rate !== null && " %"}</span>
      </div>
      <div className="mt-3 border-t border-white/5 pt-2"><Row label="Mes trades en cours" value={stats.open} /></div>
      <p className="mt-2 text-[11px] text-violet-200/50">Bot : compte PAPER GOLD M15 (20 000 € virtuels). Vos résultats : montants saisis à la main.</p>
    </Panel>
  </div>;
}
