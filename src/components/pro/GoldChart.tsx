import { useEffect, useMemo, useRef, useState } from "react";
import { CandlestickSeries, ColorType, createChart, createSeriesMarkers, LineSeries, LineStyle, type IChartApi, type ISeriesApi, type ISeriesMarkersPluginApi, type IPriceLine, type SeriesMarker, type Time, type UTCTimestamp } from "lightweight-charts";
import { CandlestickChart } from "lucide-react";
import { aggregateBars, CHART_TIMEFRAMES, ema, toParisChartTime, type ChartTimeframe } from "@/lib/pro/candles";
import { dateTime, price } from "@/lib/pro/metrics";
import { useCloud } from "@/lib/pro/cloud-context";
import { Panel } from "./ui";

// Graphique du marché du compte affiché (or, EUR/USD, USD/JPY, GBP/USD) : bougies enregistrées par le moteur (aucun crédit Twelve Data en plus), EMA 20/50,
// lignes entrée / SL / TP des positions PAPER ouvertes. Heure de Paris.

const SYMBOL_NAME: Record<string, string> = { "XAU/USD": "Or", "EUR/USD": "Euro / Dollar", "USD/JPY": "Dollar / Yen", "GBP/USD": "Livre / Dollar" };

/** Position à dessiner (entrée, SL, TP) quand le graphique montre plusieurs comptes du même marché. */
export interface ChartPosition { side: number; entry: number; sl: number; tp: number; entryTime: number; label?: string }

export default function GoldChart({ height = 360, compact = false, positions: shown }: { height?: number; compact?: boolean; positions?: ChartPosition[] }) {
  const { market: loaded, marketError, gold, chartSymbol } = useCloud();
  // Bougies d'un autre marché (changement de compte en cours) : jamais affichées sous le nom de ce compte.
  const symbol = chartSymbol;
  const market = loaded && loaded.symbol === symbol ? loaded : null;
  const positionsHere = gold && gold.rules.symbol === symbol ? gold : null;
  // Positions affichées : celles passées par la page (tous les comptes de ce marché), sinon celles du compte choisi.
  const ownPositions = positionsHere?.positions;
  const openHere: ChartPosition[] = useMemo(() => shown ?? (ownPositions ?? []).map(p => ({ ...p, side: p.side ?? 1 })), [shown, ownPositions]);
  const [timeframe, setTimeframe] = useState<ChartTimeframe>("M15");
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const series = useRef<{ candles: ISeriesApi<"Candlestick">; ema20: ISeriesApi<"Line">; ema50: ISeriesApi<"Line"> } | null>(null);
  const lines = useRef<IPriceLine[]>([]);
  const markers = useRef<ISeriesMarkersPluginApi<Time> | null>(null);

  const bars = useMemo(() => market ? aggregateBars(market.candles, timeframe) : [], [market, timeframe]);
  const last = bars[bars.length - 1];
  const prev = bars[bars.length - 2];
  const ema20 = useMemo(() => ema(bars, 20), [bars]);
  const ema50 = useMemo(() => ema(bars, 50), [bars]);

  useEffect(() => {
    if (!box.current) return;
    const instance = createChart(box.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: "#b8aedc", fontSize: 11, attributionLogo: false },
      grid: { vertLines: { color: "rgba(139,92,246,0.07)" }, horzLines: { color: "rgba(139,92,246,0.07)" } },
      rightPriceScale: { borderColor: "rgba(139,92,246,0.2)" },
      timeScale: { borderColor: "rgba(139,92,246,0.2)", timeVisible: true, secondsVisible: false },
      crosshair: { vertLine: { color: "rgba(167,139,250,0.4)" }, horzLine: { color: "rgba(167,139,250,0.4)" } },
    });
    series.current = {
      candles: instance.addSeries(CandlestickSeries, { upColor: "#22c55e", downColor: "#f43f5e", borderVisible: false, wickUpColor: "#22c55e", wickDownColor: "#f43f5e" }),
      ema20: instance.addSeries(LineSeries, { color: "#60a5fa", lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false }),
      ema50: instance.addSeries(LineSeries, { color: "#c084fc", lineWidth: 2, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false }),
    };
    chart.current = instance;
    markers.current = createSeriesMarkers(series.current.candles, []);
    return () => { instance.remove(); chart.current = null; series.current = null; lines.current = []; markers.current = null; };
    // Graphique recréé à chaque changement de marché : échelle de prix, zoom et flèches repartent de zéro
    // (un zoom fait sur EUR/USD, vers 1,08, laissait l'or, vers 3 700, hors de l'écran).
  }, [symbol]);

  useEffect(() => {
    const s = series.current;
    if (!s) return;
    const at = (t: number) => toParisChartTime(t) as UTCTimestamp;
    // Décimales du marché : 5 pour EUR/USD et GBP/USD, 3 pour USD/JPY, 2 pour l'or.
    const precision = symbol === "EUR/USD" || symbol === "GBP/USD" ? 5 : symbol === "USD/JPY" ? 3 : 2;
    const priceFormat = { type: "price" as const, precision, minMove: 1 / 10 ** precision };
    s.candles.applyOptions({ priceFormat }); s.ema20.applyOptions({ priceFormat }); s.ema50.applyOptions({ priceFormat });
    s.candles.setData(bars.map(b => ({ time: at(b.time), open: b.open, high: b.high, low: b.low, close: b.close })));
    s.ema20.setData(ema20.map(p => ({ time: at(p.time), value: p.value })));
    s.ema50.setData(ema50.map(p => ({ time: at(p.time), value: p.value })));
    // Échelle automatique élargie aux niveaux des positions ouvertes : entrée, SL et TP toujours visibles à l'écran.
    const levels = openHere.flatMap(p => [p.entry, p.sl, p.tp]).filter(v => Number.isFinite(v));
    s.candles.applyOptions({ autoscaleInfoProvider: (original: () => { priceRange: { minValue: number; maxValue: number } } | null) => {
      const r = original();
      if (!r || !levels.length) return r;
      return { ...r, priceRange: { minValue: Math.min(r.priceRange.minValue, ...levels), maxValue: Math.max(r.priceRange.maxValue, ...levels) } };
    } });
    for (const line of lines.current) s.candles.removePriceLine(line);
    lines.current = openHere.flatMap(p => {
      const tag = p.label ? ` ${p.label}` : "";
      return [
        s.candles.createPriceLine({ price: p.entry, color: "#e9e5ff", lineWidth: 2, lineStyle: LineStyle.Dotted, axisLabelVisible: true, title: `${p.side === 1 ? "Achat" : "Vente"}${tag}` }),
        s.candles.createPriceLine({ price: p.sl, color: "#f43f5e", lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: `SL${tag}` }),
        s.candles.createPriceLine({ price: p.tp, color: "#22c55e", lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: `TP${tag}` }),
      ];
    });
    // Flèches d'entrée et de sortie des trades du bot, calées sur la bougie de l'unité affichée.
    if (markers.current && bars.length) {
      const first = bars[0].time;
      const snap = (ms: number) => {
        const t = Math.floor(ms / 1000);
        if (t < first) return null;
        let lo = 0, hi = bars.length - 1;
        while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (bars[mid].time <= t) lo = mid; else hi = mid - 1; }
        return at(bars[lo].time);
      };
      const list: SeriesMarker<Time>[] = [];
      for (const p of [...(positionsHere?.trades ?? []), ...openHere]) {
        const time = snap(p.entryTime);
        if (time !== null) list.push({ time, position: p.side === 1 ? "belowBar" : "aboveBar", shape: p.side === 1 ? "arrowUp" : "arrowDown", color: p.side === 1 ? "#22c55e" : "#f43f5e", text: p.side === 1 ? "BUY" : "SELL" });
      }
      for (const t of positionsHere?.trades ?? []) {
        const time = snap(t.exitTime);
        if (time !== null) list.push({ time, position: "inBar", shape: "circle", color: t.pnlEUR >= 0 ? "#34d399" : "#fb7185", text: `${t.pnlEUR >= 0 ? "+" : ""}${Math.round(t.pnlEUR)}€` });
      }
      markers.current.setMarkers(list.sort((a, b) => (a.time as number) - (b.time as number)));
    }
  }, [symbol, bars, ema20, ema50, openHere, positionsHere?.trades]);

  // Vue par défaut : les dernières bougies seulement (zoom et défilement libres ensuite).
  useEffect(() => {
    const scale = chart.current?.timeScale();
    if (!scale || !bars.length) return;
    const visible = { M15: 120, M30: 100, H4: 90, D1: 60 }[timeframe];
    scale.setVisibleLogicalRange({ from: Math.max(0, bars.length - visible), to: bars.length + 3 });
    chart.current?.priceScale("right").applyOptions({ autoScale: true });
  }, [symbol, timeframe, bars.length]);

  const change = last && prev ? last.close - prev.close : null;
  const digits = symbol === "EUR/USD" || symbol === "GBP/USD" ? 5 : symbol === "USD/JPY" ? 3 : 2;
  return <Panel className="overflow-hidden">
    <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        <span className="rounded-xl bg-amber-400/15 p-2 text-amber-300"><CandlestickChart size={18} /></span>
        <div>
          <p className="text-sm font-semibold text-white">{symbol} <span className="font-normal text-violet-200/60">· {SYMBOL_NAME[symbol]} · {timeframe}</span></p>
          <p className="text-lg font-semibold tabular-nums text-white">{price(last?.close)}
            {change != null && <span className={`ml-2 text-xs font-medium ${change >= 0 ? "text-emerald-400" : "text-rose-400"}`}>{change >= 0 ? "+" : ""}{change.toLocaleString("fr-FR", { minimumFractionDigits: digits, maximumFractionDigits: digits })} ({change >= 0 ? "+" : ""}{(change / prev!.close * 100).toFixed(2)} %)</span>}
          </p>
        </div>
      </div>
      <div role="tablist" aria-label="Unité de temps" className="flex rounded-xl border border-violet-500/20 bg-black/20 p-1">
        {CHART_TIMEFRAMES.map(tf => <button key={tf} role="tab" aria-selected={tf === timeframe} onClick={() => setTimeframe(tf)}
          className={`min-h-9 rounded-lg px-3 text-xs font-semibold ${tf === timeframe ? "bg-violet-600 text-white" : "text-violet-200/70 hover:text-white"}`}>{tf}</button>)}
      </div>
    </div>
    {!compact && <div className="mb-2 flex gap-4 text-[11px]">
      <span className="text-blue-400">● EMA 20 <span className="tabular-nums">{price(ema20[ema20.length - 1]?.value)}</span></span>
      <span className="text-fuchsia-400">● EMA 50 <span className="tabular-nums">{price(ema50[ema50.length - 1]?.value)}</span></span>
    </div>}
    <div className="relative" style={{ height }}>
      <div ref={box} className="absolute inset-0" />
      {!bars.length && <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-xs text-violet-100/60">
        {marketError || (loaded === null || loaded.symbol !== symbol ? `Chargement du graphique ${symbol}…` : "Aucune bougie enregistrée pour l’instant. Le graphique se remplit au prochain cycle du moteur (toutes les 15 min).")}
      </div>}
    </div>
    <p className="mt-2 text-[11px] text-violet-200/50">Source : Twelve Data, bougies enregistrées par le moteur · dernière bougie M15 {dateTime(market?.lastBar)} · heure de Paris · mise à jour toutes les 15 min</p>
  </Panel>;
}
