# SentinelDock — Drone Security Analyst Agent

**FlytBase Hiring Assignment: Agentic AI Engineer**
**Candidate:** DEVRAJ MANISH RAI
**Live Dashboard:** https://sentineldock-ai.netlify.app/

SentinelDock is a telemetry-fused autonomous docked-drone security & safety analyst prototype featuring:

- **Telemetry-Fused Perception:** Aligns video frame captions with GPS, altitude, gimbal pitch, groundspeed, wind, battery, and IR lighting mode — resolving geofence zones, day/night policies (`06:00–21:59` vs `22:00–05:59`), and physical **Observation Quality Penalties**.
- **Dual-Path Alerting (Tier-1 Reflex + Tier-2 Context):** Separates deterministic safety recommendations (low battery `<=20%` airborne -> raises a CRITICAL Return-to-Dock recommendation and notifies the operator; wind `>=14 m/s`; smoke/fire; forced entry) from stateful cross-frame tracking (loitering dwell time, repeat vehicle visits, multi-zone escalation, 300s cooldown deduplication). **Advisory only:** this prototype does not execute MAVLink or physical dock flight commands.
- **Hybrid Frame-by-Frame Index:** Real **SQLite FTS5 (BM25)** + **TF-IDF cosine vector** + metadata filters (`time`, `zone`, `category`, `severity`, `lighting`).
- **Interactive Dashboard & Brownie Points:** Light/Dark cockpit UI, procedural aerial HUD, interactive SVG geofence map, **one-sentence AI patrol summary**, **grounded follow-up Q&A with clickable frame citations & abstention**, live custom frame injection, **local MP4/WebM HTML5 Canvas frame extraction** (plus an optional, *unconfigured/untested* BYO Gemini Flash Vision adapter), **Synthetic A/B/C Ablation Lab**, and a **1→500 Dock Scale & Cost Simulator**.

---

## Project Layout

```text
flytbase-drone-security-agent/
├── docs/
│   ├── REPORT.pdf                    # 4-page executive PDF report (upload to Google Drive)
│   ├── FEATURE_SPEC.md               # Value proposition + 3 key requirements + non-goals
│   ├── ARCHITECTURE.md               # Dual-path pipeline, data contracts, scaling & failure modes
│   ├── PROCESS_AND_AI_LOG.md         # Personalized AI workflow, review & bug-fix log
│   ├── VIDEO_SCRIPT_5_TO_8_MIN.md    # Source-verified 7-min voiceover script (80% demo / 20% process)
│   └── FINAL_SUBMISSION_CHECKLIST.md # Verified vs manual-action submission checklist
├── src/
│   ├── drone_agent/                  # Pure Python 3.14 prototype (zero pip deps required!)
│   └── tests/test_drone_agent.py     # 29 unit & regression tests (all passing)
├── web/                              # Deployable React + Vite + TypeScript dashboard (dist/ built)
├── scripts/
│   ├── export_web_data.py            # Single source of truth: Python -> web JSON + artifacts
│   ├── generate_report_pdf.py        # Generates docs/REPORT.pdf via headless Chrome
│   └── verify_ui.py                  # Headless browser visual check script
└── artifacts/
    ├── evaluation_results.json       # Synthetic benchmark output (separated security vs health)
    ├── python_reference.json         # Full Python scenario snapshots for audit parity
    ├── test_results.txt              # Fresh 29/29 unit test run log
    └── sample_cli_output.txt         # Fresh CLI execution log
```

---

## Run Locally (Python Prototype & Tests)

```powershell
$env:PYTHONPATH="src"
python -m unittest discover -s src/tests -v
python -m drone_agent.cli --scenario mixed_24h --mode full_agent
python -m drone_agent.cli --benchmark
```

## Run or Rebuild the Interactive Web Dashboard

```powershell
cd web
npm install
npm run dev      # local dev server
npm run build    # outputs static deployable bundle in web/dist/
```

---

## Synthetic Benchmark Results (4 Deterministic Scenarios, 57 Frames, 10 FP Traps)

*Security/perception alerts are evaluated strictly separately from deterministic drone-health telemetry rules (`R-SAFE-BATTERY`, `R-SAFE-WIND`).*

| Mode                                  | Total Alerts (Sec / Health) |        Sec Prec |         Sec Rec |            Sec F1 |       Health F1 |         FP Traps | Re-ID Visit Error |
| ------------------------------------- | --------------------------: | --------------: | --------------: | ----------------: | --------------: | ---------------: | ----------------: |
| Baseline A (`naive_single_frame`)   |                 50 (41 / 9) |           0.488 |           1.000 |             0.656 |           1.000 |          10 / 10 |                 7 |
| Variant B (`telemetry_gated`)       |                 27 (18 / 9) |           1.000 |           0.900 |             0.947 |           1.000 |           0 / 10 |                 7 |
| **Proposed C (`full_agent`)** |        **14 (9 / 5)** | **1.000** | **1.000** | **1.000\*** | **1.000** | **0 / 10** |       **0** |

*\*Total alerts reduced 72.0% (security alerts 78.0%). F1 = 1.000 reflects deterministic synthetic text inputs — **not** real-world computer vision accuracy. Real-world video evaluation remains future work.*

---

## Submission Status & Next Steps

See [docs/FINAL_SUBMISSION_CHECKLIST.md](docs/FINAL_SUBMISSION_CHECKLIST.md) for the live verification status and remaining manual steps (upload `docs/REPORT.pdf` to Google Drive with public view access, record your 5–8 min voiceover video, and submit the 3 public links including https://sentineldock-ai.netlify.app/ before **Wed, Dec 30, 2026 at 12:16 AM IST**).
