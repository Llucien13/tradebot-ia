import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Activity, Cloud, LogOut, RefreshCw, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  clearCloudPaperSession,
  readCloudPaperJournal,
  readCloudPaperSession,
  readCloudPaperState,
  setCloudPaperRunning,
  setupGoldM15CloudPaper,
  signInCloudPaper,
  type CloudPaperSession,
  type CloudPaperSnapshot,
} from "@/lib/cloud-paper-api";
import { GOLD_M15_CAPITAL_OPTIONS, goldCapitalSchema, isGoldM15State } from "@/lib/paper/gold-m15-model";
import GoldM15CloudPanel from "@/components/cloud/GoldM15CloudPanel";

type CloudEvent = Awaited<ReturnType<typeof readCloudPaperJournal>>[number];

function formatMoney(value: number | null | undefined) {
  return value == null || !Number.isFinite(value)
    ? "—"
    : new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(value);
}

function formatDate(value: string | number | null | undefined) {
  if (value == null) return "—";
  const date = typeof value === "number" ? new Date(value) : new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" });
}

export default function CloudPaperPage() {
  const [session, setSession] = useState<CloudPaperSession | null>(null);
  const [snapshot, setSnapshot] = useState<CloudPaperSnapshot | null>(null);
  const [journal, setJournal] = useState<CloudEvent[]>([]);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [capital, setCapital] = useState("20000");
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const cycleAgeMs = snapshot?.lastCycleAt ? Date.now() - Date.parse(snapshot.lastCycleAt) : null;
  const cycleFresh = cycleAgeMs !== null && cycleAgeMs >= 0 && cycleAgeMs <= 90 * 60 * 1000;
  const goldState = snapshot?.state && isGoldM15State(snapshot.state) ? snapshot.state : null;
  const legacyState = snapshot?.state && !isGoldM15State(snapshot.state) ? snapshot.state : null;
  const legacyStrategyName = snapshot?.strategy && "enabled" in snapshot.strategy ? snapshot.strategy.name : "Stratégie";

  const refresh = useCallback(async (activeSession: CloudPaperSession) => {
    setRefreshing(true);
    try {
      const [nextSnapshot, nextJournal] = await Promise.all([
        readCloudPaperState(activeSession),
        readCloudPaperJournal(activeSession),
      ]);
      setSnapshot(nextSnapshot);
      setJournal(nextJournal);
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Lecture du Cloud PAPER impossible.");
      if (reason instanceof Error && reason.message.includes("Session Cloud expirée")) setSession(null);
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void readCloudPaperSession().then(stored => {
      if (active && stored) setSession(stored);
    }).catch(reason => {
      if (active) setError(reason instanceof Error ? reason.message : "Vérification de la session Cloud impossible.");
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!session) {
      setSnapshot(null);
      setJournal([]);
      return;
    }
    let active = true;
    const load = async () => {
      if (!active) return;
      await refresh(session);
    };
    void load();
    const timer = window.setInterval(() => { void load(); }, 30000);
    return () => { active = false; window.clearInterval(timer); };
  }, [session, refresh]);

  async function login(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      setSession(await signInCloudPaper(email.trim(), password));
      setPassword("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Connexion Cloud impossible.");
    } finally {
      setBusy(false);
    }
  }

  async function configure(event: FormEvent | null, migrateLegacy = false) {
    event?.preventDefault();
    if (!session) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await setupGoldM15CloudPaper(session, goldCapitalSchema.parse(Number(capital)), migrateLegacy);
      setNotice(`${result.migrated ? "Compte migré vers GOLD M15 (ancien état archivé dans le compte)" : "Compte GOLD M15 créé"} à ${formatMoney(result.initialCapital)}. Le moteur reste arrêté jusqu’au démarrage manuel.`);
      await refresh(session);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Configuration Cloud PAPER impossible.");
    } finally {
      setBusy(false);
    }
  }

  async function control(running: boolean) {
    if (!session || snapshot?.revision == null) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await setCloudPaperRunning(session, running, snapshot.revision);
      setNotice(running ? "PAPER Cloud démarré. LIVE reste désactivé, aucun ordre réel." : "Nouvelles entrées PAPER mises en pause.");
      await refresh(session);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Commande Cloud PAPER refusée.");
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    setBusy(true);
    setError("");
    try {
      await clearCloudPaperSession();
      setSession(null);
      setSnapshot(null);
      setJournal([]);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Déconnexion Cloud impossible.");
    } finally {
      setBusy(false);
    }
  }

  return <main className="min-h-screen bg-slate-950 px-4 py-6 text-slate-100 sm:px-8">
    <div className="mx-auto max-w-5xl space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-5">
        <div className="flex items-center gap-3">
          <span className="rounded-2xl border border-cyan-400/20 bg-cyan-400/10 p-3 text-cyan-300"><Cloud size={22} /></span>
          <div><p className="text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300">TradeBot IA</p><h1 className="mt-1 text-2xl font-semibold">PAPER Cloud</h1></div>
        </div>
        <span className="flex items-center gap-2 rounded-full border border-emerald-400/20 bg-emerald-400/5 px-3 py-2 text-[11px] font-semibold text-emerald-300"><ShieldCheck size={14} />LIVE OFF · AUCUN ORDRE RÉEL</span>
      </header>

      <p className="rounded-xl border border-slate-700 bg-slate-900 p-4 text-sm leading-relaxed text-slate-300">
        Moteur Cloud GOLD M15 (stratégie de référence figée), exécuté automatiquement côté serveur toutes les 15 minutes. Capital PAPER par défaut : 20 000 €. Le moteur reste arrêté tant qu’il n’est pas démarré explicitement. Aucun ordre réel n’est jamais envoyé.
      </p>

      {error && <p role="alert" className="rounded-xl border border-rose-400/30 bg-rose-400/5 p-4 text-sm text-rose-200">{error}</p>}
      {notice && <p role="status" className="rounded-xl border border-cyan-400/30 bg-cyan-400/5 p-4 text-sm text-cyan-100">{notice}</p>}

      {!session ? <form onSubmit={login} className="mx-auto max-w-lg space-y-4 rounded-2xl border border-slate-800 bg-slate-900 p-5 sm:p-7">
        <h2 className="text-lg font-semibold">Connexion au compte Cloud</h2>
        <p className="text-sm text-slate-400">Le compte d’accès doit être créé dans le fournisseur d’authentification choisi. Le mot de passe n’est pas enregistré par cette application.</p>
        <label className="block text-sm text-slate-300">E-mail<input required type="email" autoComplete="username" value={email} onChange={event => setEmail(event.target.value)} className="mt-2 min-h-11 w-full rounded-xl border border-slate-700 bg-slate-950 px-3" /></label>
        <label className="block text-sm text-slate-300">Mot de passe<input required type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} className="mt-2 min-h-11 w-full rounded-xl border border-slate-700 bg-slate-950 px-3" /></label>
        <Button type="submit" disabled={busy} className="min-h-11 w-full rounded-xl">{busy ? "Connexion…" : "Se connecter"}</Button>
      </form> : <>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm text-slate-300"><Activity size={16} className={snapshot?.running && cycleFresh ? "text-emerald-300" : "text-amber-300"} />{snapshot?.running && cycleFresh ? "Dernier cycle cloud récent" : snapshot?.running ? "Cycle cloud ancien ou non confirmé" : "Moteur arrêté ou en attente de configuration"}</div>
          <div className="flex gap-2">
            <Button variant="outline" disabled={refreshing || busy} onClick={() => void refresh(session)} className="min-h-11 rounded-xl border-slate-700 bg-transparent"><RefreshCw size={15} className={`mr-2 ${refreshing ? "animate-spin" : ""}`} />Actualiser</Button>
            <Button variant="outline" onClick={signOut} className="min-h-11 rounded-xl border-slate-700 bg-transparent"><LogOut size={15} className="mr-2" />Quitter</Button>
          </div>
        </div>

        {snapshot?.configured && goldState ? <GoldM15CloudPanel state={goldState} revision={snapshot.revision} lastCycleAt={snapshot.lastCycleAt} busy={busy} onToggle={running => void control(running)} />
        : snapshot?.configured && legacyState?.account ? <>
          <section className="space-y-3 rounded-2xl border border-amber-400/30 bg-amber-400/5 p-5 text-sm text-amber-100">
            <h2 className="font-semibold">Ancien moteur Cloud (1h / 4h)</h2>
            <p>Ce compte utilise l’ancien moteur. Pour passer à GOLD M15, mettez-le en pause sans position ouverte : son état complet est conservé en archive dans le compte, rien n’est supprimé.</p>
            <div className="flex flex-wrap items-center gap-3">
              <select value={capital} onChange={event => setCapital(event.target.value)} className="min-h-11 rounded-xl border border-slate-700 bg-slate-950 px-3 font-mono text-slate-100">{GOLD_M15_CAPITAL_OPTIONS.map(value => <option key={value} value={value}>{formatMoney(value)}</option>)}</select>
              <Button disabled={busy || legacyState.running || !!legacyState.position || !!legacyState.pending} onClick={() => void configure(null, true)} className="min-h-11 rounded-xl">Migrer vers GOLD M15 (moteur arrêté)</Button>
            </div>
          </section>
          <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ["Capital initial", formatMoney(legacyState.account.initialCapital)],
              ["Solde PAPER", formatMoney(legacyState.cash)],
              ["P&L réalisé", formatMoney(legacyState.cash! - legacyState.account.initialCapital)],
              ["Trades clôturés", String(legacyState.trades.length)],
              ["Position ouverte", legacyState.position ? legacyState.position.direction : "Aucune"],
            ].map(([label, value]) => <div key={label} className="rounded-2xl border border-slate-800 bg-slate-900 p-4"><p className="text-xs text-slate-400">{label}</p><p className="mt-2 text-xl font-semibold tabular-nums">{value}</p></div>)}
          </section>
          {legacyState.position && <section className="rounded-2xl border border-cyan-400/20 bg-cyan-400/5 p-5">
            <h2 className="font-semibold">Position PAPER ouverte</h2>
            <dl className="mt-4 grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
              {[["Entrée", legacyState.position.entry], ["Stop-loss", legacyState.position.sl], ["Take-profit", legacyState.position.tp], ["Volume", `${legacyState.position.lots} lot(s)`], ["Risque initial", formatMoney(legacyState.position.riskMoney)], ["Ouverture", formatDate(legacyState.position.entryTime)]].map(([label, value]) => <div key={label}><dt className="text-xs text-slate-400">{label}</dt><dd className="mt-1 font-mono">{value}</dd></div>)}
            </dl>
          </section>}
          <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-800 bg-slate-900 p-5">
            <div><h2 className="font-semibold">{legacyStrategyName}</h2><p className="mt-1 text-sm text-slate-400">XAU/USD · 1h / 4h · révision {snapshot.revision}</p><p className="mt-1 text-xs text-slate-500">Dernier cycle serveur validé : {formatDate(snapshot.lastCycleAt)} · dernières bougies : {formatDate(legacyState.fetchedAt)}</p></div>
            <Button disabled={busy} onClick={() => void control(!snapshot.running)} className={`min-h-11 rounded-xl ${snapshot.running ? "border border-slate-600 bg-slate-800 text-white" : ""}`}>
              {snapshot.running ? "Pause des nouvelles entrées" : "Démarrer PAPER Cloud"}
            </Button>
          </section>
          {legacyState.position && <p role="status" className="rounded-xl border border-amber-400/30 bg-amber-400/5 p-4 text-sm text-amber-100">Une position PAPER est ouverte. Une pause bloque les nouvelles entrées mais le cycle cloud continue à gérer cette position.</p>}
        </> : !snapshot ? <p role="status" className="rounded-xl border border-slate-800 bg-slate-900 p-5 text-sm text-slate-300">Chargement de l’état Cloud…</p> : <form onSubmit={event => void configure(event)} className="space-y-5 rounded-2xl border border-slate-800 bg-slate-900 p-5 sm:p-7">
          <div><h2 className="text-lg font-semibold">Créer le compte PAPER Cloud GOLD M15</h2><p className="mt-1 text-sm text-slate-400">Stratégie de référence figée (frozen.py) : GOLD M15, TP 2,5R, risque 0,5 %, expiration 32 bougies, coûts spread 0,30 / slippage 0,05 / commission 3 $ par lot et par sens. Les paramètres sont fixes et enregistrés avec le compte.</p></div>
          <label className="block max-w-xs text-sm text-slate-300">Capital initial (€)<select required value={capital} onChange={event => setCapital(event.target.value)} className="mt-2 min-h-11 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 font-mono">{GOLD_M15_CAPITAL_OPTIONS.map(value => <option key={value} value={value}>{formatMoney(value)}</option>)}</select></label>
          <Button type="submit" disabled={busy} className="min-h-11 rounded-xl">{busy ? "Création…" : "Créer le compte (moteur arrêté)"}</Button>
        </form>}

        <section className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
          <h2 className="text-lg font-semibold">Journal Cloud</h2>
          <p className="mt-1 text-sm text-slate-400">Signaux et événements de position persistés côté serveur.</p>
          {!journal.length ? <p className="mt-4 rounded-xl border border-dashed border-slate-700 p-5 text-sm text-slate-400">Aucun événement Cloud PAPER enregistré.</p> : <ol className="mt-4 divide-y divide-slate-800">{journal.map(item => <CloudJournalItem key={item.event_id} item={item} />)}</ol>}
        </section>
      </>}
      <footer className="border-t border-slate-800 pt-4 text-xs leading-relaxed text-slate-500">PAPER uniquement. Aucune route d’ordre broker n’est appelée. L’accès mobile requiert un déploiement HTTPS, une session dédiée et la configuration serveur des secrets.</footer>
    </div>
  </main>;
}

function CloudJournalItem({ item }: { item: CloudEvent }) {
  const payload = item.payload as { direction?: string; pnl?: number; entry?: number; exit?: number; lots?: number; name?: string; sl?: number; tp?: number; initialSL?: number; initialTP?: number };
  return <li className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0">
    <div><p className="text-sm font-medium">{item.event_type.replace(/_/g, " ")}{payload.direction ? ` · ${payload.direction}` : ""}{payload.name ? ` · ${payload.name}` : ""}</p><p className="mt-1 text-xs text-slate-400">{formatDate(item.occurred_at)}{payload.lots != null ? ` · ${payload.lots} lot(s)` : ""}{payload.entry != null ? ` · entrée ${payload.entry}` : ""}{payload.exit != null ? ` · sortie ${payload.exit}` : ""}{(payload.sl ?? payload.initialSL) != null ? ` · SL ${payload.sl ?? payload.initialSL}` : ""}{(payload.tp ?? payload.initialTP) != null ? ` · TP ${payload.tp ?? payload.initialTP}` : ""}</p></div>
    {payload.pnl != null && <span className={`font-semibold tabular-nums ${payload.pnl >= 0 ? "text-emerald-300" : "text-rose-300"}`}>{formatMoney(payload.pnl)}</span>}
  </li>;
}
