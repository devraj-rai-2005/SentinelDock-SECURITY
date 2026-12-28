"""Exports Python scenarios, zones, and real evaluation benchmarks to the web app & artifacts."""

from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "src"
if str(SRC) not in sys.path:
    sys.path.insert(0, str(SRC))

from drone_agent.evaluation import ABLATION_MODES, run_full_benchmark
from drone_agent.pipeline import DroneSecurityAgent
from drone_agent.scenarios import build_scenarios
from drone_agent.zones import OUTSIDE_ZONE, PROPERTY_BOUNDARY_RADIUS_M, PROPERTY_ORIGIN_LAT, PROPERTY_ORIGIN_LON, PROPERTY_ZONES
from dataclasses import asdict


def main() -> None:
    scenarios = build_scenarios()
    benchmark = run_full_benchmark()

    # Export canonical Python results for every scenario & mode so UI can inspect exact parity
    scenario_payloads = []
    ref_payloads: dict[str, object] = {}
    for sid, spec in scenarios.items():
        mode_outputs = {}
        for mode in ABLATION_MODES:
            agent = DroneSecurityAgent(mode=mode)
            try:
                res = agent.run_scenario(sid, spec.frames)
                mode_outputs[mode] = res.to_dict()
            finally:
                agent.close()
        scenario_payloads.append(
            {
                **spec.to_meta(),
                "frames": [f.to_dict() for f in spec.frames],
            }
        )
        # Keep full Python outputs in artifacts/python_reference.json for parity testing
        ref_payloads[sid] = mode_outputs

    out_data = {
        "meta": {
            "system_name": "SentinelDock",
            "version": "1.0.0",
            "generated_by": "scripts/export_web_data.py",
            "origin": {"lat": PROPERTY_ORIGIN_LAT, "lon": PROPERTY_ORIGIN_LON, "boundary_radius_m": PROPERTY_BOUNDARY_RADIUS_M},
        },
        "zones": [asdict(z) for z in PROPERTY_ZONES] + [asdict(OUTSIDE_ZONE)],
        "scenarios": scenario_payloads,
        "benchmark": benchmark,
    }

    artifacts_dir = ROOT / "artifacts"
    artifacts_dir.mkdir(parents=True, exist_ok=True)
    (artifacts_dir / "evaluation_results.json").write_text(json.dumps(benchmark, indent=2), encoding="utf-8")
    (artifacts_dir / "python_reference.json").write_text(json.dumps(ref_payloads, indent=2), encoding="utf-8")

    web_data_dir = ROOT / "web" / "src" / "data"
    web_data_dir.mkdir(parents=True, exist_ok=True)
    (web_data_dir / "engineData.json").write_text(json.dumps(out_data, indent=2), encoding="utf-8")

    print("Exported artifacts/evaluation_results.json and web/src/data/engineData.json")
    print("Headline synthetic benchmark:", json.dumps(benchmark["headline"], indent=2))
    for mode, m in benchmark["aggregate"].items():
        print(
            f"  {mode:20s}: total={m['total_alerts_emitted']:2d} (sec={m['security_alerts_emitted']:2d}, health={m['drone_health_alerts_emitted']:2d}) "
            f"SecP={m['precision']:.3f} SecR={m['recall']:.3f} SecF1={m['f1']:.3f} "
            f"HealthF1={m['health_f1']:.3f} traps={m['false_positive_traps_triggered']}/{m['false_positive_traps_total']} reid_err={m['reid_error_count']}"
        )


if __name__ == "__main__":
    main()
