import { useEffect, useState } from "react";
import { ChevronDown, Eye, History, Layers, ScrollText, Wallet } from "lucide-react";
import { readCloudQuotes, type CloudQuote } from "@/lib/cloud-paper-api";
import { useCloud } from "@/lib/pro/cloud-context";
import { navOf, slotFor, tierOfSlot } from "@/lib/pro/nav";
import { dateTime, exitLabels, money } from "@/lib/pro/metrics";
import type { GoldM15State } from "@/lib/paper/gold-m15-model";
import { floating, viewOf } from "./widgets";
import { Empty, Panel } from "./ui";

// Affichage inspiré de MT5 (organisation seulement, design TradeBot) : Observation du marché,
// Boîte à outils (Trade / Historique / Journal) et ligne de compte Solde / Fonds propres / Marge.
// Lecture seule, PAPER uniquement : aucun bouton d'ordre.

type Position = GoldM15State["positions"][number];
type Trade = GoldM15State["trades"][number];

const digitsOf = (symbol: string) => symbol.includes("JPY") ? 3 : symbol.startsWith("XAU") ? 2 : 5;
const px = (v: number | null | undefined, symbol: string) => v == null ? "—" : v.toLocaleString("fr-FR", { minimumFractionDigits: digitsOf(symbol), maximumFractionDigits: digitsOf(symbol) });
const mt5Name = (symbol: string) => symbol.replace("/", "");
const tone = (v: number | null) => v == null ? "text-violet-100/60" : v > 0 ? "text-emerald-400" : v < 0 ? "text-rose-400" : "text-violet-100/80";
const amount = (v: number | null) => v == null ? "—" : v.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const short = (t: number) => new Date(t).toLocaleString("fr-FR", { timeZone: "Europe/Paris", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", "");
const symbolOfTrade = (state: GoldM15State, t: Trade) => (t as { view?: { symbol: string } }).view?.symbol ?? state.rules.symbol;

/** Chiffres du compte comme dans MT5 : solde, fonds propres, marge, marge libre, niveau de marge. */
export function useAccountLine() {
  const { gold } = useCloud();
  if (!gold) return null;
  const open = gold.positions.map(p => floating(gold, p));
  const profit = open.reduce<number>((s, v) => s + (v ?? 0), 0);
  const margin = gold.positions.reduce((s, p) => s + p.marginEUR, 0);
  const equity = gold.balance + profit;
  return { balance: gold.balance, equity, margin, free: equity - margin, level: margin > 0 ? equity / margin * 100 : null, profit };
}

/* ───────────── Observation du marché ───────────── */

export function MarketWatch() {
  const { session, slot, setSlot, chartSymbol } = useCloud();
  const [quotes, setQuotes] = useState<CloudQuote[] | null>(null);
  useEffect(() => {
    if (!session) return;
    let alive = true;
    const load = () => readCloudQuotes(session).then(q => alive && setQuotes(q)).catch(() => undefined);
    void load(); const id = window.setInterval(() => { if (!document.hidden) void load(); }, 60_000);
    return () => { alive = false; window.clearInterval(id); };
  }, [session]);
  const nav = navOf(slot), tier = tierOfSlot(slot);
  // Toucher un marché affiche le compte qui le trade (on garde la stratégie en cours si elle trade déjà ce marché).
  const open = (symbol: string) => {
    if (symbol === chartSymbol) return;
    if (symbol === "XAU/USD") setSlot(slotFor(nav?.def.key === "gold-h1" ? "gold-h1" : "gold-m15", tier));
    else if (symbol === "EUR/USD") setSlot(nav?.def.key === "range" ? slotFor("range", tier, 2) : slotFor("eurusd-h4", tier));
    else setSlot(slotFor("range", tier, symbol === "USD/JPY" ? 0 : 1));
  };
  const names: Record<string, string> = { "XAU/USD": "Or", "EUR/USD": "Euro / Dollar", "USD/JPY": "Dollar / Yen", "GBP/USD": "Livre / Dollar" };
  return <Panel title="Observation du marché" icon={Eye}>
    <div className="grid grid-cols-2 gap-1.5 xl:grid-cols-1">
      {(quotes ?? ["XAU/USD", "EUR/USD", "USD/JPY", "GBP/USD"].map(symbol => ({ symbol, last: null, change: null, changePct: null, high: null, low: null, time: null }))).map(q => {
        const on = q.symbol === chartSymbol;
        return <button key={q.symbol} onClick={() => open(q.symbol)} aria-pressed={on}
          className={`rounded-xl border px-3 py-2 text-left transition ${on ? "border-violet-400 bg-violet-600/25" : "border-white/5 bg-black/20 hover:border-violet-400/40"}`}>
          <span className="flex items-baseline justify-between gap-2">
            <span className="text-sm font-semibold text-white">{mt5Name(q.symbol)}</span>
            <span className={`text-[11px] tabular-nums ${tone(q.change)}`}>{q.changePct == null ? "" : `${q.changePct > 0 ? "+" : ""}${q.changePct.toFixed(2).replace(".", ",")} %`}</span>
          </span>
          <span className="mt-0.5 flex items-baseline justify-between gap-2">
            <span className="truncate text-[10px] text-violet-200/50">{names[q.symbol]}</span>
            <span className="text-sm font-semibold tabular-nums text-white">{px(q.last, q.symbol)}</span>
          </span>
          <span className="mt-0.5 hidden justify-between text-[10px] tabular-nums text-violet-200/50 sm:flex"><span>B {px(q.low, q.symbol)}</span><span>H {px(q.high, q.symbol)}</span></span>
        </button>;
      })}
    </div>
    <p className="mt-2 text-[10px] text-violet-200/40">Prix M15 du dernier passage du bot · variation et B/H depuis minuit (Paris).</p>
  </Panel>;
}

/* ───────────── Ligne de compte ───────────── */

export function AccountLine({ compact = false }: { compact?: boolean }) {
  const a = useAccountLine();
  if (!a) return null;
  const items: [string, string][] = [["Solde", amount(a.balance)], ["Fonds propres", amount(a.equity)], ["Marge", amount(a.margin)], ["Marge libre", amount(a.free)], ["Niveau de marge", a.level == null ? "—" : `${amount(a.level)} %`]];
  if (compact) return <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-violet-500/15 pt-2 text-xs text-violet-100/70">
    {items.map(([k, v]) => <span key={k}>{k} : <b className="font-semibold tabular-nums text-white">{v}</b></span>)}
    <span className={`ml-auto font-semibold tabular-nums ${tone(a.profit)}`}>{a.profit >= 0 ? "+" : ""}{amount(a.profit)} EUR</span>
  </div>;
  return <Panel title="Compte" icon={Wallet}>
    {items.map(([k, v]) => <div key={k} className="flex items-center justify-between border-b border-white/5 py-1.5 text-sm last:border-0"><span className="text-violet-100/70">{k}</span><span className="font-semibold tabular-nums text-white">{v} {k === "Niveau de marge" ? "" : "EUR"}</span></div>)}
    <p className="mt-2 text-[11px] text-violet-200/50">Comme dans MT5. Fonds propres = solde + profit des positions ouvertes. PAPER, aucun ordre réel.</p>
  </Panel>;
}

/* ───────────── Boîte à outils ───────────── */

const TH = "px-2 py-1.5 text-left font-medium";
const TD = "px-2 py-1.5 tabular-nums";

function TradeTab({ withAccount }: { withAccount: boolean }) {
  const { gold } = useCloud();
  const positions = gold?.positions ?? [];
  const [openId, setOpenId] = useState<string | null>(null);
  if (!gold) return <p className="text-sm text-violet-100/60">Chargement…</p>;
  if (!positions.length) return <><Empty icon={Layers} title="Aucune position ouverte" text="Le bot surveille le marché et attend un signal conforme à la stratégie." />{withAccount && <AccountLine compact />}</>;
  return <>
    {/* PC : tableau aux colonnes MT5 */}
    <div className="hidden overflow-x-auto lg:block">
      <table className="w-full text-xs">
        <thead className="text-[11px] uppercase tracking-wide text-violet-300/70"><tr>
          <th className={TH}>Symbole</th><th className={TH}>Heure</th><th className={TH}>Type</th><th className={`${TH} text-right`}>Volume</th><th className={`${TH} text-right`}>Prix</th><th className={`${TH} text-right`}>S/L</th><th className={`${TH} text-right`}>T/P</th><th className={`${TH} text-right`}>Prix actuel</th><th className={`${TH} text-right`}>Profit</th>
        </tr></thead>
        <tbody>{positions.map(p => { const v = viewOf(gold, p), f = floating(gold, p); return <tr key={p.id} className="border-t border-white/5 text-violet-50">
          <td className={`${TD} font-semibold text-white`}>{mt5Name(v.symbol)}</td><td className={TD}>{short(p.entryTime)}</td>
          <td className={`${TD} font-semibold ${p.side === 1 ? "text-emerald-300" : "text-rose-300"}`}>{p.side === 1 ? "buy" : "sell"}</td>
          <td className={`${TD} text-right`}>{p.lots.toFixed(2)}</td><td className={`${TD} text-right`}>{px(p.entry, v.symbol)}</td>
          <td className={`${TD} text-right text-rose-300`}>{px(p.sl, v.symbol)}</td><td className={`${TD} text-right text-emerald-300`}>{px(p.tp, v.symbol)}</td>
          <td className={`${TD} text-right`}>{px(v.last, v.symbol)}</td><td className={`${TD} text-right font-semibold ${tone(f)}`}>{amount(f)}</td>
        </tr>; })}</tbody>
      </table>
    </div>
    {/* iPhone : liste compacte comme l'appli MT5 (toucher = détail) */}
    <ul className="divide-y divide-white/5 lg:hidden">{positions.map(p => {
      const v = viewOf(gold, p), f = floating(gold, p), on = openId === p.id;
      return <li key={p.id}>
        <button onClick={() => setOpenId(on ? null : p.id)} className="flex w-full items-center justify-between gap-3 py-2.5 text-left">
          <span className="min-w-0">
            <span className="block text-sm text-white"><b>{mt5Name(v.symbol)}</b>, <span className={p.side === 1 ? "text-emerald-300" : "text-rose-300"}>{p.side === 1 ? "buy" : "sell"} {p.lots.toFixed(2)}</span></span>
            <span className="block text-xs tabular-nums text-violet-200/60">{px(p.entry, v.symbol)} → {px(v.last, v.symbol)}</span>
          </span>
          <span className="flex items-center gap-1"><span className={`text-sm font-semibold tabular-nums ${tone(f)}`}>{amount(f)}</span><ChevronDown size={14} className={`text-violet-300/60 transition ${on ? "rotate-180" : ""}`} /></span>
        </button>
        {on && <div className="grid grid-cols-2 gap-x-4 gap-y-1 pb-3 text-xs text-violet-100/70">
          <span>S/L <b className="float-right tabular-nums text-rose-300">{px(p.sl, v.symbol)}</b></span><span>T/P <b className="float-right tabular-nums text-emerald-300">{px(p.tp, v.symbol)}</b></span>
          <span>Ouverture <b className="float-right text-white">{short(p.entryTime)}</b></span><span>Risque <b className="float-right text-white">{money(p.riskEUR)}</b></span>
          <span>Marge <b className="float-right text-white">{money(p.marginEUR)}</b></span><span>Durée <b className="float-right text-white">{p.barsHeld}/{v.expiry} M15</b></span>
        </div>}
      </li>;
    })}</ul>
    {withAccount && <div className="mt-2"><AccountLine compact /></div>}
  </>;
}

function HistoryTab() {
  const { gold } = useCloud();
  const [limit, setLimit] = useState(30);
  if (!gold) return <p className="text-sm text-violet-100/60">Chargement…</p>;
  const all = [...gold.trades].reverse(), trades = all.slice(0, limit);
  const profit = gold.trades.reduce((s, t) => s + t.pnlEUR, 0);
  if (!all.length) return <Empty icon={History} title="Aucun trade clôturé" text="Les trades fermés apparaîtront ici, comme dans l’onglet Historique de MT5." />;
  return <>
    <div className="hidden overflow-x-auto lg:block">
      <table className="w-full text-xs">
        <thead className="text-[11px] uppercase tracking-wide text-violet-300/70"><tr>
          <th className={TH}>Ouverture</th><th className={TH}>Symbole</th><th className={TH}>Type</th><th className={`${TH} text-right`}>Volume</th><th className={`${TH} text-right`}>Prix</th><th className={`${TH} text-right`}>S/L</th><th className={`${TH} text-right`}>T/P</th><th className={TH}>Clôture</th><th className={`${TH} text-right`}>Prix</th><th className={TH}>Raison</th><th className={`${TH} text-right`}>Profit</th>
        </tr></thead>
        <tbody>{trades.map(t => { const s = symbolOfTrade(gold, t); return <tr key={t.id} className="border-t border-white/5 text-violet-50">
          <td className={TD}>{short(t.entryTime)}</td><td className={`${TD} font-semibold text-white`}>{mt5Name(s)}</td>
          <td className={`${TD} font-semibold ${t.side === 1 ? "text-emerald-300" : "text-rose-300"}`}>{t.side === 1 ? "buy" : "sell"}</td>
          <td className={`${TD} text-right`}>{t.lots.toFixed(2)}</td><td className={`${TD} text-right`}>{px(t.entry, s)}</td><td className={`${TD} text-right text-rose-300`}>{px(t.sl, s)}</td><td className={`${TD} text-right text-emerald-300`}>{px(t.tp, s)}</td>
          <td className={TD}>{short(t.exitTime)}</td><td className={`${TD} text-right`}>{px(t.exit, s)}</td><td className={`${TD} text-violet-200/70`}>{exitLabels[t.reason]}</td>
          <td className={`${TD} text-right font-semibold ${tone(t.pnlEUR)}`}>{amount(t.pnlEUR)}</td>
        </tr>; })}</tbody>
      </table>
    </div>
    <ul className="divide-y divide-white/5 lg:hidden">{trades.map(t => { const s = symbolOfTrade(gold, t); return <li key={t.id} className="flex items-center justify-between gap-3 py-2.5">
      <span className="min-w-0">
        <span className="block text-sm text-white"><b>{mt5Name(s)}</b>, <span className={t.side === 1 ? "text-emerald-300" : "text-rose-300"}>{t.side === 1 ? "buy" : "sell"} {t.lots.toFixed(2)}</span></span>
        <span className="block truncate text-xs tabular-nums text-violet-200/60">{px(t.entry, s)} → {px(t.exit, s)} · {short(t.exitTime)} · {exitLabels[t.reason]}</span>
      </span>
      <span className={`shrink-0 text-sm font-semibold tabular-nums ${tone(t.pnlEUR)}`}>{amount(t.pnlEUR)}</span>
    </li>; })}</ul>
    {all.length > limit && <button onClick={() => setLimit(limit + 50)} className="mt-2 text-xs text-violet-300 hover:text-white">Afficher plus ({all.length - limit} restants)</button>}
    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 border-t border-violet-500/15 pt-2 text-xs text-violet-100/70">
      <span>Profit : <b className={`tabular-nums ${tone(profit)}`}>{amount(profit)}</b></span><span>Dépôt : <b className="tabular-nums text-white">{amount(gold.account.initialCapital)}</b></span><span>Solde : <b className="tabular-nums text-white">{amount(gold.balance)}</b></span><span>Trades : <b className="text-white">{all.length}</b></span>
    </div>
  </>;
}

type JournalPayload = { direction?: string; side?: number; entry?: number; exit?: number; lots?: number; pnlEUR?: number; decision?: string; reasons?: string[] };
const EVENTS: Record<string, string> = { SIGNAL: "Signal", POSITION_OPENED: "Position ouverte", POSITION_CLOSED: "Position clôturée", ENTRY_CANCELLED: "Entrée annulée" };

function JournalTab() {
  const { journal } = useCloud();
  if (!journal.length) return <Empty icon={ScrollText} title="Journal vide" text="Les signaux, ouvertures et clôtures s’afficheront ici." />;
  return <ol className="max-h-96 divide-y divide-white/5 overflow-y-auto font-mono text-[11px]">{journal.slice(0, 200).map(item => {
    const p = item.payload as JournalPayload;
    return <li key={item.event_id} className="flex gap-3 py-1.5 text-violet-100/80">
      <span className="shrink-0 text-violet-300/60">{dateTime(item.occurred_at)}</span>
      <span className="min-w-0">{EVENTS[item.event_type] ?? item.event_type}{p.direction ? ` ${p.direction}` : p.side ? ` ${p.side === 1 ? "buy" : "sell"}` : ""}{p.lots != null ? ` ${p.lots}` : ""}{p.entry != null ? ` à ${p.entry}` : ""}{p.exit != null ? ` → ${p.exit}` : ""}{p.decision ? ` · ${p.decision}` : ""}{p.pnlEUR != null ? ` · ${p.pnlEUR >= 0 ? "+" : ""}${p.pnlEUR.toFixed(2)} EUR` : ""}{p.reasons?.length ? ` · ${p.reasons.join(" ")}` : ""}</span>
    </li>;
  })}</ol>;
}

/** Boîte à outils façon MT5 : onglets Trade / Historique / Journal du compte affiché. */
export function Toolbox({ withAccount = true }: { withAccount?: boolean }) {
  const { gold } = useCloud();
  const [tab, setTab] = useState<"trade" | "history" | "journal">("trade");
  const tabs: [typeof tab, string][] = [["trade", `Trade${gold?.positions.length ? ` (${gold.positions.length})` : ""}`], ["history", "Historique"], ["journal", "Journal"]];
  return <section className="rounded-2xl border border-violet-500/15 bg-[#15102a]/90 p-4">
    <div role="tablist" aria-label="Boîte à outils" className="mb-3 flex gap-1 border-b border-violet-500/15">
      {tabs.map(([k, label]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
        className={`-mb-px min-h-10 border-b-2 px-3 text-sm font-medium transition ${tab === k ? "border-violet-400 text-white" : "border-transparent text-violet-200/60 hover:text-white"}`}>{label}</button>)}
    </div>
    {tab === "trade" ? <TradeTab withAccount={withAccount} /> : tab === "history" ? <HistoryTab /> : <JournalTab />}
  </section>;
}
