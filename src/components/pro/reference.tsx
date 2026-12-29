import { useState } from "react";
import { manualTradeCommand } from "@/lib/cloud-paper-api";
import { useCloud } from "@/lib/pro/cloud-context";
import { Link } from "react-router-dom";
import { Activity, ChevronRight, Flag, History, Layers, ListChecks, Scale, Trophy } from "lucide-react";
import { verdictOf, type VerdictLevel } from "@/lib/pro/expectations";
import DIST from "@/lib/pro/test-distribution.json";
import { useOverview } from "@/lib/pro/use-overview";
import { dateTime, exitLabels } from "@/lib/pro/metrics";
import type { RefPeriod, ReferenceSummary, StatusTone } from "@/lib/pro/reference";
import { Panel, Pill } from "./ui";

// Accueil centré sur UN compte de référence (11/12/2026) : le Tout-en-un 80k à 0,25 %, configuration visée pour FTMO.
// Tous les montants de ces blocs viennent de ce compte et s'additionnent.

const eur = (v: number, signed = false) => `${signed && v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toLocaleString("fr-FR", { maximumFractionDigits: 0 })} €`;
const tone = (v: number) => v > 0 ? "text-emerald-400" : v < 0 ? "text-rose-400" : "text-violet-100/70";

export function useReference(): { ref: ReferenceSummary | null; loading: boolean; error: string } {
  const { data, error } = useOverview();
  return { ref: data?.reference ?? null, loading: !data && !error, error };
}

/** Barre de progression FTMO : `value` sur `limit` (les deux du même signe), couleur selon le sens. */
function Bar({ label, value, limit, good, hint }: { label: string; value: number; limit: number; good: boolean; hint: string }) {
  const ratio = Math.max(0, Math.min(1, value / limit));
  return <div>
    <div className="flex items-baseline justify-between text-xs"><span className="text-violet-100/80">{label}</span><span className={`tabular-nums font-semibold ${good ? "text-emerald-400" : ratio > 0.6 ? "text-rose-400" : "text-violet-100/80"}`}>{hint}</span></div>
    <div className="mt-1 h-2 overflow-hidden rounded-full bg-white/10"><div className={`h-full rounded-full ${good ? "bg-emerald-500" : ratio > 0.6 ? "bg-rose-500" : ratio > 0.3 ? "bg-amber-400" : "bg-violet-400/60"}`} style={{ width: `${Math.max(ratio * 100, ratio > 0 ? 2 : 0)}%` }} /></div>
  </div>;
}

/** Bloc principal : combien j'ai gagné / perdu, encaissé et en cours, et où j'en suis par rapport au challenge FTMO. */
export function ResultSummary() {
  const { ref, loading, error } = useReference();
  if (error) return <Panel title="Mon compte" icon={Trophy}><p className="text-sm text-rose-300">{error}</p></Panel>;
  if (loading || !ref) return <Panel title="Mon compte" icon={Trophy}><p className="text-sm text-violet-100/60">Chargement…</p></Panel>;
  if (!ref.configured) return <Panel title="Mon compte · Tout-en-un 80k" icon={Trophy}><p className="text-sm text-violet-100/70">Le compte Tout-en-un 80k n’est pas encore créé. Ouvrez l’onglet « Tout-en-un » en 80k, puis « Créer les sous-comptes ».</p></Panel>;
  const result = ref.equity - ref.capital, pct = result / ref.capital * 100;
  const rows: [string, RefPeriod][] = [["Aujourd’hui", ref.periods.today], ["Cette semaine", ref.periods.week], ["Ce mois-ci", ref.periods.month], ["Depuis le début", ref.periods.total]];
  return <Panel title="Mon compte · Tout-en-un 80k (0,25 %)" icon={Trophy} action={<span className="whitespace-nowrap"><Pill tone={ref.running ? "green" : "amber"}>{ref.running ? "en marche" : "en pause"}</Pill></span>}>
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      <div><p className="text-[11px] text-violet-200/60">Résultat total</p><p className={`text-2xl font-bold tabular-nums ${tone(result)}`}>{eur(result, true)}</p><p className={`text-xs tabular-nums ${tone(result)}`}>{pct >= 0 ? "+" : "−"}{Math.abs(pct).toFixed(2).replace(".", ",")} %</p></div>
      <div><p className="text-[11px] text-violet-200/60">Encaissé (trades clôturés)</p><p className={`text-lg font-semibold tabular-nums ${tone(ref.periods.total.net)}`}>{eur(ref.periods.total.net, true)}</p></div>
      <div><p className="text-[11px] text-violet-200/60">En cours ({ref.positions.length} position{ref.positions.length > 1 ? "s" : ""})</p><p className={`text-lg font-semibold tabular-nums ${tone(ref.floating)}`}>{eur(ref.floating, true)}</p></div>
      <div><p className="text-[11px] text-violet-200/60">Fonds propres</p><p className="text-lg font-semibold tabular-nums text-white">{eur(ref.equity)}</p><p className="text-[11px] text-violet-200/50">départ {eur(ref.capital)}</p></div>
    </div>

    <table className="mt-4 w-full text-xs sm:text-sm">
      <thead><tr className="text-[11px] uppercase tracking-wide text-violet-300/70"><th className="pb-1 text-left font-medium">Période</th><th className="pb-1 text-right font-medium">Gagné</th><th className="pb-1 text-right font-medium">Perdu</th><th className="pb-1 text-right font-medium">Net</th><th className="pb-1 text-right font-medium">Trades</th></tr></thead>
      <tbody>{rows.map(([label, p]) => <tr key={label} className="border-t border-violet-500/10">
        <td className="py-2 text-white">{label}</td>
        <td className="py-2 text-right tabular-nums text-emerald-400">{p.gained ? eur(p.gained, true) : "0 €"}</td>
        <td className="py-2 text-right tabular-nums text-rose-400">{p.lost ? eur(p.lost) : "0 €"}</td>
        <td className={`py-2 text-right font-semibold tabular-nums ${tone(p.net)}`}>{eur(p.net, true)}</td>
        <td className="py-2 text-right tabular-nums text-violet-100/80 whitespace-nowrap">{p.wins}✅ {p.losses}❌</td>
      </tr>)}</tbody>
    </table>
    <p className="mt-1 text-[11px] text-violet-200/50">Gagné / perdu / net : trades clôturés (heure de Paris). Le gain ou la perte des positions encore ouvertes est à part (« En cours »).</p>

    <div className="mt-4 space-y-3 rounded-xl border border-white/5 bg-black/20 p-3">
      <p className="text-xs font-semibold text-white">Challenge FTMO (règles appliquées à ce compte)</p>
      <Bar label="Objectif phase 1 : +10 %" value={Math.max(result, 0)} limit={ref.ftmo.target} good={result >= ref.ftmo.target} hint={`${eur(result, true)} / ${eur(ref.ftmo.target, true)}`} />
      <Bar label="Perte du jour (limite −5 %)" value={Math.min(ref.ftmo.dayResult, 0)} limit={ref.ftmo.dayLimit} good={false} hint={`${eur(ref.ftmo.dayResult, true)} · marge ${eur(ref.ftmo.dayResult - ref.ftmo.dayLimit)}`} />
      <Bar label="Perte totale (limite −10 %)" value={Math.min(result, 0)} limit={ref.ftmo.maxLossLimit} good={false} hint={`marge ${eur(result - ref.ftmo.maxLossLimit)}`} />
    </div>
  </Panel>;
}

/** Positions ouvertes du compte de référence. */
export function RefPositions() {
  const { ref } = useReference();
  if (!ref?.configured) return null;
  const digits = (s: string) => s.includes("JPY") ? 3 : s.startsWith("XAU") ? 2 : 5;
  return <Panel title={`En cours (${ref.positions.length})`} icon={Layers}>
    {!ref.positions.length ? <p className="text-sm text-violet-100/60">Aucune position ouverte. Le bot surveille les marchés.</p> :
      <ul className="divide-y divide-white/5">{ref.positions.map(p => <li key={`${p.slot}-${p.entryTime}`} className="flex items-center justify-between gap-3 py-2">
        <span className="min-w-0">
          <span className="flex items-center gap-1.5 text-sm font-medium text-white">{p.label}<Pill tone={p.side === 1 ? "green" : "red"}>{p.side === 1 ? "BUY" : "SELL"}</Pill></span>
          <span className="block text-[11px] tabular-nums text-violet-200/60">{p.symbol} · entrée {p.entry.toFixed(digits(p.symbol)).replace(".", ",")} · {dateTime(p.entryTime)}</span>
        </span>
        <span className={`shrink-0 text-sm font-semibold tabular-nums ${p.floating == null ? "text-violet-100/60" : tone(p.floating)}`}>{p.floating == null ? "—" : eur(p.floating, true)}</span>
      </li>)}</ul>}
  </Panel>;
}

/** Détail par stratégie du compte de référence : la ligne Total redonne exactement le résultat du compte. */
export function RefStrategies() {
  const { ref } = useReference();
  if (!ref?.configured) return null;
  const total = ref.strategies.reduce((s, r) => ({ today: s.today + r.today, week: s.week + r.week, month: s.month + r.month, total: s.total + r.total, floating: s.floating + r.floating }), { today: 0, week: 0, month: 0, total: 0, floating: 0 });
  const cell = (v: number, wide = false) => <td className={`py-2 px-1 text-right whitespace-nowrap tabular-nums ${tone(v)} ${wide ? "hidden sm:table-cell" : ""}`}>{eur(v, true)}</td>;
  return <Panel title="Par stratégie" icon={ListChecks}>
    <div className="-mx-1 overflow-x-auto px-1">
      <table className="w-full text-xs sm:text-sm">
        <thead><tr className="text-[11px] uppercase tracking-wide text-violet-300/70"><th className="pb-1 text-left font-medium">Stratégie</th><th className="pb-1 text-right font-medium">Auj.</th><th className="pb-1 text-right font-medium">Semaine</th><th className="hidden pb-1 text-right font-medium sm:table-cell">Mois</th><th className="pb-1 text-right font-medium">Total</th><th className="pb-1 text-right font-medium">En cours</th></tr></thead>
        <tbody>
          {ref.strategies.map(r => <tr key={r.key} className="border-t border-violet-500/10"><td className="py-2 pr-2 text-white whitespace-nowrap">{r.label}{r.open > 0 && <span className="ml-1 text-[10px] text-sky-300">● {r.open}</span>}</td>{cell(r.today)}{cell(r.week)}{cell(r.month, true)}{cell(r.total)}{cell(r.floating)}</tr>)}
          <tr className="border-t border-violet-500/30 font-semibold"><td className="py-2 text-white">Total</td>{cell(total.today)}{cell(total.week)}{cell(total.month, true)}{cell(total.total)}{cell(total.floating)}</tr>
        </tbody>
      </table>
    </div>
    <p className="mt-2 text-[11px] text-violet-200/50">Montants encaissés (trades clôturés) ; « En cours » = positions encore ouvertes. Tout-en-un 80k, 0,25 % par trade.</p>
  </Panel>;
}

/** Derniers trades clôturés du compte de référence. */
export function RefTrades() {
  const { ref } = useReference();
  if (!ref?.configured) return null;
  return <Panel title="Derniers trades" icon={History}>
    {!ref.trades.length ? <p className="text-sm text-violet-100/60">Aucun trade clôturé pour l’instant.</p> :
      <ul className="divide-y divide-white/5">{ref.trades.map((t, i) => <li key={`${t.exitTime}-${i}`} className="flex items-center justify-between gap-3 py-2">
        <span className="min-w-0"><span className="block text-sm text-white">{t.pnl > 0 ? "✅" : "❌"} {t.label} · {t.side === 1 ? "achat" : "vente"}</span><span className="block text-[11px] text-violet-200/60">{dateTime(t.exitTime)} · {exitLabels[t.reason as keyof typeof exitLabels] ?? t.reason}</span></span>
        <span className={`shrink-0 text-sm font-semibold tabular-nums ${tone(t.pnl)}`}>{eur(t.pnl, true)}</span>
      </li>)}</ul>}
  </Panel>;
}

/** Lien vers les comptes de test (stratégies seules à 0,5 %, autres tailles, variantes). */
export function TestAccountsLink() {
  return <Link to="/comptes" className="flex min-h-12 items-center justify-between rounded-2xl border border-violet-500/15 bg-[#15102a]/90 px-4 text-sm text-violet-100/80 hover:border-violet-400/40">
    <span>Comptes de test : stratégies seules, autres tailles, variantes</span><ChevronRight size={16} />
  </Link>;
}

// ── Accueil simplifié (11/12/2026) : un seul écran, trois blocs, sans jargon. ──

const MARKET: Record<string, string> = { "XAU/USD": "Or", "EUR/USD": "Euro / Dollar", "GBP/USD": "Livre / Dollar", "USD/JPY": "Dollar / Yen", "USD/CAD": "Dollar / Canadien", "USD/CHF": "Dollar / Franc suisse" };
const marketOf = (symbol: string) => MARKET[symbol] ?? symbol;
function SideTag({ side }: { side: number }) {
  return <span className={`rounded-md px-1.5 py-0.5 text-xs font-semibold ${side === 1 ? "bg-emerald-500/15 text-emerald-300" : "bg-rose-500/15 text-rose-300"}`}>{side === 1 ? "Achat" : "Vente"}</span>;
}
const shortDate = (time: number) => new Date(time).toLocaleString("fr-FR", { timeZone: "Europe/Paris", weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/** Petite courbe du résultat cumulé jour par jour (29/12/2026, accueil en tuiles). */
function Sparkline({ days }: { days: Record<string, { pnl: number }> }) {
  const keys = Object.keys(days).sort();
  if (keys.length < 2) return null;
  let cum = 0; const pts = [0, ...keys.map(k => (cum += days[k].pnl))];
  const lo = Math.min(...pts), hi = Math.max(...pts), span = hi - lo || 1;
  const d = pts.map((v, i) => `${i ? "L" : "M"}${(i / (pts.length - 1) * 320).toFixed(1)} ${(50 - (v - lo) / span * 44).toFixed(1)}`).join(" ");
  return <svg viewBox="0 0 320 54" preserveAspectRatio="none" className="mt-3 block h-14 w-full" aria-hidden="true"><path d={d} fill="none" stroke="#a78bfa" strokeWidth="2.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" /></svg>;
}

/** Anneau de progression vers l'objectif FTMO. */
function Ring({ ratio, label }: { ratio: number; label: string }) {
  const r = 31, c = 2 * Math.PI * r, v = Math.max(0, Math.min(1, ratio));
  return <svg width="78" height="78" viewBox="0 0 78 78" role="img" aria-label={`${label} de l’objectif atteint`}>
    <circle cx="39" cy="39" r={r} fill="none" stroke="#2a1f45" strokeWidth="9" />
    {v > 0 && <circle cx="39" cy="39" r={r} fill="none" stroke="#e879f9" strokeWidth="9" strokeLinecap="round" strokeDasharray={`${(v * c).toFixed(1)} ${c.toFixed(1)}`} transform="rotate(-90 39 39)" />}
    <text x="39" y="44" textAnchor="middle" fontSize="16" fontWeight="700" fill="#f5f3ff">{label}</text>
  </svg>;
}

/** Barre de limite FTMO compacte (tuile « Limites »). */
function MiniLimit({ label, used, max }: { label: string; used: number; max: number }) {
  const ratio = max > 0 ? used / max : 0;
  const color = ratio >= 0.6 ? "bg-rose-500" : ratio >= 0.3 ? "bg-amber-400" : "bg-emerald-400";
  return <div>
    <p className="text-xs text-violet-100/80">{label}</p>
    <div className="mt-1 h-2 rounded-full bg-[#2a1f45]" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.round(used)}><div className={`h-2 rounded-full ${color}`} style={{ width: `${Math.max(used > 0 ? 3 : 0, Math.min(100, ratio * 100))}%` }} /></div>
    <p className="mt-1 text-[11px] text-violet-100/70">reste {eur(Math.max(0, max - used))}</p>
  </div>;
}

const tile = "rounded-[22px] border border-violet-400/20 bg-[#17102b] p-4";

/** Accueil en tuiles (piste 1 choisie le 29/12/2026) : compte, objectif FTMO, limites, jour, semaine. Mêmes chiffres qu'avant. */
export function MyAccount() {
  const { ref, loading, error } = useReference();
  if (error) return <Panel title="Mon compte" icon={Trophy}><p className="text-sm text-rose-300">{error}</p></Panel>;
  if (loading || !ref) return <Panel title="Mon compte" icon={Trophy}><p className="text-sm text-violet-100/60">Chargement…</p></Panel>;
  if (!ref.configured) return <Panel title="Mon compte" icon={Trophy}><p className="text-sm text-violet-100/70">Le compte 80k n’est pas encore créé (Plus → Comptes de test → Tout-en-un 80k → Créer les sous-comptes).</p></Panel>;
  const result = ref.equity - ref.capital, pctv = result / ref.capital * 100;
  const today = ref.periods.today.net + ref.floating, week = ref.periods.week.net + ref.floating;
  const target = ref.ftmo.target, dayMax = -ref.ftmo.dayLimit, totalMax = -ref.ftmo.maxLossLimit;
  const dayLoss = Math.max(0, -ref.ftmo.dayResult), totalLoss = Math.max(0, -result);
  const since = ref.readiness.since ? new Date(ref.readiness.since).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris", day: "2-digit", month: "2-digit" }) : null;
  const goal = Math.max(0, result) / target, goalLabel = `${Math.min(100, Math.floor(goal * 100))} %`;
  const t = ref.periods.today, w = ref.periods.week;
  return <section aria-label="Mon compte FTMO 80 000 €" className="grid grid-cols-2 gap-2.5">
    <div className={`${tile} col-span-2`}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-violet-300">Compte FTMO 80k · virtuel</p>
        {!ref.running && <Pill tone="amber">bot en pause</Pill>}
      </div>
      <p className="mt-1.5 text-4xl font-bold tabular-nums tracking-tight text-white">{eur(ref.equity)}</p>
      <p className={`mt-0.5 text-sm font-semibold tabular-nums ${tone(result)}`}>{eur(result, true)}{since ? ` depuis le ${since}` : ""} ({pctv >= 0 ? "+" : "−"}{Math.abs(pctv).toFixed(1).replace(".", ",")} %)</p>
      <Sparkline days={ref.days} />
    </div>
    <div className={`${tile} flex flex-col gap-2`}>
      <p className="text-xs font-semibold text-violet-300">Objectif FTMO</p>
      <Ring ratio={goal} label={goalLabel} />
      <p className="text-xs text-violet-100/80">{result >= target ? "Objectif atteint 🎉" : `${eur(Math.max(0, result))} sur ${eur(target)}`}</p>
    </div>
    <div className={`${tile} flex flex-col gap-2.5`}>
      <p className="text-xs font-semibold text-violet-300">Limites FTMO</p>
      <MiniLimit label="Perte du jour" used={dayLoss} max={dayMax} />
      <MiniLimit label="Perte totale" used={totalLoss} max={totalMax} />
    </div>
    <div className={tile}>
      <p className="text-xs font-semibold text-violet-300">Aujourd’hui</p>
      <p className={`mt-1.5 text-2xl font-bold tabular-nums ${tone(today)}`}>{eur(today, true)}</p>
      <p className="mt-0.5 text-xs text-violet-100/80">{t.wins + t.losses} trade{t.wins + t.losses > 1 ? "s" : ""} · {t.wins} ✔ {t.losses} ✖</p>
    </div>
    <div className={tile}>
      <p className="text-xs font-semibold text-violet-300">Cette semaine</p>
      <p className={`mt-1.5 text-2xl font-bold tabular-nums ${tone(week)}`}>{eur(week, true)}</p>
      <p className="mt-0.5 text-xs text-violet-100/80">{w.wins + w.losses} trade{w.wins + w.losses > 1 ? "s" : ""} · {w.wins} ✔ {w.losses} ✖</p>
    </div>
    <p className="col-span-2 px-1 text-[11px] text-violet-100/60">Compte virtuel : aucun argent réel. Les montants incluent les positions encore ouvertes.</p>
  </section>;
}

/** Bloc 2 : ce qui est ouvert maintenant, en clair (marché, achat/vente, gain ou perte). */
export function OpenNowSimple() {
  const { ref } = useReference();
  const [open, setOpen] = useState<string | null>(null);
  if (!ref?.configured) return null;
  return <Panel title={ref.positions.length ? `Ouvert maintenant (${ref.positions.length})` : "Ouvert maintenant"} icon={Layers}>
    {!ref.positions.length ? <p className="text-sm text-violet-100/60">Rien d’ouvert. Le bot attend un signal.</p> :
      <ul className="divide-y divide-white/5">{ref.positions.map(p => { const id = `${p.slot}-${p.entryTime}`; return <li key={id} className="py-1">
        <button type="button" onClick={() => setOpen(open === id ? null : id)} aria-expanded={open === id} className="flex min-h-11 w-full items-center justify-between gap-3 text-left">
          <span className="flex items-center gap-2 text-base text-white">{marketOf(p.symbol)} <SideTag side={p.side} /><span className="text-xs text-violet-100/50">{p.label}</span></span>
          <span className={`text-lg font-semibold tabular-nums ${p.floating == null ? "text-violet-100/60" : tone(p.floating)}`}>{p.floating == null ? "—" : eur(p.floating, true)}</span>
        </button>
        {open === id && <Copilot p={p} />}
      </li>; })}</ul>}
    {ref.positions.length > 0 && ref.validation && <OpenRiskLine risk={ref.validation.risk} />}
    <p className="mt-2 text-[11px] text-violet-200/50">Tout est fermé automatiquement le vendredi vers 22 h : rien ne reste ouvert le week-end.</p>
  </Panel>;
}

/** Copilote manuel (25/12/2026) : niveaux du bot, lot adapté à MON compte, et ajout au journal manuel en un geste. */
const COPILOT_KEY = "tradebot-copilote";
function readCopilot(): { capital: number; riskPct: number } {
  try { const v = JSON.parse(localStorage.getItem(COPILOT_KEY) ?? "null"); if (v && v.capital > 0 && v.riskPct > 0) return v; } catch { /* stockage indisponible */ }
  return { capital: 10000, riskPct: 0.5 };
}
const DIGITS: Record<string, number> = { "XAU/USD": 2, "EUR/USD": 5, "GBP/USD": 5, "USD/JPY": 3 };
function Copilot({ p }: { p: ReferenceSummary["positions"][number] }) {
  const { session } = useCloud();
  const [cfg, setCfg] = useState(readCopilot);
  const [state, setState] = useState<"" | "busy" | "done" | "error">("");
  const save = (next: { capital: number; riskPct: number }) => { setCfg(next); try { localStorage.setItem(COPILOT_KEY, JSON.stringify(next)); } catch { /* stockage indisponible */ } };
  const myRisk = cfg.capital * cfg.riskPct / 100;
  // Même distance de stop que le bot : le lot suit le rapport entre mon risque et le sien.
  const lots = p.risk && p.risk > 0 ? Math.floor(p.lots * myRisk / p.risk * 100) / 100 : null;
  const f = (v: number) => v.toLocaleString("fr-FR", { minimumFractionDigits: DIGITS[p.symbol] ?? 2, maximumFractionDigits: DIGITS[p.symbol] ?? 2 });
  const take = async () => {
    if (!session || !lots) return;
    setState("busy");
    try {
      await manualTradeCommand(session, { action: "create", trade: { symbol: p.symbol, side: p.side > 0 ? "BUY" : "SELL", lots, entry: p.entry, exit: null, openedAt: new Date().toISOString(), closedAt: null, pnlEUR: null, note: `Copie du bot (${p.label}) · stop ${f(p.sl)} · objectif ${f(p.tp)}` } });
      setState("done");
    } catch { setState("error"); }
  };
  const input = "mt-1 w-full rounded-lg border border-white/10 bg-black/30 px-2 py-1.5 text-sm text-white tabular-nums";
  return <div className="mb-2 space-y-2 rounded-xl border border-white/10 bg-black/25 p-3 text-sm">
    <div className="grid grid-cols-3 gap-2 text-center">
      <div><p className="text-xs text-violet-100/60">Entrée</p><p className="font-medium tabular-nums text-white">{f(p.entry)}</p></div>
      <div><p className="text-xs text-violet-100/60">Stop</p><p className="font-medium tabular-nums text-rose-300">{f(p.sl)}</p></div>
      <div><p className="text-xs text-violet-100/60">Objectif</p><p className="font-medium tabular-nums text-emerald-300">{f(p.tp)}</p></div>
    </div>
    <div className="grid grid-cols-2 gap-2">
      <label className="text-xs text-violet-100/70">Mon capital (€)<input type="number" inputMode="decimal" min={100} step={100} value={cfg.capital} onChange={e => { const v = Number(e.target.value); if (v > 0) save({ ...cfg, capital: v }); }} className={input} /></label>
      <label className="text-xs text-violet-100/70">Mon risque (%)<input type="number" inputMode="decimal" min={0.05} max={5} step={0.05} value={cfg.riskPct} onChange={e => { const v = Number(e.target.value); if (v > 0 && v <= 5) save({ ...cfg, riskPct: v }); }} className={input} /></label>
    </div>
    <p className="text-white">Mon lot : <b className="tabular-nums">{lots == null ? "—" : lots.toLocaleString("fr-FR")}</b> <span className="text-xs text-violet-100/60">(risque {eur(myRisk)} si le stop est touché)</span></p>
    {lots === 0 && <p className="text-xs text-amber-200">Lot inférieur à 0,01 : capital ou risque trop petits pour copier ce trade.</p>}
    <button type="button" onClick={() => void take()} disabled={!session || !lots || state === "busy" || state === "done"} className="flex min-h-11 w-full items-center justify-center rounded-xl border border-violet-400/30 text-sm text-violet-100 hover:bg-white/5 disabled:opacity-50">{state === "done" ? "✔ Ajouté à mes trades manuels" : state === "busy" ? "Ajout…" : "Je l'ai pris : l'ajouter à mes trades manuels"}</button>
    {state === "error" && <p className="text-xs text-rose-300">Ajout impossible. Réessayez.</p>}
    <p className="text-[11px] text-violet-200/50">Aucun ordre n'est envoyé : c'est vous qui passez l'ordre chez votre courtier. Le prix réel peut différer de celui du bot.</p>
  </div>;
}

/** Pire cas si tous les stops ouverts sont touchés, comparé aux limites FTMO (25/12/2026). */
function OpenRiskLine({ risk }: { risk: ReferenceSummary["validation"]["risk"] }) {
  const tight = risk.dayRoom < 1000 || risk.totalRoom < 1000;
  return <p className={`mt-2 rounded-xl p-2.5 text-xs ${tight ? "border border-amber-400/30 bg-amber-500/10 text-amber-100" : "border border-white/10 bg-black/20 text-violet-100/80"}`}>
    {tight ? "⚠ " : "✔ "}Si tous les stops étaient touchés : {eur(-risk.atRisk, true)}. Il resterait {eur(Math.max(0, risk.dayRoom))} avant la limite FTMO du jour.
  </p>;
}

/** Bloc 3 : les derniers trades terminés, gagné ou perdu. */
/** Ce que fait chaque stratégie, en clair : affiché dans le détail d'un trade. */
const WHY: Record<string, string> = {
  "gold-m15": "Signal de la stratégie d’origine du bot sur l’or (bougies de 15 min). Fermeture automatique après 8 h si ni le SL ni le TP n’est touché.",
  "gold-h1": "Cassure : clôture d’une bougie 1 h au-delà du plus haut (achat) ou du plus bas (vente) des 20 dernières bougies, dans le sens de la tendance (moyenne 200). Stop à 1,5 fois la volatilité, objectif 4 fois le risque, fermeture après 30 h.",
  "eurusd-h4": "Repli dans la tendance (bougies 4 h) : tendance haussière (moyenne 50 au-dessus de la 200) pour un achat, baissière pour une vente ; le prix revient sur la moyenne 20 puis repart dans le sens de la tendance.",
  "range-usdjpy": "Cassure du range d’Asie : plus haut et plus bas de la nuit (1 h – 8 h, Paris), puis première clôture au-delà entre 8 h et 10 h. Stop de l’autre côté du range, objectif 4 fois le risque, fermeture après 14 h.",
  "range-gbpusd": "Cassure du range d’Asie : plus haut et plus bas de la nuit (1 h – 8 h, Paris), puis première clôture au-delà entre 8 h et 10 h. Stop de l’autre côté du range, objectif 4 fois le risque, fermeture après 14 h.",
  "range-eurusd": "Cassure du range d’Asie : plus haut et plus bas de la nuit (1 h – 8 h, Paris), puis première clôture au-delà entre 8 h et 10 h. Stop de l’autre côté du range, objectif 4 fois le risque, fermeture après 14 h.",
};
const EXIT_TXT: Record<string, string> = { SL: "Stop touché", SL_GAP: "Stop touché (le prix a sauté le niveau)", TP: "Objectif atteint", TP_GAP: "Objectif atteint (le prix a sauté le niveau)", TIME: "Durée maximale atteinte", WEEKEND_CLOSE: "Fermeture du vendredi soir" };
const px = (v: number | undefined) => v == null || !Number.isFinite(v) ? "—" : v.toLocaleString("fr-FR", Math.abs(v) < 20 ? { minimumFractionDigits: 5, maximumFractionDigits: 5 } : Math.abs(v) < 1000 ? { minimumFractionDigits: 3, maximumFractionDigits: 3 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const span = (ms: number) => { const m = Math.round(ms / 60_000), h = Math.floor(m / 60); return h >= 24 ? `${Math.floor(h / 24)} j ${h % 24} h` : h ? `${h} h ${String(m % 60).padStart(2, "0")}` : `${m} min`; };

/** Échelle des niveaux du trade : SL, entrée, TP et prix de sortie, à leur place. */
function Ladder({ t }: { t: ReferenceSummary["trades"][number] }) {
  const { entry, sl, tp, exit } = t;
  if (entry == null || sl == null || tp == null || exit == null) return null;
  const lo = Math.min(sl, tp, exit, entry), hi = Math.max(sl, tp, exit, entry), y = (v: number) => hi === lo ? 50 : 8 + (hi - v) / (hi - lo) * 84;
  const rows = [{ v: tp, label: "TP", c: "#34d399" }, { v: entry, label: "Entrée", c: "#e9e5ff" }, { v: sl, label: "SL", c: "#fb7185" }];
  return <svg viewBox="0 0 320 100" className="h-28 w-full" role="img" aria-label={`Niveaux : TP ${px(tp)}, entrée ${px(entry)}, SL ${px(sl)}, sortie ${px(exit)}`}>
    {rows.map(r => <g key={r.label}><line x1="0" x2="196" y1={y(r.v)} y2={y(r.v)} stroke={r.c} strokeWidth="1.5" strokeDasharray={r.label === "Entrée" ? "2 3" : "6 4"} /><text x="202" y={y(r.v) + 4} fill={r.c} fontSize="10.5">{r.label} {px(r.v)}</text></g>)}
    <line x1="30" x2="160" y1={y(entry)} y2={y(exit)} stroke={t.pnl > 0 ? "#34d399" : "#fb7185"} strokeWidth="3" strokeLinecap="round" />
    <circle cx="160" cy={y(exit)} r="5" fill={t.pnl > 0 ? "#34d399" : "#fb7185"} />
    <text x="150" y={y(exit) + (y(exit) > 60 ? -10 : 18)} textAnchor="end" fill="#e9e5ff" fontSize="10.5">sortie {px(exit)}</text>
  </svg>;
}

function TradeDetail({ t }: { t: ReferenceSummary["trades"][number] }) {
  const Row = ({ k, v }: { k: string; v: string }) => <div className="flex justify-between gap-3 py-1"><span className="text-violet-100/70">{k}</span><span className="text-right font-medium tabular-nums text-white">{v}</span></div>;
  return <div className="mt-2 space-y-3 rounded-xl border border-white/10 bg-black/25 p-3 text-sm">
    <div><p className="text-xs font-semibold uppercase tracking-wide text-violet-200">Pourquoi ce trade · {t.label}</p><p className="mt-1 text-violet-100/85">{t.key ? WHY[t.key] ?? "Signal de la stratégie." : "Signal de la stratégie."}</p></div>
    <Ladder t={t} />
    <div className="divide-y divide-white/5">
      <Row k="Ouverture" v={t.entryTime ? shortDate(t.entryTime) : "—"} />
      <Row k="Fermeture" v={`${shortDate(t.exitTime)}${t.entryTime ? ` · durée ${span(t.exitTime - t.entryTime)}` : ""}`} />
      <Row k="Raison de la sortie" v={EXIT_TXT[t.reason] ?? t.reason} />
      {t.news && <Row k="Annonce proche" v={t.news} />}
      <Row k="Lots" v={t.lots == null ? "—" : t.lots.toLocaleString("fr-FR")} />
      <Row k="Risque engagé" v={t.risk == null ? "—" : eur(t.risk)} />
      <Row k="Résultat" v={`${eur(t.pnl, true)}${t.r == null ? "" : ` (${t.r >= 0 ? "+" : "−"}${Math.abs(t.r).toFixed(2).replace(".", ",")} R)`}`} />
    </div>
    <p className="text-xs text-violet-100/60">R = résultat divisé par le risque engagé : −1 R = stop touché, +4 R = objectif atteint sur les stratégies à 4R.</p>
  </div>;
}

export function LastTradesSimple() {
  const { ref } = useReference();
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  if (!ref?.configured) return null;
  const list = all ? ref.trades : ref.trades.slice(0, 5);
  return <Panel title="Derniers trades terminés" icon={History}>
    {!list.length ? <p className="text-sm text-violet-100/60">Aucun trade terminé pour l’instant.</p> :
      <ul className="divide-y divide-white/5">{list.map((t, i) => { const id = `${t.exitTime}-${t.label}-${i}`, isOpen = open === id; return <li key={id} className="py-1.5">
        <button type="button" onClick={() => setOpen(isOpen ? null : id)} aria-expanded={isOpen} className="flex min-h-12 w-full items-center justify-between gap-3 rounded-lg py-1 text-left hover:bg-white/[0.03]">
          <span className="min-w-0"><span className="flex items-center gap-2 text-base text-white">{marketOf(t.symbol)} <SideTag side={t.side} /></span><span className="block text-xs text-violet-100/70">{shortDate(t.exitTime)} · {t.label}</span></span>
          <span className="flex shrink-0 items-center gap-2"><span className={`rounded-lg px-2 py-1 text-lg font-semibold tabular-nums ${t.pnl > 0 ? "bg-emerald-500/10" : "bg-rose-500/10"}`}><span className={tone(t.pnl)}>{eur(t.pnl, true)}</span></span><ChevronRight size={16} className={`text-violet-200/60 transition-transform ${isOpen ? "rotate-90" : ""}`} aria-hidden="true" /></span>
        </button>
        {isOpen && <TradeDetail t={t} />}
      </li>; })}</ul>}
    {list.length > 0 && <p className="mt-1 text-xs text-violet-100/60">Touche un trade pour voir pourquoi il a été pris et comment il s’est terminé.</p>}
    {ref.trades.length > 5 && <button onClick={() => setAll(v => !v)} className="mt-2 min-h-10 w-full rounded-xl border border-violet-500/20 text-xs text-violet-200 hover:bg-white/5">{all ? "Voir moins" : `Voir les ${ref.trades.length} derniers`}</button>}
  </Panel>;
}

const TONE_DOT: Record<StatusTone, string> = { green: "bg-emerald-400", amber: "bg-amber-400", gray: "bg-slate-400", violet: "bg-violet-400" };

/** « Pourquoi rien ne s'ouvre ? » : ce que fait chaque stratégie du compte 80k en ce moment. */
export function BotNow() {
  const { ref } = useReference();
  if (!ref?.configured || !ref.strategies.every(s => s.status)) return null;
  return <Panel title="Ce que fait le bot maintenant" icon={Activity}>
    <ul className="divide-y divide-white/5">{ref.strategies.map(s => <li key={s.key} className="flex items-start gap-3 py-2.5">
      <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${TONE_DOT[s.status.tone]}`} aria-hidden="true" />
      <span className="min-w-0"><span className="block text-sm font-semibold text-white">{s.label}</span><span className="block text-sm text-violet-100/80">{s.status.text}</span></span>
    </li>)}</ul>
  </Panel>;
}

const GOAL_DAYS = 90, GOAL_TRADES = 150;
const LEVEL_TXT: Record<VerdictLevel, string> = { ok: "conforme", warn: "sous les tests", bad: "à surveiller", wait: "trop tôt" };

/** Suivi des conditions fixées le 18/12/2026 pour passer au réel (challenge FTMO vers mars-avril). */
export function ReadyForLive() {
  const { ref } = useReference();
  if (!ref?.configured || !ref.readiness) return null;
  const { since, days, trades } = ref.readiness;
  const verdicts = ref.strategies.map(s => ({ s, v: verdictOf({ key: s.key, wins: s.wins, losses: s.losses, streak: s.streak, rSum: s.rSum }) }));
  const count = (l: VerdictLevel) => verdicts.filter(x => x.v?.level === l).length;
  const problems = verdicts.filter(x => x.v && (x.v.level === "warn" || x.v.level === "bad"));
  const judged = count("ok") + problems.length;
  const resultsOk = problems.length === 0 && judged >= 4;
  const due = since == null ? null : new Date(since + GOAL_DAYS * 86_400_000).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris", day: "2-digit", month: "2-digit", year: "numeric" });
  const daysOk = days >= GOAL_DAYS, tradesOk = trades >= GOAL_TRADES;
  const val = ref.validation;
  const ghosts = val?.ghosts ?? [];
  const gCount = (st: string) => ghosts.filter(g => g.state === st).length;
  const ghostsOk = ghosts.length > 0 && gCount("failed") === 0 && gCount("passed") > 0;
  const ddLimit = -ref.capital * 0.05, ddOk = !!val && val.maxDD > ddLimit;
  const all = daysOk && tradesOk && resultsOk && ghostsOk && ddOk;
  const Row = ({ ok, label, value, ratio, note }: { ok: boolean; label: string; value: string; ratio: number; note: string }) => <div>
    <div className="flex items-baseline justify-between gap-2"><span className="text-sm text-white">{ok ? "✔ " : ""}{label}</span><span className="text-sm font-semibold tabular-nums text-white">{value}</span></div>
    <div className="mt-1.5 h-2.5 overflow-hidden rounded-full bg-white/10"><div className={`h-full rounded-full ${ok ? "bg-emerald-500" : "bg-violet-400"}`} style={{ width: `${Math.max(0, Math.min(1, ratio)) * 100}%` }} /></div>
    <p className="mt-1 text-xs text-violet-100/70">{note}</p>
  </div>;
  return <Panel title="Prêt pour le réel ?" icon={Flag}>
    <div className="space-y-4">
      <Row ok={daysOk} label="3 mois en compte virtuel" value={`${days} / ${GOAL_DAYS} jours`} ratio={days / GOAL_DAYS} note={daysOk ? "Durée atteinte." : due ? `Atteint vers le ${due}.` : "Pas encore de trade."} />
      <Row ok={tradesOk} label="Assez de trades pour juger" value={`${trades} / ${GOAL_TRADES}`} ratio={trades / GOAL_TRADES} note={tradesOk ? "Nombre atteint." : `Encore ${GOAL_TRADES - trades} trades.`} />
      <div>
        <div className="flex items-baseline justify-between gap-2"><span className="text-sm text-white">{resultsOk ? "✔ " : ""}Résultats conformes aux tests</span><span className="text-sm font-semibold text-white">{count("ok")} / {verdicts.length}</span></div>
        <ul className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1">{verdicts.map(({ s, v }) => <li key={s.key} className="flex items-center gap-1.5 text-xs text-violet-100/80">
          <span className={`h-2 w-2 shrink-0 rounded-full ${v?.level === "ok" ? "bg-emerald-400" : v?.level === "warn" ? "bg-amber-400" : v?.level === "bad" ? "bg-rose-500" : "bg-slate-400"}`} aria-hidden="true" />{s.label} : {v ? LEVEL_TXT[v.level] : "—"}</li>)}</ul>
        <p className="mt-1 text-xs text-violet-100/70">{problems.length ? `À regarder : ${problems.map(x => x.s.label).join(", ")}.` : judged >= 4 ? "Aucune stratégie en dehors des tests." : "Il faut une vingtaine de trades par stratégie pour juger."}</p>
      </div>
      {val && <>
        <Row ok={ghostsOk} label="Challenges FTMO virtuels sans échec" value={`${gCount("passed")} ✔ · ${gCount("running")} en cours · ${gCount("failed")} ✖`} ratio={ghosts.length ? gCount("passed") / ghosts.length : 0} note={gCount("failed") ? "Au moins un challenge virtuel aurait échoué : à analyser avant le réel." : gCount("passed") ? "Aucun échec sur les challenges virtuels démarrés chaque lundi." : "Aucun challenge virtuel n'a encore atteint +10 %."} />
        <Row ok={ddOk} label="Pire baisse en compte virtuel" value={eur(val.maxDD, true)} ratio={ddLimit ? 1 - val.maxDD / ddLimit : 0} note={`Doit rester au-dessus de ${eur(ddLimit, true)} (moitié de la perte maximale FTMO).`} />
      </>}
      <p className={`rounded-xl p-3 text-sm ${all ? "border border-emerald-400/30 bg-emerald-500/10 text-emerald-100" : "border border-white/10 bg-black/20 text-violet-100/80"}`}>{all ? "Les 5 conditions sont remplies : on peut préparer la démo FTMO puis le challenge." : "Pas encore : le bot continue en compte virtuel. Il restera aussi la démo FTMO (4 à 6 semaines) avant le vrai challenge."}</p>
      <Link to="/validation" className="flex min-h-11 items-center justify-between rounded-xl border border-white/10 px-3 text-sm text-violet-100/85 hover:border-violet-400/40"><span>Voir la validation en détail</span><ChevronRight size={16} /></Link>
    </div>
  </Panel>;
}

/** Part des périodes des tests (0..100) qui ont fait pire que `value`, d'après les percentiles enregistrés. */
const worseShare = (pcts: number[], value: number) => { let k = 0; while (k < pcts.length && pcts[k] < value) k++; return Math.max(0, Math.min(100, k === 0 ? 0 : k - 1)); };

/**
 * « Est-ce normal ? » (23/12/2026) : les résultats récents du compte 80k comparés aux 3 ans de tests
 * (même portefeuille, moteur de production). Répond à la question posée à chaque mauvaise passe.
 */
export function IsItNormal() {
  const { ref } = useReference();
  if (!ref?.configured) return null;
  const keys = Object.keys(ref.days).sort();
  if (!keys.length) return null;
  // Jours ouvrés depuis le premier trade jusqu'à aujourd'hui (0 € les jours sans trade), en-cours compris aujourd'hui.
  const series: number[] = [];
  const todayKey = new Date().toLocaleDateString("fr-CA", { timeZone: "Europe/Paris" });
  for (let d = new Date(`${keys[0]}T12:00:00Z`); d.toISOString().slice(0, 10) <= todayKey; d = new Date(d.getTime() + 86_400_000)) {
    if (d.getUTCDay() === 0 || d.getUTCDay() === 6) continue;
    const k = d.toISOString().slice(0, 10);
    series.push((ref.days[k]?.pnl ?? 0) + (k === todayKey ? ref.floating : 0));
  }
  let eq = 0, peak = 0;
  for (const v of series) { eq += v; peak = Math.max(peak, eq); }
  const dd = eq - peak;
  const rows = ([1, 3, 5, 10] as const).filter(w => series.length >= w).map(w => {
    const value = series.slice(-w).reduce((a, b) => a + b, 0);
    return { w, value, worse: worseShare(DIST.windows[String(w) as "1"], value) };
  });
  const ddWorse = worseShare(DIST.drawdown, dd);
  const worst = Math.min(ddWorse, ...rows.filter(r => r.value < 0).map(r => r.worse));
  const verdict = dd >= 0 && rows.every(r => r.value >= 0) ? { t: "Tout va bien : le compte est à son plus haut.", c: "text-emerald-300" }
    : worst >= 5 ? { t: "Normal : les tests ont souvent connu pire.", c: "text-emerald-300" }
    : worst >= 1 ? { t: "Rare, mais déjà arrivé dans les tests.", c: "text-amber-300" }
    : { t: "Plus mauvais que presque tout ce qu’ont vu les tests : à regarder de près.", c: "text-rose-300" };
  const lbl = (w: number) => w === 1 ? "Aujourd’hui" : `${w} derniers jours`;
  return <Panel title="Est-ce normal ?" icon={Scale}>
    <p className={`text-base font-semibold ${verdict.c}`}>{verdict.t}</p>
    <ul className="mt-3 divide-y divide-white/5 text-sm">
      {rows.map(r => <li key={r.w} className="flex items-center justify-between gap-3 py-2">
        <span className="text-violet-100/80">{lbl(r.w)} <b className={`tabular-nums ${tone(r.value)}`}>{eur(r.value, true)}</b></span>
        <span className="text-right text-xs text-violet-100/70">{r.value >= 0 ? "positif" : `${r.worse} % des tests ont fait pire`}</span>
      </li>)}
      <li className="flex items-center justify-between gap-3 py-2">
        <span className="text-violet-100/80">Baisse depuis le plus haut <b className={`tabular-nums ${tone(dd)}`}>{dd < 0 ? eur(dd, true) : "aucune"}</b></span>
        <span className="text-right text-xs text-violet-100/70">{dd < 0 ? `${ddWorse} % du temps pire dans les tests` : "au plus haut"}</span>
      </li>
    </ul>
    <p className="mt-2 text-xs text-violet-100/60">Comparaison avec 3 ans de tests du même compte (février 2024 à novembre 2026, {DIST.days} jours). Pire baisse vue dans les tests : {eur(DIST.drawdown[0], true)}, depuis un plus haut atteint après des gains.</p>
  </Panel>;
}

/** Lien unique vers le détail (stratégies, calendrier, comptes de test). */
export function DetailsLink() {
  return <Link to="/details" className="flex min-h-12 items-center justify-between rounded-2xl border border-violet-500/15 bg-[#15102a]/90 px-4 text-sm text-violet-100/80 hover:border-violet-400/40">
    <span>Voir le détail : par stratégie, calendrier, règles FTMO</span><ChevronRight size={16} />
  </Link>;
}

// ---------- Page « Validation » (25/12/2026) : le détail derrière « Prêt pour le réel ? ». Lecture seule. ----------
const pct0 = (v: number) => `${Math.round(v * 100)} %`;
const dayFr = (key: string) => `${key.slice(8, 10)}/${key.slice(5, 7)}`;

export function PassOddsPanel() {
  const { ref } = useReference();
  const o = ref?.validation?.odds;
  if (!o) return null;
  return <Panel title="Si on lançait le challenge aujourd'hui" icon={Trophy}>
    <p className="text-3xl font-semibold tabular-nums text-white">{Math.round(o.pass * 100)} <span className="text-base font-normal text-violet-100/70">sur 100 réussis</span></p>
    <ul className="mt-2 space-y-1 text-sm text-violet-100/85">
      <li>Échec (une limite touchée) : {pct0(o.fail)}</li>
      <li>Les 2 phases réussies en moins de 3 mois : {pct0(o.within60)}</li>
      <li>Durée habituelle des 2 phases : {o.medianDays == null ? "—" : `environ ${Math.round(o.medianDays / 21 * 10) / 10} mois (${o.medianDays} jours de bourse)`}</li>
    </ul>
    <p className="mt-2 text-xs text-violet-100/60">{o.note} {o.runs.toLocaleString("fr-FR")} challenges simulés. Pas une promesse : le réel peut faire mieux ou moins bien que les tests.</p>
  </Panel>;
}

export function GhostChallengesPanel() {
  const { ref } = useReference();
  const ghosts = ref?.validation?.ghosts;
  if (!ghosts) return null;
  const ICON = { passed: "✔", failed: "✖", running: "…" } as const;
  return <Panel title="Challenges virtuels (un par lundi)" icon={Flag}>
    {!ghosts.length ? <p className="text-sm text-violet-100/60">Pas encore de trade.</p> :
      <ul className="divide-y divide-white/5">{ghosts.map(g => <li key={g.start} className="flex items-center justify-between gap-3 py-2 text-sm">
        <span className="text-white">{ICON[g.state]} Départ le {dayFr(g.start)}</span>
        <span className="text-right"><span className={`font-semibold tabular-nums ${tone(g.result)}`}>{eur(g.result, true)}</span><span className="block text-xs text-violet-100/60">{g.state === "running" ? g.reason : `${g.reason} le ${dayFr(g.endDay ?? g.start)}`}</span></span>
      </li>)}</ul>}
    <p className="mt-2 text-xs text-violet-100/60">Phase 1 FTMO sur les vrais trades du compte virtuel : +10 % avec 4 jours de trading minimum, sans perdre 5 % dans la journée ni 10 % au total. Seuls les trades fermés comptent (FTMO compte aussi les positions en cours).</p>
  </Panel>;
}

export function StrategyChecksPanel() {
  const { ref } = useReference();
  if (!ref?.strategies.length) return null;
  return <Panel title="Chaque stratégie face aux tests" icon={Scale}>
    <ul className="divide-y divide-white/5">{ref.strategies.map(s => { const v = verdictOf({ key: s.key, wins: s.wins, losses: s.losses, streak: s.streak, rSum: s.rSum }); return <li key={s.key} className="py-2 text-sm">
      <span className="flex items-center gap-2 text-white"><span className={`h-2 w-2 rounded-full ${TONE_DOT[v?.level === "ok" ? "green" : v?.level === "warn" || v?.level === "bad" ? "amber" : "gray"]}`} aria-hidden="true" />{s.label} · {v?.short ?? "—"}</span>
      <span className="block text-xs text-violet-100/70">{v?.text ?? "Pas de référence de test."}</span>
    </li>; })}</ul>
  </Panel>;
}

export function NewsPrepPanel() {
  const { ref } = useReference();
  const n = ref?.validation?.news;
  if (!n) return null;
  const Line = ({ x }: { x: { tag: string; n: number; pnl: number; wins: number } }) => <li className="flex items-center justify-between gap-3 py-1.5 text-sm"><span className="text-white">{x.tag}</span><span className="text-right tabular-nums"><span className={tone(x.pnl)}>{eur(x.pnl, true)}</span><span className="ml-2 text-xs text-violet-100/60">{x.n} trade{x.n > 1 ? "s" : ""}{x.n ? `, ${Math.round(x.wins / x.n * 100)} % gagnés` : ""}</span></span></li>;
  return <Panel title="Annonces US : préparation du test de mars" icon={History}>
    <p className="text-xs font-semibold uppercase tracking-wide text-violet-200">Or M15</p>
    <ul className="divide-y divide-white/5">{n.goldM15.tagged.map(x => <Line key={x.tag} x={x} />)}<Line x={n.goldM15.other} /></ul>
    <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-violet-200">Toutes les stratégies</p>
    <ul className="divide-y divide-white/5">{n.all.tagged.map(x => <Line key={x.tag} x={x} />)}<Line x={n.all.other} /></ul>
    <p className="mt-2 text-xs text-violet-100/60">Trades entrés à moins de 30 min d'une annonce officielle (emploi, inflation, Fed) ou de 8 h 30 / 10 h à New York. Simple comptage : le bot n'est pas modifié. En mars, on décidera avec ces chiffres s'il faut un filtre.</p>
  </Panel>;
}
