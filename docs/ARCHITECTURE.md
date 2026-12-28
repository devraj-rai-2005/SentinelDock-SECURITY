# System Architecture: SentinelDock

## 1. Core Architectural Hypothesis

Most naive drone-security prototypes send every video frame straight to a Vision-Language Model (VLM) with a single giant prompt: *"Tell me if anything is suspicious."* That design fails in production on three fronts:
1. **Cost & Latency Collapse:** 30 FPS × 86,400 s/day = 2.59M frames/day per dock. Calling a cloud VLM on every frame is economically impossible and queues behind bursts.
2. **Context Blindness:** Single-frame prompts ignore flight telemetry (motion blur, altitude, GPS zone) and episodic state (repeat visits, dwell time, cross-zone movement).
3. **Alert Fatigue:** Shadows, parked vehicles, and one-off blurry detections trigger repeated operator notifications.

SentinelDock replaces that monolith with a **Telemetry-Fused, Dual-Path Agent Architecture** (Fast Reflex + Stateful Context Analyst), designed so the Python/TypeScript prototype shares the exact same stage boundaries and contracts as a multi-dock production deployment.

---

## 2. Prototype Pipeline (Local & In-Browser)

```text
  Video Frame (text / VLM caption / image)   Telemetry Packet (GPS, alt, yaw, speed, wind, battery, IR)
                    |                                               |
                    +----------------------+------------------------+
                                           v
                         [1] Temporal Sync & Geofence Fusion
                             - Match frame PTS to telemetry
                             - Resolve GPS/heading -> Property Zone + Time Policy (Day / After-Hours)
                             - Compute Observation Confidence Score (motion blur, alt, wind, night)
                                           |
                                           v
                         [2] Structured Perception Parser (Pluggable VLM Adapter)
                             - Prototype: deterministic attribute/action/hazard extractor
                             - Optional live mode: Gemini Flash Vision API -> JSON scene graph
                             - Production swap: Edge YOLO-World + ByteTrack + VLM escalation
                                           |
                                           v
                         [3] Stateful Entity Tracker & Episodic Memory
                             - Canonical fingerprint: (category, color, make/model/role, descriptor)
                             - Track active presence vs. exited tracks -> Episode / Visit Counter
                             - Maintain per-entity zone history & dwell time across entire patrol
                                           |
                      +--------------------+--------------------+
                      |                                         |
                      v                                         v
     [4a] Tier-1 Fast Reflex Rules             [4b] Tier-2 Contextual Escalation
          - Smoke / fire / weapon                   - Dwell-time loitering (policy-aware)
          - Drone battery critical (<20%)           - Repeat entry / unusual cadence
          - High wind gust (>14 m/s)                - Multi-zone progression chain
          - Outside-geofence filter                   (fence -> gate -> garage)
          - Confidence gate + cooldown TTL          - Severity upgrade (MED -> HIGH -> CRIT)
                      |                                         |
                      +--------------------+--------------------+
                                           v
                         [5] Hybrid Frame-by-Frame Index
                             - SQLite FTS5 / BM25 lexical index (Python) + token index (TS)
                             - Attribute-bag TF-IDF cosine vector ranker
                             - Structured metadata filters (time, zone, class, severity, track)
                                           |
                                           v
                         [6] Grounded Analyst Q&A & Dashboard
                             - One-sentence patrol summary
                             - Intent-routed retrieval + exact citation verifier ([Frame #N])
                             - Abstention when evidence is missing
                             - Live SVG property map + procedural aerial OSD HUD + Ablation Lab
```

---

## 3. Data Model & Contracts

Every stage communicates through strict, versioned dataclasses (`src/drone_agent/models.py` and `web/src/engine/types.ts`):

- **`TelemetryPacket`**: `timestamp`, `elapsed_sec`, `lat`, `lon`, `altitude_m`, `yaw_deg`, `gimbal_pitch_deg`, `groundspeed_mps`, `wind_mps`, `battery_pct`, `lighting_mode` (`day` | `dusk` | `night_ir`), `dock_state` (`docked` | `takeoff` | `patrol` | `rth`).
- **`FrameInput`**: `frame_id`, `timestamp`, `raw_description`, `telemetry` (nullable for missing-packet resilience), `scenario_id`, optional `vlm_confidence`, optional `expected_incident_group`, `expected_health_groups`, `expected_severity`, `is_false_positive_trap`, `note`.
- **`Detection`**: `detection_id`, `frame_id`, `category` (`vehicle` | `person` | `animal` | `hazard` | `drone_health` | `artifact`), `label`, `color`, `make_model`, `distinguisher`, `action`, `attributes`, `raw_conf`, `fused_conf`, `zone_id`, `is_authorized`, `is_uncertain_artifact`, `suppressed_reason`, `entity_id`, `event_log_text`.
- **`EntityTrack`**: `entity_id` (`ENT-001`), `canonical_name`, `category`, `fingerprint`, `visit_count`, `sightings_count`, `first_seen_ts`, `last_seen_ts`, `zone_history[]`, `frame_ids[]`, `visits[]` (each visit has `visit_number`, `entry_frame_id`, `exit_frame_id`, `zones`, `dwell_sec`), `threat_score`, `last_zone_id`.
- **`Alert`**: `alert_id`, `tier` (`reflex` | `contextual`), `severity` (`INFO` | `LOW` | `MEDIUM` | `HIGH` | `CRITICAL`), `rule_id`, `title`, `message`, `zone`, `entity_id`, `timestamp`, `frame_id`, `evidence_frame_ids[]`, `confidence`, `recommended_action`, `escalated_from`.
- **`IndexedFrame`**: Full joined record containing frame text, telemetry, resolved zone, time policy, quality score breakdown, detections, linked entity IDs, alert IDs, and precomputed lexical/vector tokens.

---

## 4. Production Scaling Architecture (1 Dock -> 500 Docks)

| Layer | Prototype Choice | Production Choice (100–500 Docks) | Scaling Strategy |
|---|---|---|---|
| **Video Ingest** | Simulated frames + browser `<canvas>` extractor | RTSP/WebRTC edge daemon on Dock compute box | Process video at the edge; never stream raw 4K to cloud VLMs |
| **Frame Filtering** | Quality gate on telemetry + text input | Motion/SSIM delta + telemetry stability + YOLO-World trigger | **95–98% frame reduction** before cloud VLM escalation |
| **Stream Bus** | Direct in-process Python/TS pipeline | Kafka / Redpanda partitioned by `dock_id` | Partition key preserves chronological ordering for stateful tracking |
| **Telemetry Sync** | Exact packet attachment per frame | TimescaleDB / NTP+PTS sliding-window joiner | Handle ±200ms jitter and out-of-order cellular packet delivery |
| **Tier-1 Reflex** | In-process rule evaluator (`rules.py`) | Apache Flink / Go stateful workers | `<250ms` p95 alert SLA, independent of VLM queue pressure |
| **Tier-2 VLM Analyst** | Structured parser + optional Gemini Flash BYO key (unconfigured by default) | Auto-scaled async worker pool calling Gemini Flash / VLM | Batch keyframes (1–2 FPS on active ROI crops), backpressure queue |
| **Frame Index** | SQLite FTS5 + attribute TF-IDF cosine | PostgreSQL + `pgvector` (or Qdrant) + OpenSearch BM25 | Time-partitioned by day/property; hot SSD (7d) -> cold S3/Parquet (90d) |
| **Media Evidence** | Procedural aerial HUD SVG + optional frame upload | S3/GCS lifecycle buckets (15s pre/post alert clips) | Store full clips only on triggers; thumbnails/embeddings for all keyframes |
| **Multi-Tenancy** | Scenario selector | Row-level security by `org_id` + `property_id` | Isolate customer alert policies, geofences, and retention windows |

---

## 5. Failure Modes & Mitigations

| Failure Mode | Risk | Mitigation in SentinelDock |
|---|---|---|
| **Motion blur / high wind** | False person/hazard detections | Telemetry quality penalty multiplies `raw_conf`; detections below `0.45` gated from alerting (still logged for audit) |
| **GPS drift / border jitter** | Rapid zone flickering between adjacent zones | Priority-ordered geofence matching + hysteresis (prototype uses clean zone radii + `outside_perimeter` rejection) |
| **Parked vehicle re-sighting** | Counts parked truck as 10 visits | Entity tracker merges same fingerprint when unseen gap `< visit_gap_sec` (default 30 min / 1800s); only counts new entry after exit gap |
| **Twin vehicles (same color/type)** | Wrongly merges distinct trucks | Fingerprint incorporates make/model + distinguishing cue (e.g., `ladder rack`, `tarp`, `commercial logo`) while ignoring transient hazard intensity (`faint`/`dense`) |
| **Missing telemetry packet** | Pipeline crashes or fires fake health alarms | Falls back to explicit text zone hint (or `courtyard`), attaches `missing_telemetry` flag, lowers confidence multiplier to `0.55×`, disables drone-health triggers, and abstains on battery/wind Q&A |
| **VLM hallucination / prompt injection** | Fabricates objects or misses ground truth | Strict JSON schema validation + deterministic Tier-1 safety rules + grounded Q&A that refuses answers without matching frame citations |
| **Cellular / network drop** | Missed alerts during outage | Edge dock ring buffer stores frames + telemetry locally; Tier-1 reflex runs at edge; backfill replays into episodic memory with original PTS |
| **Alert fatigue / duplicate spam** | Operator ignores real emergency | Per-`(rule_id, zone, entity_id)` cooldown window + `N-of-M` confirmation for medium/low events + severity escalation updates existing incident |

---

## 6. Security & Privacy Considerations

- **Least Data Retention:** Full continuous video stays on edge/hot ring buffer unless an event triggers archival; indexed metadata uses non-biometric visual descriptions (`blue pickup`, `person in dark hoodie`).
- **API Key Hygiene:** In optional live Gemini VLM mode, the user's API key lives strictly in browser memory for the session (never persisted to `localStorage`, never proxied through third-party servers).
- **Prompt Injection Defense:** Frame descriptions and user Q&A queries are treated as untrusted data; Q&A uses retrieval-grounded synthesis rather than executing arbitrary instructions from frame text.
