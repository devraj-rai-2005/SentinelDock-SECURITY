# Feature Spec: SentinelDock — Drone Security Analyst Agent

**Author:** DEVRAJ  
**Target Role:** Agentic AI Engineer, FlytBase  
**System Name:** SentinelDock (Autonomous Docked-Drone Security & Safety Analyst)

---

## 1. Problem Statement & Core Value

A property owner running a docked autonomous drone (e.g., industrial yard, logistics depot, private estate, solar farm, or warehouse campus) already pays for flight hardware, connectivity, and RTSP video. Yet today, someone still has to scrub hours of footage after an incident happens, while live monitoring breaks down under **alert fatigue** (shadows, parked cars, wildlife, motion-blur frames) or **context blindness** (single-frame rules cannot tell whether a blue Ford F-150 is parked, passing through, or entering a restricted property twice in one day).

**Value to the Property Owner:**
- **Proactive Incident Prevention, Not Post-Hoc Scrubbing:** Surfaces high-precision, real-time security and safety alerts (after-hours loitering, perimeter-to-garage intrusion progression, smoke/fire hazards, and drone health emergencies like critical battery or high-wind gusts) with recommended operator actions and supporting evidence.
- **Persistent Operational Memory:** Maintains a searchable, structured, frame-by-frame memory fused with telemetry so the owner can ask plain-English questions (`"How many times did the blue Ford F150 enter today?"`, `"What happened near the main gate after midnight?"`) and receive grounded answers with exact timestamps, zones, and frame citations.
- **Operator Trust & Low Alert Fatigue:** Quantifies observation confidence using flight telemetry (speed, altitude, wind, lighting) and applies temporal confirmation (`N-of-M` debounce), cooldown suppression, and cross-frame entity re-identification so operators act on real threats rather than dismissing noisy false positives.

---

## 2. Three Key Requirements

### R1. Telemetry-Fused Perception & Structured Event Logging
Every incoming video frame description (or real VLM caption) MUST be temporally aligned with the drone's telemetry packet (`timestamp`, `lat`, `lon`, `altitude_m`, `yaw_deg`, `gimbal_pitch_deg`, `groundspeed_mps`, `wind_mps`, `battery_pct`, `lighting_mode`). The agent must:
- Resolve GPS + heading context into named property geofence zones (e.g., `main_gate`, `north_fence`, `loading_bay`, `garage`, `courtyard`, `fuel_storage`, `dock_pad`, or `outside_perimeter`).
- Compute an **Observation Confidence Score** in `[0.0, 1.0]` combining detector confidence with telemetry quality penalties (motion blur from high groundspeed, extreme altitude, steep oblique angles, and low-light/IR noise).
- Parse and log structured object/event records with persistent **Entity Track IDs** across frames (e.g., `ENT-001: blue Ford F150 — Visit #2 at garage, 12:00`), preventing double-counting of stationary or repeatedly sighted objects while accurately counting distinct entry episodes.

### R2. Two-Tier Alerting & Temporal Context Reasoning
The agent must separate latency-critical safety/security reflex checks from multi-frame contextual reasoning:
- **Tier 1 — Fast Reflex Alerts (deterministic, low latency):** Immediate hazards (fire/smoke, weapon/forced entry, drone battery critical `<20%` off-dock, wind gust `>14 m/s`, unauthorized zone breach) evaluated synchronously on every frame, guarded by per-rule cooldowns and telemetry-confidence gating.
- **Tier 2 — Contextual Escalation Alerts (stateful memory):** Cross-frame reasoning across an episodic timeline to detect:
  - **Loitering / Dwell-Time:** Same entity lingering in a monitored zone beyond a time-of-day policy threshold (stricter after hours: `22:00–05:59`).
  - **Multi-Zone Intrusion Progression:** Same person moving along a suspicious sequence (e.g., `north_fence` -> `main_gate` -> `garage`) within a sliding window, escalating severity from `MEDIUM` -> `HIGH` -> `CRITICAL`.
  - **Repeat Vehicle Visits:** Distinguishing stationary persistence from distinct exit/re-entry episodes (e.g., `"blue Ford F150 entered twice today"`).
- Every alert must include: `alert_id`, `severity`, `rule_id`, `zone`, `entity_id`, `confidence`, `evidence_frame_ids`, plain-English `rationale`, and an actionable `recommended_action`.

### R3. Frame-by-Frame Hybrid Index & Grounded Analyst Q&A
All processed frames, telemetry snapshots, detections, and alerts must be persisted in a queryable frame-by-frame index supporting:
- **Structured filters:** time window, object class (`vehicle`, `person`, `animal`, `hazard`), color/make attributes, geofence zone, alert severity, and minimum confidence.
- **Natural-language hybrid retrieval:** fusing lexical keyword matching (**BM25 / SQLite FTS5**), semantic token/attribute vector similarity (**TF-IDF / dense cosine**), and temporal/zone query intent parsing (e.g., `"show all truck events"`, `"anything suspicious near main gate at midnight"`).
- **Grounded Follow-Up Q&A & One-Sentence Summary:** Answering operator questions exclusively from indexed records with clickable `[Frame #N]` citations, explicit counts, and **abstention** when a fact is not supported by observed frames (zero hallucinated sightings).

---

## 3. Non-Goals (Prototype Scope)

- Real MAVLink / DJI Dock SDK flight command execution. For safety events like low battery, the deterministic safety rule raises a CRITICAL Return-to-Dock recommendation and notifies the operator; actual flight-command execution is explicitly out of scope.
- Biometric facial recognition or personally identifiable license-plate databases (focuses on privacy-preserving vehicle/apparel visual attributes).
- Multi-camera 3D photogrammetry or SLAM reconstruction.

---

## 4. Success Metrics & Evaluation Targets

| Metric | Why It Matters | Target (Synthetic Benchmark) |
|---|---|---|
| **Alert F1 Score** | Balance catching real incidents vs. suppressing noise | >= 0.90 vs. naive baseline |
| **False Positive Reduction** | Core cure for security operator alert fatigue | >= 60% drop vs. single-frame baseline |
| **Entity Re-ID / Visit Count Accuracy** | Directly powers "entered twice today" reasoning | 100% on labeled patrol suite |
| **Safety Recall (Critical Events)** | Never miss battery emergency, smoke, or active intrusion | 100% recall on critical ground truth |
| **Grounded Citation Rate** | Auditability for security teams and legal review | 100% of Q&A answers cite valid Frame/Alert IDs or abstain |
| **VLM Cost Reduction at Scale** | Economic viability for 24/7 docked fleets | >= 90% frames filtered before cloud VLM call |
