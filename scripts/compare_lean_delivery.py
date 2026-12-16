"""Recompute trial medians from all alternating samples. Never authorize deployment."""
import json
import math
from pathlib import Path
from statistics import median

ROOT = Path(__file__).resolve().parents[1] / "docs/lean-evidence"


def read(path, order):
    rows = json.loads(path.read_bytes())
    names = [{"A": "control", "B": "core"}[item] for item in order * 3]
    expected = [(name, target) for name in names for target in (15, 30)]
    if [(r["variant"], r["target"]) for r in rows] != expected:
        raise ValueError(f"Incomplete or reordered samples in {path.name}")
    for row in rows:
        if (row["width"], row["height"]) != (640, 360):
            raise ValueError("Changed resolution")
        if row["elapsedMs"] < 6000 or min(row["frames"], row["decoded"], row["bytes"]) <= 0:
            raise ValueError("Missing rendered or decoded frames")
        fps = 1000 * row["frames"] / row["elapsedMs"]
        mse = row["chartMse"]
        if not 0 <= mse <= 255**2:
            raise ValueError("Invalid chart error")
        db = 10 * math.log10(255**2 / max(1e-9, mse))
        if not math.isclose(row["displayedFps"], fps) or not math.isclose(row["chartPsnrDb"], db):
            raise ValueError("Unexpected derived measurement")
    return rows


def summarize(first, second):
    a = read(ROOT/first, "ABBA")
    b = read(ROOT/second, "BAAB")
    results = []
    for order, rows in [("ABBA", a), ("BAAB", b), ("combined", a+b)]:
        for target in (15, 30):
            def measure(field, variant):
                return median(r[field] for r in rows if r["variant"] == variant and r["target"] == target)

            f0, f1 = (measure("displayedFps", variant) for variant in ("control", "core"))
            q0, q1 = (measure("chartPsnrDb", variant) for variant in ("control", "core"))
            results.append(dict(order=order, target=target, samplesPerVariant=len(rows)//4,
                                controlFps=round(f0, 3), coreFps=round(f1, 3), changeFps=round(f1-f0, 3),
                                controlChartDb=round(q0, 3), coreChartDb=round(q1, 3),
                                lowerFps=f1 < f0, lowerChartDb=q1 < q0))
    # A smaller point estimate is a reason to hold the experiment, not proof
    # of causality. Equal medians alone cannot establish hardware parity.
    return dict(samples=len(a+b), rows=results,
                lowerMedianObserved=any(r["lowerFps"] or r["lowerChartDb"] for r in results))


if __name__ == "__main__":
    print(json.dumps({"r8": summarize("frames.json", "frames-b.json"),
                      "preserveHost": summarize("host-abba.json", "host-baab.json")}, indent=2))
