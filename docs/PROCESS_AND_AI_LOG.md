# Engineering Process & AI Tool Usage Log

**Live Deployed Dashboard:** https://sentineldock-ai.netlify.app/  
**Author:** DEVRAJ  
**AI Tools Used:** Google Antigravity and ChatGPT

---

## 1. How the Original Problem Was Decomposed

Before generating code, I reviewed the FlytBase assignment requirements and planned a modular drone security analyst combining:
- Video frame observations synchronized with flight telemetry (`lat`, `lon`, `altitude_m`, `yaw_deg`, `gimbal_pitch_deg`, `groundspeed_mps`, `wind_mps`, `battery_pct`, `lighting_mode`, `dock_state`).
- Geofencing with dynamic day/night operational policies (`06:00–21:59` vs `22:00–05:59`).
- Stateful entity tracking (repeat visits, parked/orbited deduplication, twin-vehicle disambiguation, and cross-zone movement).
- Two-tier security and safety alerting (Tier-1 deterministic reflex rules vs. Tier-2 contextual tracking and cooldown deduplication).
- Searchable frame-by-frame evidence indexing (SQLite FTS5 BM25 + TF-IDF cosine similarity + metadata filters) and citation-grounded Analyst Q&A with abstention.
- Reproducible ablation evaluation across 4 deterministic synthetic scenarios (57 frames, 10 false-positive traps), keeping **security/perception metrics strictly separated from drone-health telemetry rules**.

---

## 2. What I Planned Before Asking AI to Generate Code

- Reviewed the FlytBase problem statement, deliverables, and evaluation rubric (correctness, reasoning/scalability, experimentation/innovation, documentation/process).
- Defined the modular scope in `docs/FEATURE_SPEC.md` and `docs/ARCHITECTURE.md`: advisory-only Return-to-Dock recommendations (no autonomous MAVLink or dock flight-command execution), non-biometric visual descriptors, dual-path alerting, and typed contracts shared between Python (`src/drone_agent/models.py`) and TypeScript (`web/src/engine/types.ts`).

---

## 3. AI Tools Used & Initial Prompt Summary

- **AI tools used:** **Google Antigravity** and **ChatGPT**.
- **Initial prompt (summary — not a verbatim quote of my original prompt):** I asked for a complete Agentic AI drone security analyst for the FlytBase assignment, including a Python prototype, interactive dashboard, detection and tracking logic, alert rules, searchable frame index, automated tests, documentation, and ablation evaluation.
- **Optional external VLM adapter:** `GeminiFlashCaptioner` (`src/drone_agent/vlm_adapter.py` and `web/src/engine/geminiLive.ts`) is wired only as an optional BYO-key integration. It was **not** configured with an API key or tested against live video.

---

## 4. Which Components AI Helped Generate

- Python core modules under `src/drone_agent/` (`models.py`, `zones.py`, `perception.py`, `tracker.py`, `rules.py`, `index.py`, `qa_agent.py`, `pipeline.py`, `scenarios.py`, `evaluation.py`, `cli.py`, `vlm_adapter.py`).
- Automated Python test suite (`src/tests/test_drone_agent.py` — 29 unit and regression tests).
- React + Vite + TypeScript static dashboard (`web/src/`) mirroring the Python pipeline, deployed at https://sentineldock-ai.netlify.app/.
- Data export, screenshot capture, and PDF report scripts (`scripts/export_web_data.py`, `scripts/verify_ui.py`, `scripts/generate_report_pdf.py`).
- Documentation drafts (`docs/*.md`, `README.md`).

---

## 5. How Generated Code & Outputs Were Reviewed

I reviewed the implementation, architecture, documentation, evaluation logic, and script claims with **ChatGPT** and **Google Antigravity**, and requested corrections wherever issues appeared. Actual workspace verification evidence generated during review:
- Python test suite log: `artifacts/test_results.txt` (**29/29 passed in 0.212s**).
- Regenerated synthetic benchmark output: `artifacts/evaluation_results.json` and `artifacts/python_reference.json`.
- CLI execution snapshot: `artifacts/sample_cli_output.txt`.
- Production web build: `tsc -b && vite build` outputting static bundle in `web/dist/`.
- PDF report visual check: all 4 pages of `docs/REPORT.pdf` inspected after regeneration.

---

## 6. Real Bugs Discovered & Fixed

1. **Zone Overlap (`dock_pad` vs `courtyard`):** Early CLI output mapped `mixed_24h` Frames 19 and 21 to `dock_pad` instead of `courtyard` because `dock_pad` had a `22m` radius overlapping the `YARD` anchor and `"dock"` matched `"return-to-dock"`. **Fix:** Tightened `dock_pad` radius to `14m`, shifted `YARD` coordinates, restricted keywords to `"dock pad"` / `"dock status"`, and checked `courtyard` before `dock_pad`.
2. **Alert ID Gaps:** Suppressed cooldown duplicates originally incremented the ID counter (`ALT-001`, `ALT-003`, `ALT-007`). **Fix:** Assigned `alert_id` inside `_emit_or_suppress()` only when emitted, yielding sequential IDs (`ALT-001`, `ALT-002`, `ALT-003`).
3. **Evaluation Conflation (Security vs. Drone Health):** `evaluation.py` originally lumped `R-SAFE-BATTERY` and `R-SAFE-WIND` into the same `alerted_frames` set as security/perception alerts, artificially inflating Naive (A) precision/F1 (`0.533/0.696` vs. true security `0.488/0.656`). **Fix:** Partitioned rules via `DRONE_HEALTH_RULES`, added `expected_health_groups`, evaluated drone-health per `(frame_id, rule_id)` pair, and added regression tests for mixed frames and dedup evidence frames.
4. **Video Script & Note Mismatches:** The earlier script attributed `ALT-001` to Frame #11 (`12:00`) instead of Frame #10 (`11:58`, which emits `ALT-001` and merges F#11), and described midnight loitering (`ALT-002`) as merging 3 frames instead of 4 (`ev=[16, 17, 18, 19]`, `suppressed_duplicates=3`). Also updated Frame #19's misleading note in `scenarios.py`.
5. **Smoke Plume Duplicate Track & Summary Grammar:** Because `distinguisher` changed from `"faint"` (F#4) to `"dense"` (F#5–6), `safety_emergency` spawned 2 `Smoke Plume` tracks and printed `"observed raised 5 high/critical alert(s)"`. **Fix:** Ignored transient intensity distinguishers for `hazard` fingerprints and fixed `generate_one_sentence_summary()` phrasing.
6. **Q&A False Partial Match (`"Where is the submarine docked?"`):** Porter stemming matched `"docked"` to `"dock pad"`, returning `partial` instead of `abstained`. **Fix:** Added a specific-token grounding check so absent subjects abstain cleanly with zero citations.
7. **Missing Telemetry Crashes:** Added graceful `telemetry=None` handling (`missing_telemetry` flag, `0.55×` confidence penalty, no false drone-health alerts, Q&A abstention on battery/wind).
8. **RTH Wording Overclaim:** Replaced `"command Return-to-Dock"` / `"Initiate RTH"` with accurate advisory language: *"The deterministic safety rule raises a CRITICAL Return-to-Dock recommendation and notifies the operator."*
9. **Bundle Optimization & PDF Pagination:** Moved offline `python_reference.json` out of `web/src/data/engineData.json` (halving the Vite bundle) and tightened PDF CSS so `docs/REPORT.pdf` fits cleanly on 4 balanced pages.

---

## 7. Manual Edits & Steering Workflow

Most implementation and documentation edits were executed through instructions to **Google Antigravity**. My direct contribution was planning the system structure, reviewing the implementation, architecture, evaluation logic, and documentation alongside **ChatGPT** and **Google Antigravity**, guiding each round of fixes, and deploying the static dashboard to Netlify (`https://sentineldock-ai.netlify.app/`).

---

## 8. Relevant Technical Background (Existing Familiarity)

I am **already familiar** with the core technical concepts applied in this project — these are not newly learned concepts:
- **SQLite FTS5 / BM25** lexical indexing and sign-normalized ranking (`|bm25| / (|bm25| + 1)`).
- **TF-IDF cosine similarity** and hybrid retrieval with metadata filtering.
- **Entity tracking** (fingerprinting, distinguisher preservation, visit-gap segmentation).
- **Geofencing & telemetry fusion** (haversine distance, dynamic policies, quality penalties).
- **Evaluation metrics & ablation hygiene** (Precision/Recall/F1, bucket separation, avoiding double-counting).
- **Robotics safety boundaries** (distinguishing detection, alerting, operator recommendation, and flight-command execution).

---

## 9. Remaining Limitations

- **Synthetic Text-Frame Benchmark Only:** All 57 frames across 4 scenarios are deterministic simulated text captions — **not** real RTSP/optical/thermal video. `F1 = 1.000` measures rule/pipeline correctness on those scenarios, not real-world computer vision accuracy.
- **Live VLM Adapter Untested:** The optional Gemini Flash Vision captioner is wired in code but was not configured with an API key or benchmarked against live drone footage.
- **No Real Flight-Control Integration:** RTH and dispatch outputs are operator recommendations only; MAVLink / Dock SDK integration and human-in-the-loop acknowledgment flows remain future work.
- **In-Memory Prototype State:** SQLite FTS5 and browser state reset on reload; production deployment requires persistent `TimescaleDB + pgvector`, `Kafka` partitioned by `dock_id`, and multi-tenant RBAC.
- **Rule-Based Text Parser:** Complex free-form natural language captions outside expected patterns may miss entities or attributes until paired with a schema-enforced VLM/detector.
