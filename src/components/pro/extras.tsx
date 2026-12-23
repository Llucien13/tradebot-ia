import type { ReactNode } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { IChartApi, ISeriesApi, UTCTimestamp } from "lightweight-charts";
import { BarChart3, Bell, BellOff, BellRing, ChevronDown, FlaskConical, Layers, Download, Flag, LineChart, Printer } from "lucide-react";
import { useCloud } from "@/lib/pro/cloud-context";
import { toParisChartTime } from "@/lib/pro/candles";
import { dateTime, exitLabels, money, parisDay, pct, price } from "@/lib/pro/metrics";
import { cloudPushCommand, readCloudPushHistory, type CloudPushHistoryItem } from "@/lib/cloud-paper-api";
import { navOf, OVERVIEW_NAV, slotFor, tierOfSlot, type NavKey } from "@/lib/pro/nav";
import { useOverview } from "@/lib/pro/use-overview";
import { EXPECTED, VERDICT_DOT, verdictOf, worstVerdict, type Verdict } from "@/lib/pro/expectations";
import type { ViewSlot } from "@/lib/pro/combo";
import { SizePicker } from "./widgets";
import { currentSubscription, disablePush, enablePush, pushSupport } from "@/lib/pro/push";
import type { GoldM15State } from "@/lib/paper/gold-m15-model";
import { Panel, Pill } from "./ui";
import { FTMO_RULES, ftmoChallenge } from "@/lib/pro/ftmo";

export { FTMO_RULES, ftmoChallenge };

// Fonctions ajoutées le 04/12/2026 : notifications, suivi du challenge FTMO, courbe du capital, export.
// PAPER uniquement, LIVE OFF : tout est calculé à partir de l'état réel du compte virtuel.

/* ───────────── Notifications ───────────── */

type PushState = "loading" | "on" | "off" | "denied" | "ios-install" | "unsupported";

function usePushState() {
  const [state, setState] = useState<PushState>("loading");
  const refresh = async () => {
    const support = pushSupport();
    if (support !== "ok") { setState(support); return; }
    if (Notification.permission === "denied") { setState("denied"); return; }
    setState((await currentSubscription().catch(() => null)) ? "on" : "off");
  };
  useEffect(() => { void refresh(); }, []);
  return { state, refresh };
}

export function NotificationsPanel() {
  const { session } = useCloud();
  const { state, refresh } = usePushState();
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState("");
  const act = async (fn: () => Promise<string>) => {
    if (!session) return;
    setBusy(true); setInfo("");
    try { setInfo(await fn()); } catch (error) { setInfo(error instanceof Error ? error.message : "Action impossible."); }
    finally { setBusy(false); void refresh(); }
  };
  return <Panel title="Notifications" icon={Bell}>
    <p className="text-sm text-violet-100/70">Une alerte à chaque ouverture et clôture de position, le résumé du jour vers 23 h, et une alerte si le bot s’arrête pendant les heures de marché.</p>
    <div className="mt-3 flex flex-wrap items-center gap-2">
      {state === "on" && <Pill tone="green"><BellRing size={12} />Activées sur cet appareil</Pill>}
      {state === "off" && <Pill tone="gray"><BellOff size={12} />Désactivées sur cet appareil</Pill>}
      {state === "denied" && <Pill tone="red">Refusées dans les réglages</Pill>}
    </div>
    {state === "ios-install" && <p className="mt-3 rounded-xl bg-amber-400/10 p-3 text-sm text-amber-100">Sur iPhone, ouvrez l’application depuis son icône sur l’écran d’accueil, puis revenez ici pour activer les notifications.</p>}
    {state === "unsupported" && <p className="mt-3 text-sm text-amber-100">Ce navigateur ne prend pas en charge les notifications.</p>}
    {state === "denied" && <p className="mt-3 text-sm text-violet-100/70">Autorisez-les dans Réglages → Notifications → TradeBot IA (iPhone) ou dans les paramètres du site (PC), puis revenez ici.</p>}
    <div className="mt-4 flex flex-wrap gap-2">
      {state === "off" && <button disabled={busy} onClick={() => void act(async () => { const r = await enablePush(session!); return r.sent ? "Notifications activées : une notification de bienvenue vient d’être envoyée." : "Notifications activées."; })}
        className="flex min-h-11 items-center gap-2 rounded-xl bg-violet-600 px-5 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-50"><Bell size={16} />Activer les notifications</button>}
      {state === "on" && <>
        <button disabled={busy} onClick={() => void act(async () => { const r = await cloudPushCommand(session!, { action: "test" }); return r.ok ? "Notification de test envoyée." : "Aucun appareil n’a reçu le test : désactivez puis réactivez."; })}
          className="min-h-11 rounded-xl bg-violet-600 px-5 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-50">Envoyer un test</button>
        <button disabled={busy} onClick={() => void act(async () => { await disablePush(session!); return "Notifications désactivées sur cet appareil."; })}
          className="min-h-11 rounded-xl border border-violet-400/30 px-4 text-sm text-violet-100 hover:bg-white/5 disabled:opacity-50">Désactiver</button>
      </>}
    </div>
    {info && <p className="mt-3 text-xs text-violet-100/80" role="status">{info}</p>}
  </Panel>;
}

/** Bandeau discret sur l'Accueil tant que les notifications ne sont pas activées sur l'appareil. */
export function NotificationsBanner() {
  const { state } = usePushState();
  if (state !== "off") return null;
  return <a href="/parametres" className="flex items-center justify-between gap-3 rounded-2xl border border-violet-500/30 bg-violet-600/15 px-4 py-3 text-sm text-violet-50">
    <span className="flex items-center gap-2"><Bell size={16} className="text-violet-300" />Activez les notifications pour être prévenu de chaque trade.</span>
    <span className="shrink-0 font-semibold text-violet-200">Activer ›</span>
  </a>;
}

/* ───────────── Challenge FTMO (2-Step, phase 1) ───────────── */

function Bar({ value, max, tone }: { value: number; max: number; tone: "up" | "down" }) {
  const ratio = Math.max(0, Math.min(1, max > 0 ? value / max : 0));
  const color = tone === "up" ? "bg-emerald-500" : ratio > 0.8 ? "bg-rose-500" : ratio > 0.5 ? "bg-amber-400" : "bg-violet-400";
  return <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-white/10"><div className={`h-full rounded-full ${color}`} style={{ width: `${ratio * 100}%` }} /></div>;
}

export function FtmoChallenge() {
  const { gold } = useCloud();
  const c = useMemo(() => gold ? ftmoChallenge(gold) : null, [gold]);
  return <Panel title="Challenge FTMO (simulation)" icon={Flag} action={c && <Pill tone={c.breached ? "red" : c.passed ? "green" : "violet"}>{c.breached ? "Limite dépassée" : c.passed ? "Objectif atteint" : "En cours"}</Pill>}>
    {!c ? <p className="text-sm text-violet-100/60">Créez le compte PAPER pour suivre le challenge.</p> : <div className="space-y-3.5 text-sm">
      <div>
        <div className="flex justify-between"><span className="text-violet-100/80">Objectif +{FTMO_RULES.profitTargetPct} %</span><span className="tabular-nums text-white">{money(Math.max(0, c.profit))} / {money(c.target)}</span></div>
        <Bar value={c.profit} max={c.target} tone="up" />
      </div>
      <div>
        <div className="flex justify-between"><span className="text-violet-100/80">Perte du jour (max {FTMO_RULES.maxDailyLossPct} %)</span><span className="tabular-nums text-white">{money(c.dailyLoss)} / {money(c.dailyLimit)}</span></div>
        <Bar value={c.dailyLoss} max={c.dailyLimit} tone="down" />
      </div>
      <div>
        <div className="flex justify-between"><span className="text-violet-100/80">Perte totale (max {FTMO_RULES.maxLossPct} %)</span><span className="tabular-nums text-white">{money(c.totalLoss)} / {money(c.totalLimit)}</span></div>
        <Bar value={c.totalLoss} max={c.totalLimit} tone="down" />
      </div>
      <div className="flex justify-between border-t border-white/5 pt-2.5"><span className="text-violet-100/80">Jours de trading (min {FTMO_RULES.minTradingDays})</span><span className="tabular-nums text-white">{c.days}</span></div>
      <p className="text-[11px] leading-snug text-violet-200/50">Règles FTMO 2-Step phase 1 en euros, journées en heure de Paris (minuit CET, comme FTMO). Limite dépassée : le moteur se met en pause automatiquement. Objectif atteint : notification, le compte continue. Simulation sans lien avec un compte FTMO réel.</p>
    </div>}
  </Panel>;
}

/* ───────────── Courbe du capital ───────────── */

export function EquityChart({ height = 220 }: { height?: number }) {
  const { gold } = useCloud();
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const series = useRef<ISeriesApi<"Area"> | null>(null);

  const data = useMemo(() => {
    const byTime = new Map<number, number>();
    for (const p of gold?.equity ?? []) byTime.set(toParisChartTime(Math.floor(p.time / 1000)), p.equity);
    return [...byTime.entries()].sort((a, b) => a[0] - b[0]).map(([time, value]) => ({ time: time as UTCTimestamp, value }));
  }, [gold?.equity]);

  const [ready, setReady] = useState(0);
  useEffect(() => {
    // Bibliothèque du graphique chargée à la demande (23/12/2026) : elle ne pèse plus sur l'ouverture de l'accueil.
    let instance: IChartApi | null = null, dead = false;
    void import("lightweight-charts").then(({ AreaSeries, ColorType, createChart }) => {
    if (dead || !box.current) return;
    instance = createChart(box.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: "#b8aedc", fontSize: 11, attributionLogo: false },
      grid: { vertLines: { visible: false }, horzLines: { color: "rgba(139,92,246,0.07)" } },
      rightPriceScale: { borderColor: "rgba(139,92,246,0.2)" },
      timeScale: { borderColor: "rgba(139,92,246,0.2)", timeVisible: true, secondsVisible: false },
      handleScroll: false, handleScale: false,
    });
    series.current = instance.addSeries(AreaSeries, { lineColor: "#a78bfa", topColor: "rgba(139,92,246,0.35)", bottomColor: "rgba(139,92,246,0.02)", lineWidth: 2, priceLineVisible: false });
    chart.current = instance;
    setReady(n => n + 1);
    });
    return () => { dead = true; instance?.remove(); chart.current = null; series.current = null; };
  }, []);

  useEffect(() => {
    const s = series.current;
    if (!s || !gold) return;
    s.setData(data);
    s.priceScale().applyOptions({ autoScale: true });
    const lines = [s.createPriceLine({ price: gold.account.initialCapital, color: "rgba(233,229,255,0.45)", lineWidth: 1, lineStyle: 1, axisLabelVisible: false, title: "Départ" })];
    chart.current?.timeScale().fitContent();
    return () => { for (const l of lines) s.removePriceLine(l); };
  }, [data, gold, ready]);

  const last = data[data.length - 1]?.value;
  const peak = data.reduce((m, p) => Math.max(m, p.value), gold?.account.initialCapital ?? 0);
  const dd = last != null && peak > 0 ? (peak - last) / peak * 100 : 0;
  return <Panel title="Courbe du capital" icon={LineChart} action={<span className="text-xs text-violet-200/70">Drawdown actuel <b className={dd > 0 ? "text-rose-300" : "text-white"}>{pct(dd)}</b></span>}>
    <div ref={box} style={{ height }} className="w-full" />
    {data.length < 2 && <p className="mt-2 text-xs text-violet-200/60">La courbe se dessine au fil des cycles (un point toutes les 15 min environ).</p>}
  </Panel>;
}

/* ───────────── Export ───────────── */

const csvCell = (value: unknown) => {
  const text = value == null ? "" : String(value);
  return /[";\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};
const num = (value: number, digits = 2) => value.toFixed(digits).replace(".", ",");

export function tradesCsv(state: GoldM15State) {
  const header = ["Ouverture (Paris)", "Clôture (Paris)", "Sens", "Lots", "Entrée", "Sortie", "SL", "TP", "Motif", "R", "Résultat EUR"];
  const rows = state.trades.map(t => [dateTime(t.entryTime), dateTime(t.exitTime), t.side === 1 ? "BUY" : "SELL", num(t.lots), num(t.entry), num(t.exit), num(t.sl), num(t.tp), exitLabels[t.reason], num(t.r), num(t.pnlEUR)]);
  // Point-virgule et BOM UTF-8 : ouverture directe dans Excel en français.
  return "﻿" + [header, ...rows].map(r => r.map(csvCell).join(";")).join("\r\n");
}

export function ExportPanel() {
  const { gold } = useCloud();
  const download = () => {
    if (!gold) return;
    const blob = new Blob([tradesCsv(gold)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `TradeBot-trades-${parisDay(Date.now()).key}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
  return <Panel title="Exporter" icon={Download}>
    <p className="text-sm text-violet-100/70">Tous les trades clôturés ({gold?.trades.length ?? 0}) en fichier Excel (CSV), ou la page en PDF via l’impression.</p>
    <div className="mt-4 flex flex-wrap gap-2">
      <button disabled={!gold?.trades.length} onClick={download} className="flex min-h-11 items-center gap-2 rounded-xl bg-violet-600 px-5 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-40"><Download size={16} />Excel (CSV)</button>
      <button onClick={() => window.print()} className="flex min-h-11 items-center gap-2 rounded-xl border border-violet-400/30 px-4 text-sm text-violet-100 hover:bg-white/5"><Printer size={16} />PDF / Imprimer</button>
    </div>
    {gold?.trades.length ? <p className="mt-2 text-[11px] text-violet-200/50">Dernier trade : {dateTime(gold.trades[gold.trades.length - 1].exitTime)} · {price(gold.trades[gold.trades.length - 1].exit)}</p> : null}
  </Panel>;
}

/* ───────────── Bilan par stratégie ───────────── */

const signed = (v: number) => { const r = Math.round(v); return r === 0 ? "0 €" : `${r > 0 ? "+" : "−"}${new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(Math.abs(r))} €`; };
/** Montant sans symbole (tableau compact sur iPhone). */
const amount = (v: number) => { const r = Math.round(v); return r === 0 ? "0" : `${r > 0 ? "+" : "−"}${new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(Math.abs(r))}`; };
const tone = (v: number) => v > 0 ? "text-emerald-400" : v < 0 ? "text-rose-400" : "text-violet-200/60";

/** Tableau simple : une ligne par stratégie (aujourd'hui, semaine, total, gagnés / perdus), taille de compte au choix. */
type Sums = { today: number; week: number; total: number; wins: number; losses: number; open: number };
const ZERO: Sums = { today: 0, week: 0, total: 0, wins: 0, losses: 0, open: 0 };
const addRows = (rows: Sums[]): Sums => rows.reduce((s, r) => ({ today: s.today + r.today, week: s.week + r.week, total: s.total + r.total, wins: s.wins + r.wins, losses: s.losses + r.losses, open: s.open + r.open }), ZERO);
const RANGE_KEYS = ["range-usdjpy", "range-gbpusd", "range-eurusd"];

/** Accueil : bilan par stratégie. Toucher une ligne affiche ce compte juste en dessous. */
/** Descend jusqu’au détail du compte s’il n’est pas visible (iPhone). */
function scrollToDetail() {
  requestAnimationFrame(() => { const el = document.getElementById("detail"); if (el && el.getBoundingClientRect().top > window.innerHeight - 80) el.scrollIntoView({ behavior: "smooth", block: "start" }); });
}

/** Toutes les positions ouvertes en ce moment, tous marchés, pour la taille de compte choisie. */
export function OpenNow() {
  const { slot, setSlot } = useCloud();
  const { data } = useOverview();
  const tier = tierOfSlot(slot);
  const list = data?.tiers.find(t => t.tier === tier)?.positions ?? [];
  if (!data) return null;
  const digits = (symbol: string) => symbol.includes("JPY") ? 3 : symbol.startsWith("XAU") ? 2 : 5;
  return <Panel title={`Ouvert maintenant (${list.length})`} icon={Layers}>
    {!list.length ? <p className="text-sm text-violet-100/60">Aucune position ouverte. Le bot surveille les marchés.</p> :
      <ul className="divide-y divide-white/5">{list.map(p => {
        const label = p.key.startsWith("range-") ? `Range ${p.symbol}` : p.label;
        return <li key={`${p.slot}-${p.entryTime}`}>
          <button onClick={() => { setSlot(p.slot as ViewSlot); scrollToDetail(); }} className="flex min-h-12 w-full items-center justify-between gap-3 py-2 text-left hover:bg-white/[0.03]">
            <span className="min-w-0">
              <span className="flex items-center gap-1.5 text-sm font-medium text-white">{label}<Pill tone={p.side === 1 ? "green" : "red"}>{p.side === 1 ? "BUY" : "SELL"}</Pill></span>
              <span className="block text-[11px] text-violet-200/60 tabular-nums">{p.symbol} · entrée {p.entry.toFixed(digits(p.symbol)).replace(".", ",")} · {dateTime(p.entryTime)}</span>
            </span>
            <span className={`shrink-0 text-sm font-semibold tabular-nums ${p.floating == null ? "text-violet-100/60" : p.floating >= 0 ? "text-emerald-400" : "text-rose-400"}`}>{p.floating == null ? "—" : money(p.floating, true)}</span>
          </button>
        </li>;
      })}</ul>}
    <p className="mt-2 text-[11px] text-violet-200/50">Comptes {tier / 1000}k · gain ou perte en cours estimé au dernier passage du bot, hors frais. Touchez une ligne pour son détail.</p>
  </Panel>;
}

/** « Est-ce normal ? » : résultats PAPER comparés aux tests, stratégie par stratégie. */
export function TestComparison() {
  const { slot } = useCloud();
  const { data } = useOverview();
  const tier = tierOfSlot(slot);
  const rows = (data?.tiers.find(t => t.tier === tier)?.rows ?? []).filter(r => r.configured && EXPECTED[r.key] && r.key !== "gold-m15-075");
  const NAMES: Record<string, string> = { "gold-m15": "Or M15", "gold-h1": "Or H1", "eurusd-h4": "EUR/USD H4", "range-usdjpy": "Range USD/JPY", "range-gbpusd": "Range GBP/USD", "range-eurusd": "Range EUR/USD" };
  const label = (key: string, short: string) => NAMES[key] ?? short;
  return <Panel title="Comparaison avec les tests" icon={FlaskConical}>
    {!data ? <p className="text-sm text-violet-100/60">Chargement…</p> : <ul className="space-y-2.5">{rows.map(r => {
      const v = verdictOf(r)!, x = EXPECTED[r.key], n = r.wins + r.losses;
      return <li key={r.key} className="rounded-xl border border-white/5 bg-black/20 p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-2 text-sm font-medium text-white"><span className={`h-2.5 w-2.5 rounded-full ${VERDICT_DOT[v.level]}`} />{label(r.key, r.short)}</span>
          <span className="text-xs font-semibold text-violet-100/80">{v.short}</span>
        </div>
        <p className="mt-1 text-xs text-violet-100/70">{v.text}</p>
        <p className="mt-1 text-[11px] text-violet-200/50 tabular-nums">PAPER : {n} trade{n > 1 ? "s" : ""}{n ? ` · ${Math.round(r.wins / n * 100)} % gagnés` : ""} · série en cours {r.streak} · pire série {r.maxStreak} — Tests : {x.winRate.toFixed(0)} % gagnés · pire série {x.maxStreak} · ~{String(x.perWeek).replace(".", ",")} trades/sem.</p>
      </li>;
    })}</ul>}
    <p className="mt-3 text-[11px] text-violet-200/50">Tests : replay du moteur actuel sur les exports FTMO du 01/02/2024 au 26/11/2026, coûts inclus. Une série de pertes plus longue que la pire des tests ou un taux de réussite nettement plus bas (après une vingtaine de trades) mérite qu’on regarde ; le reste fait partie du fonctionnement normal.</p>
  </Panel>;
}

/** Voyant de santé du bot (en-tête) : vert si le dernier passage date de moins de 35 min. */
export function BotHealth() {
  const { data } = useOverview();
  const last = data?.lastCycle ? Date.parse(data.lastCycle) : null;
  const age = last == null ? null : Math.max(0, Math.round(((data?.at ?? Date.now()) - last) / 60000));
  const ok = age != null && age <= 35;
  return <span title={age == null ? "Dernier passage inconnu" : `Dernier passage du bot il y a ${age} min`}
    className={`flex min-h-10 items-center gap-1.5 rounded-xl border px-2.5 text-xs ${ok ? "border-emerald-400/30 text-emerald-300" : age == null ? "border-violet-500/20 text-violet-200/60" : "border-rose-400/40 bg-rose-500/10 text-rose-200"}`}>
    <span className={`h-2 w-2 rounded-full ${ok ? "bg-emerald-400" : age == null ? "bg-violet-300/40" : "animate-pulse bg-rose-500"}`} />
    <span>{age == null ? "Bot …" : ok ? "Bot actif" : "Bot arrêté ?"}</span>
  </span>;
}

export function StrategyOverview() {
  const { slot, setSlot } = useCloud();
  const { data: payload, error } = useOverview();
  const data = payload?.tiers;
  const nav = navOf(slot), tier = tierOfSlot(slot);
  const [rangeOpen, setRangeOpen] = useState(nav?.def.key === "range");
  const o = data?.find(x => x.tier === tier);
  const byKey = new Map((o?.rows ?? []).filter(r => r.configured).map(r => [r.key, r]));
  const pick = (key: NavKey, index = 0) => { setSlot(slotFor(key, tier, index)); scrollToDetail(); };
  const Line = ({ label, r, on = false, bold = false, sub = false, onPick, extra, verdict }: { label: string; r: Sums; on?: boolean; bold?: boolean; sub?: boolean; onPick?: () => void; extra?: ReactNode; verdict?: Verdict | null }) =>
    <tr onClick={onPick} onKeyDown={e => { if (onPick && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); onPick(); } }} tabIndex={onPick ? 0 : undefined} role={onPick ? "button" : undefined} aria-pressed={onPick ? on : undefined}
      className={`border-t border-violet-500/10 ${bold ? "font-semibold" : ""} ${onPick ? "cursor-pointer hover:bg-white/[0.03]" : ""} ${on ? "bg-violet-600/20" : ""}`}>
      <td className={`py-2 pr-2 text-left text-white ${sub ? "pl-4 text-violet-100/80" : "pl-1"}`}>
        <span className="flex items-center gap-1 whitespace-nowrap">{on && <span className="h-3.5 w-0.5 rounded bg-violet-400" />}{extra}{verdict && <span className={`h-2 w-2 shrink-0 rounded-full ${VERDICT_DOT[verdict.level]}`} title={verdict.text} aria-label={verdict.short} />}{label}{r.open > 0 && <span className="ml-1 text-[10px] text-sky-300" title="positions ouvertes">● {r.open}</span>}</span>
      </td>
      <td className={`py-2 px-1 text-right whitespace-nowrap tabular-nums ${tone(r.today)}`}>{amount(r.today)}</td>
      <td className={`py-2 px-1 text-right whitespace-nowrap tabular-nums ${tone(r.week)}`}>{amount(r.week)}</td>
      <td className={`py-2 px-1 text-right whitespace-nowrap tabular-nums ${tone(r.total)}`}>{amount(r.total)}</td>
      <td className="py-2 pl-1 pr-1 text-right whitespace-nowrap tabular-nums text-violet-100/80">{r.wins}✅ {r.losses}❌</td>
    </tr>;
  const simple = (key: string, label: string) => { const r = byKey.get(key); if (!r) return null; const [k] = OVERVIEW_NAV[key]; return <Line key={key} label={label} r={r} on={nav?.def.key === k} onPick={() => pick(k)} verdict={verdictOf(r)} />; };
  const ranges = RANGE_KEYS.map(k => byKey.get(k)).filter((r): r is NonNullable<typeof r> => !!r);
  const main = [byKey.get("gold-m15"), byKey.get("gold-h1"), byKey.get("eurusd-h4"), ...ranges].filter((r): r is NonNullable<typeof r> => !!r);
  const variants = byKey.has("mix");
  return <Panel title="Bilan par stratégie" icon={BarChart3} action={<SizePicker tier={tier} onPick={t => setSlot(nav ? slotFor(nav.def.key, t, nav.index) : slotFor("gold-m15", t))} />}>
    {error && <p className="text-sm text-rose-300">{error}</p>}
    {!error && !o && <p className="text-sm text-violet-100/60">Chargement…</p>}
    {o && <div className="-mx-1 overflow-x-auto px-1">
      <table className="w-full min-w-[330px] text-xs sm:text-sm">
        <thead><tr className="text-[11px] uppercase tracking-wide text-violet-300/70">
          <th className="pb-1 pl-1 text-left font-medium">Stratégie</th><th className="pb-1 text-right font-medium">Auj.</th><th className="pb-1 text-right font-medium">Semaine</th><th className="pb-1 text-right font-medium">Total</th><th className="pb-1 pr-1 text-right font-medium">Trades</th>
        </tr></thead>
        <tbody>
          {simple("gold-m15", "Or M15")}
          {simple("gold-h1", "Or H1")}
          {simple("eurusd-h4", "EUR/USD H4")}
          {ranges.length > 0 && <Line label="Range asiatique" r={addRows(ranges)} on={nav?.def.key === "range" && !rangeOpen}
            verdict={worstVerdict(ranges.map(verdictOf))} extra={<ChevronDown size={14} className={`text-violet-300 transition ${rangeOpen ? "" : "-rotate-90"}`} />}
            onPick={() => { if (!rangeOpen) pick("range", nav?.def.key === "range" ? nav.index : 0); setRangeOpen(!rangeOpen); }} />}
          {rangeOpen && RANGE_KEYS.map((k, i) => { const r = byKey.get(k); return r ? <Line key={k} sub label={["USD/JPY", "GBP/USD", "EUR/USD"][i]} r={r} verdict={verdictOf(r)} on={nav?.def.key === "range" && nav.index === i} onPick={() => pick("range", i)} /> : null; })}
          <Line label="Total" r={addRows(main)} bold />
          {variants && <tr><td colSpan={5} className="pt-4 pb-1 pl-1 text-[11px] uppercase tracking-wide text-violet-300/70">Compte FTMO (les 6 ensemble)</td></tr>}
          {simple("mix", "Tout-en-un")}
        </tbody>
      </table>
      <p className="mt-2 text-[11px] text-violet-200/50">Comptes {tier / 1000}k · montants en € · touchez une ligne pour voir son détail · gains et pertes réalisés · ● bleu = positions ouvertes · pastille = comparaison avec les tests (verte : normal, orange : à suivre, rouge : à surveiller, grise : trop tôt). PAPER.</p>
    </div>}
  </Panel>;
}

/* ───────────── Historique des notifications ───────────── */

const HISTORY_FILTERS: [string, (n: CloudPushHistoryItem) => boolean][] = [
  ["Tout", () => true],
  ["Trades", n => /Position/.test(n.title)],
  ["Résumés", n => /Résumé/.test(n.title)],
  ["Alertes", n => /FTMO|ne tourne plus/.test(n.title)],
];

export function NotificationHistory() {
  const { session } = useCloud();
  const [items, setItems] = useState<CloudPushHistoryItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState(0);
  const load = useCallback(async (more: boolean) => {
    if (!session) return;
    setLoading(true); setError("");
    try {
      const before = more ? items[items.length - 1]?.created_at : undefined;
      const next = await readCloudPushHistory(session, before, 100);
      setItems(prev => more ? [...prev, ...next] : next);
      setDone(next.length < 100);
    } catch (e) { setError(e instanceof Error ? e.message : "Historique indisponible."); }
    finally { setLoading(false); }
  }, [session, items]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void load(false); }, [session]);
  const shown = items.filter(HISTORY_FILTERS[filter][1]);
  const days = new Map<string, CloudPushHistoryItem[]>();
  for (const n of shown) { const k = new Date(n.created_at).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Paris" }); days.set(k, [...(days.get(k) ?? []), n]); }
  return <Panel title="Historique des notifications" icon={BellRing} action={<button disabled={loading} onClick={() => void load(false)} className="text-xs text-violet-300 hover:text-white disabled:opacity-50">Actualiser</button>}>
    <div className="-mx-1 mb-3 flex gap-1.5 overflow-x-auto px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {HISTORY_FILTERS.map(([label], i) => <button key={label} onClick={() => setFilter(i)}
        className={`min-h-9 shrink-0 rounded-full border px-3 text-xs ${i === filter ? "border-violet-400 bg-violet-600/40 text-white" : "border-violet-500/20 text-violet-100/70"}`}>{label}</button>)}
    </div>
    {error && <p className="text-sm text-rose-300">{error}</p>}
    {!error && !shown.length && <p className="text-sm text-violet-100/60">{loading ? "Chargement…" : "Aucune notification enregistrée pour l’instant (l’historique démarre le 07/12/2026 et garde 90 jours)."}</p>}
    <div className="space-y-4">
      {[...days].map(([day, list]) => <div key={day}>
        <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-violet-300/70">{day}</p>
        <ul className="space-y-1.5">
          {list.map(n => <li key={n.id} className="rounded-xl border border-violet-500/10 bg-[#15102a]/70 p-3">
            <div className="flex items-start justify-between gap-2">
              <p className="min-w-0 text-sm font-medium text-white">{n.title}</p>
              <span className="shrink-0 text-[11px] tabular-nums text-violet-200/50">{new Date(n.created_at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" })}</span>
            </div>
            <p className="mt-1 whitespace-pre-line break-words text-xs text-violet-100/70">{n.body}</p>
            {n.delivered === 0 && <p className="mt-1 text-[10px] text-amber-200/70">Non reçue (aucun appareil abonné à ce moment)</p>}
          </li>)}
        </ul>
      </div>)}
    </div>
    {items.length > 0 && !done && <button disabled={loading} onClick={() => void load(true)} className="mt-4 min-h-11 w-full rounded-xl border border-violet-400/30 text-sm text-violet-100 hover:bg-white/5 disabled:opacity-50">{loading ? "Chargement…" : "Voir plus"}</button>}
  </Panel>;
}

/* ───────────── Comptes d'essai « cassure du range asiatique » ───────────── */

const ASIA_REPLAY: Record<string, string> = {
  "asia-usdjpy": "USD/JPY",
  "asia-gbpusd": "GBP/USD",
  "asia-eurusd": "EUR/USD",
};

/** Remplace le graphique de l'or pour les comptes range asiatique. */
export function AsiaTrialPanel({ compact = false }: { compact?: boolean }) {
  const { gold, slot } = useCloud();
  const last = gold?.lastPrice;
  const market = ASIA_REPLAY[slot.slice(0, 11)] ?? "Forex";
  return <Panel title={`${market} · cassure du range asiatique (essai)`} icon={LineChart}>
    <div className="space-y-2 text-sm text-violet-100/80">
      <p>Le bot note le plus haut et le plus bas de la nuit (01:00–08:00 heure de Paris en hiver). Entre 08:00 et 10:00, à la première clôture M15 au-dessus du plus haut il achète, en dessous du plus bas il vend. Stop de l’autre côté du range, objectif 4R, une seule tentative par jour, sortie au plus tard 14 h après l’entrée.</p>
      {!compact && <p className="text-xs text-violet-200/60">Replay du moteur sur l’export FTMO, 20 000 € à 0,5 % : voir la page Stratégie. Environ 2 trades par semaine.</p>}
      <p className="text-xs text-violet-200/60">Dernier prix {market} : <b className="text-white">{last ? price(last.price) : "N/A"}</b>{last ? ` · ${dateTime(last.time)}` : ""}. Prix téléchargés en semaine de 08:00 à minuit pour rester dans le quota gratuit Twelve Data.</p>
    </div>
  </Panel>;
}

/* ───────────── Compte d'essai EUR/USD H4 ───────────── */

/** Remplace le graphique de l'or quand le compte d'essai EUR/USD est affiché. */
export function SwingTrialPanel({ compact = false }: { compact?: boolean }) {
  const { gold } = useCloud();
  const last = gold?.lastPrice;
  return <Panel title="EUR/USD · repli dans la tendance H4 (essai)" icon={LineChart}>
    <div className="space-y-2 text-sm text-violet-100/80">
      <p>Quand la tendance H4 est installée (moyenne 50 au-dessus ou en dessous de la moyenne 200), le bot attend que le prix revienne toucher la moyenne 20, puis entre dans le sens de la tendance. Quatre découpages H4 combinés (bougies commençant à 0, 1, 2 et 3 h). Stop 2,5 × ATR14 H4, objectif 3R, sortie après 20 bougies H4 au plus.</p>
      {!compact && <p className="text-xs text-violet-200/60">Replay du moteur sur l’EUR/USD FTMO, 20 000 € à 0,5 % : +904 € (2024), +1 544 € (2025), +1 136 € (2026, jusqu’au 25/11). Environ 2 à 3 trades par semaine.</p>}
      <p className="text-xs text-violet-200/60">Dernier prix EUR/USD : <b className="text-white">{last ? price(last.price) : "N/A"}</b>{last ? ` · ${dateTime(last.time)}` : ""}. Graphique non affiché pour rester dans le quota gratuit Twelve Data.</p>
    </div>
  </Panel>;
}
