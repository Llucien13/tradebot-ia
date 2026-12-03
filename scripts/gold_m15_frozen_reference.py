"""Reference GOLD M15 signals produced by src/ftmo/frozen.py itself. PAPER ONLY.

frozen.py is imported unchanged. Its module-level `exec` is wrapped only to keep the
namespace it builds, so the full go/DIST arrays can be exported instead of the last bar.
The export is then cross-checked against direct frozen_signal() calls on truncated frames.

Input: the MT5 candles archived in src/ftmo/reference/TradeBot_FTMO_20K_EUR_Backtest_PAPER_2025_2026.zip
Output: scripts/fixtures/gold-m15-frozen-signals.json (read by scripts/gold-m15-parity-checks.mjs)
Usage: python scripts/gold_m15_frozen_reference.py
"""
import builtins
import hashlib
import io
import json
import sys
import zipfile
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
ARCHIVE = ROOT / "src" / "ftmo" / "reference" / "TradeBot_FTMO_20K_EUR_Backtest_PAPER_2025_2026.zip"
OUT = ROOT / "scripts" / "fixtures" / "gold-m15-frozen-signals.json"
sys.path.insert(0, str(ROOT / "src" / "ftmo"))
import frozen  # noqa: E402  (source of truth, not modified)


def load(archive, tf):
    # Same parsing as recherche_m15.load(), reading the archived CSV instead of lab/donnees.
    d = pd.read_csv(io.BytesIO(archive.read(f"lab/donnees/{tf}.csv")), sep="\t")
    d.columns = [s.strip("<>").lower() for s in d.columns]
    d["datetime"] = pd.to_datetime(d["date"] + " " + d["time"], format="%Y.%m.%d %H:%M:%S") if "time" in d else pd.to_datetime(d["date"], format="%Y.%m.%d")
    return d.set_index("datetime").sort_index()[["open", "high", "low", "close"]].astype("float32")


captured = []


def capturing_exec(code, env, *rest):
    captured.append(env)
    return builtins.exec(code, env, *rest)


def main():
    with zipfile.ZipFile(ARCHIVE) as archive:
        frames = {tf: load(archive, tf) for tf in ("m15", "m30", "h1", "h4", "d1")}
    frozen.exec = capturing_exec
    try:
        last = frozen.frozen_signal(frames)
    finally:
        del frozen.exec
    env = captured[-1]
    go = env["masked"](("EMA50_200", "M30_CONFIRM"))
    dist = env["DIST"]
    idx = env["idx"]
    if (int(go[-1]), float(dist[-1]), idx[-1]) != last:
        raise SystemExit("Export incoherent avec frozen_signal() sur la derniere bougie.")

    # Cross-check: frozen_signal() on frames cut at bar i must give the exported value at i.
    nonzero = np.flatnonzero(go)
    picks = sorted(set([int(x) for x in nonzero[:: max(1, len(nonzero) // 6)][:6]] + [len(idx) // 3, len(idx) // 2, len(idx) - 500]))
    checked = []
    for i in picks:
        t = idx[i]
        cut = {tf: (f.loc[:t] if tf == "m15" else f.loc[: t]) for tf, f in frames.items()}
        side, distance, stamp = frozen.frozen_signal(cut)
        if stamp != t or side != int(go[i]) or (side and abs(distance - float(dist[i])) > 1e-4):
            raise SystemExit(f"Ecart frozen_signal tronque a {t}: {side},{distance} vs {int(go[i])},{float(dist[i])}")
        checked.append(str(t))

    signals = [{"t": str(idx[i]), "go": int(go[i]), "dist": round(float(dist[i]), 6)} for i in nonzero]
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({
        "source": "src/ftmo/frozen.py (masked EMA50_200 + M30_CONFIRM on break8 / H4_D1_mom / ATR x2.5)",
        "archive": ARCHIVE.name,
        "archiveSha256": hashlib.sha256(ARCHIVE.read_bytes()).hexdigest(),
        "timeLabels": "MT5 server time, as in the archived CSV",
        "bars": int(len(idx)),
        "first": str(idx[0]),
        "last": str(idx[-1]),
        "long": int((go == 1).sum()),
        "short": int((go == -1).sum()),
        "truncationChecks": checked,
        "signals": signals,
    }, indent=1) + "\n", encoding="utf-8")
    print(f"{len(idx)} bougies M15, {len(signals)} signaux ({int((go == 1).sum())} achats / {int((go == -1).sum())} ventes), {len(checked)} controles tronques OK -> {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
