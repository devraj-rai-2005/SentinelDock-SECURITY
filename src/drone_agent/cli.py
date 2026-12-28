"""Command-line demo runner for SentinelDock Python prototype."""

from __future__ import annotations

import argparse
import sys

from .evaluation import run_full_benchmark
from .index import SearchQuery
from .pipeline import DroneSecurityAgent
from .scenarios import build_scenarios


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="SentinelDock — Drone Security Analyst Agent CLI")
    parser.add_argument("--scenario", default="mixed_24h", help="Scenario ID (mixed_24h, adversarial_fp, night_intrusion, safety_emergency)")
    parser.add_argument("--mode", default="full_agent", choices=("naive_single_frame", "telemetry_gated", "full_agent"))
    parser.add_argument("--search", default="show all truck events", help="Sample hybrid index search query")
    parser.add_argument("--ask", default="How many times did the blue Ford F150 enter?", help="Sample grounded Q&A question")
    parser.add_argument("--benchmark", action="store_true", help="Run full A/B/C ablation benchmark")
    args = parser.parse_args(argv)

    if args.benchmark:
        report = run_full_benchmark()
        print("=== SENTINELDOCK ABLATION BENCHMARK (4 SCENARIOS, 57 FRAMES) ===")
        for mode, m in report["aggregate"].items():
            print(
                f"{mode:20s} | Alerts={m['total_alerts_emitted']:2d} | P={m['precision']:.3f} | "
                f"R={m['recall']:.3f} | F1={m['f1']:.3f} | Traps={m['false_positive_traps_triggered']}/{m['false_positive_traps_total']} | "
                f"ReID_Err={m['reid_error_count']}"
            )
        print("Headline:", report["headline"])
        return 0

    scenarios = build_scenarios()
    if args.scenario not in scenarios:
        print(f"Unknown scenario '{args.scenario}'. Options: {list(scenarios)}", file=sys.stderr)
        return 1

    spec = scenarios[args.scenario]
    agent = DroneSecurityAgent(mode=args.mode)
    try:
        res = agent.run_scenario(args.scenario, spec.frames)
        print(f"=== {spec.title} [{args.mode}] ===")
        print("ONE-SENTENCE SUMMARY:", res.summary)
        print(f"\n--- EVENT LOGS ({len(res.logs)}) ---")
        for line in res.logs:
            print("  •", line)
        print(f"\n--- ALERTS ({len(res.alerts)}) ---")
        for a in res.alerts:
            esc = f" [ESCALATED from {a.escalated_from}]" if a.escalated_from else ""
            print(f"  [{a.severity:8s}] {a.alert_id} ({a.rule_id}) {a.message}{esc}")
            print(f"             Action: {a.recommended_action}")
        print(f"\n--- UNIQUE ENTITY TRACKS ({len(res.tracks)}) ---")
        for t in res.tracks:
            print(f"  {t.entity_id} {t.canonical_name}: {t.visit_count} visit(s), {t.sightings_count} sighting(s), zones={t.zone_history}")
        print(f"\n--- HYBRID SEARCH: '{args.search}' ---")
        for h in agent.search(SearchQuery(text=args.search, limit=5)):
            print(f"  F#{h.frame.frame_id:02d} ({h.frame.timestamp[:5]}) [{h.total_score:.2f} = bm25:{h.bm25_score:.2f} vec:{h.vector_score:.2f}] {h.frame.raw_description}")
        print(f"\n--- GROUNDED Q&A: '{args.ask}' ---")
        ans = agent.ask(args.ask)
        print(f"  [{ans.confidence}] {ans.answer}")
        print("  Citations:", [c["label"] for c in ans.citations])
    finally:
        agent.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
