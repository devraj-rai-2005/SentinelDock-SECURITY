# 7-Minute Video Walkthrough Script (80% Demo / 20% Process)

> **CRITICAL REMINDER from the FlytBase PDF:**  
> Record **one screen recording, 5 to 8 minutes, in your own voice** (unlisted YouTube, Loom, or Google Drive with *"Anyone with the link can view"*). Videos without voiceover are **outright rejected**.  
> Speak naturally in your own words — use every frame number and alert ID below directly as verified against `artifacts/python_reference.json` and `src/drone_agent/scenarios.py`.

---

## Quick Recording Setup
- Open the deployed dashboard at **https://sentineldock-ai.netlify.app/** in Chrome (1440×900, Light or Dark theme).
- Keep your IDE open in a second window showing `src/drone_agent/evaluation.py`, `src/drone_agent/zones.py`, `artifacts/test_results.txt` (29/29 passing), and `docs/PROCESS_AND_AI_LOG.md`.
- Start on the **Operations** tab with **24h Mixed Property Patrol** + **Full Agent (C)**. *(Note: it opens on Frame #16 in Night IR.)*

---

## PART 1: DEMO — ~5 min 35 sec (~80%)

### [0:00 – 0:35] 1. Hook, Operations & One-Sentence Patrol Summary
- **Screen:** Operations tab showing One-Sentence AI Patrol Summary, Night IR Frame #16, Geofence Map, KPI strip.
- **Say:**
  > "Hi FlytBase team, I'm Devraj. This is **SentinelDock**, my prototype for a Drone Security Analyst Agent. Instead of sending raw frames one by one to a vision model — which causes alert fatigue, context blindness, and high cost at scale — SentinelDock fuses **flight telemetry** with video captions, separates **Tier-1 deterministic safety rules** from **Tier-2 stateful context tracking**, and stores everything in a **hybrid frame-by-frame index**. Right at the top, the **One-Sentence AI Summary** synthesizes the entire 22-frame patrol."

### [0:35 – 1:25] 2. Repeat Vehicle Detection (Frames #03–05, #10 & #11)
- **Screen:** Click timeline scrubber dots for **F#03 (`08:14`)**, **F#04 (`08:15`)**, **F#10 (`11:58`)**, and **F#11 (`12:00`)**; point to **`ALT-001`**.
- **Say:**
  > "In the morning, our Blue Ford F150 enters at Main Gate on **Frame 3 (`08:14`)**, parks at North Garage on **Frame 4**, and exits on **Frame 5** — all tracked as **Visit #1**. Frame 8 is a stray dog, Frame 9 is a red pickup outside our geofence, and Frame 13 is a blurry silhouette during a 13.5 m/s pan where telemetry quality fusion drops motion blur to 56% and suppresses a false alarm.
  >
  > Later, on **Frame 10 (`11:58`)**, the same Blue Ford F150 re-enters Main Gate after more than a 30-minute gap. **Frame 10 emits `ALT-001`** (`LOW`, `R-CTX-REPEAT-VEHICLE`: *visit #2 today*). Two minutes later, **Frame 11 (`12:00`)** logs *'Blue Ford F150 spotted at north garage. [Visit #2]'* and is **cooldown-merged into `ALT-001`** — so its evidence buttons show Frames `3, 4, 5, 10, 11` (Visit #1 history plus both Visit #2 sightings) instead of firing a duplicate alert."

### [1:25 – 2:00] 3. Midnight Loitering Alert (Frames #16–19 → `ALT-002`)
- **Screen:** Click **`ALT-002`** (shows evidence buttons **F#16, F#17, F#18, F#19** and `3 dup merged`).
- **Say:**
  > "At midnight, `00:01`, **Frame 16** spots a person in a dark hoodie loitering at Main Gate, emitting **`ALT-002` (`HIGH`)**. The person lingers on **Frames 17 and 18**, then walks into Central Courtyard on **Frame 19 (`00:04:30`)**. Because moving across 2 zones after hours is also `HIGH` — not strictly higher than `ALT-002` — the cooldown deduplicator merges all **four frames (`16, 17, 18, 19`, 3 duplicates suppressed)** into one incident instead of spamming four separate alerts."

### [2:00 – 2:30] 4. Drone Safety Recommendation (Frames #20–21 → `ALT-003`)
- **Screen:** Click **F#20 (`00:06`)** and **`ALT-003`**, then click **Audit Filtered**.
- **Say:**
  > "On **Frame 20 (`00:06`)**, battery drops to `18%` while airborne over Fuel Storage. **The deterministic safety rule raises a CRITICAL Return-to-Dock recommendation and notifies the operator** — and **Frame 21 (`16%`)** merges into `ALT-003`. To be clear on boundaries: SentinelDock handles detection, alert generation, and operator recommendation — it does **not** execute MAVLink or physical dock flight commands. Clicking **Audit Filtered** shows every suppressed trigger kept for auditability."

### [2:30 – 3:05] 5. Frame Indexing & Hybrid Search
- **Screen:** Switch to **Frame Index** tab → click `"show all truck events"` → point to BM25 / Vector / Boost bars → filter time `00:00` to `00:05`.
- **Say:**
  > "In **Frame Index**, our Python core combines **SQLite FTS5 BM25** lexical search with **TF-IDF cosine vector similarity** and metadata boosts. Searching `'show all truck events'` finds the Ford F150 frames via synonym expansion and shows the exact score breakdown. I can also filter by time window — say `00:00` to `00:05` — zone, category, lighting, or severity."

### [3:05 – 3:40] 6. Grounded Analyst Q&A & Abstention
- **Screen:** Switch to **Analyst Q&A** tab → click:
  1. `"How many times did the blue Ford F150 enter?"`
  2. `"What happened that was not alerted?"`
  3. `"Was there a helicopter landing on the roof?"` (shows **ABSTAINED**!)
- **Say:**
  > "In **Analyst Q&A**, answers come strictly from indexed tracks, alerts, and frames — with clickable citations. And when I ask about a helicopter that never existed in the patrol, the agent explicitly **abstains** with zero citations instead of hallucinating. Even tricky queries like `'Where is the submarine docked?'` abstain instead of matching the word `'dock'`."

### [3:40 – 4:10] 7. Entity Tracking & Twin-Vehicle Disambiguation
- **Screen:** Switch to **Entities** tab → show `ENT-001 Blue Ford F150` (`2 visits, 5 sightings`), then change Patrol dropdown to **Adversarial False-Positive Gauntlet** (`Toyota Tacoma`: `1 visit, 4 sightings`; `Ford F150 [ladder rack]` vs `Chevy Silverado [tarp]`).
- **Say:**
  > "Here in **Entities**, you see visit-gap segmentation at work. On the Adversarial Gauntlet, a parked Toyota Tacoma orbited 4 times stays **1 visit**, and two different blue pickups — one with a ladder rack, one with a tarp — stay **separate tracks** instead of merging."

### [4:10 – 4:40] 8. Dynamic Live Event Injection
- **Screen:** Switch to **Live Inject & Video** tab → click preset **"Smoke Near Fuel Tanks"** → submit **Analyze, Index & Inject** → jumps back to Operations with the new `HIGH` hazard alert.
- **Say:**
  > "Reviewers can also inject dynamic events live with custom telemetry sliders — here's smoke near Fuel Storage, immediately zoned, scored, indexed, and alerted. There's also a local HTML5 Canvas frame extractor for MP4/WebM clips with an **optional** BYO Gemini API hook — note that I did **not** configure or test a live Gemini key for this prototype; everything you're seeing runs deterministically locally."

### [4:40 – 5:20] 9. Synthetic A/B/C Ablation Experiments
- **Screen:** Switch to **Experiments & Scale** tab → highlight table, bar chart, and **synthetic benchmark disclosure**.
- **Say:**
  > "On **Experiments**, I evaluate 3 modes across **4 deterministic synthetic scenarios — 57 frames and 10 false-positive traps** — keeping **security/perception alerts strictly separated from drone-health telemetry rules**. Baseline A emits **50 total alerts (41 security, 9 health)**, triggers all 10 traps, and has security F1 of **0.656**. Telemetry gating (B) eliminates every trap and pushes security precision to **1.000**, *but* security recall drops to **0.900** because it forgets repeat F150 visits. Full Agent (C) cuts total alerts by **72%** (security alerts by **78%**), drops Re-ID error from 7 to 0, and hits **F1 = 1.000** on this synthetic suite. And to be completely transparent: that is **not** real-world computer vision accuracy — real RTSP/thermal footage evaluation remains future work."

### [5:20 – 5:45] 10. Fleet Scaling Simulator & Spec Snapshot
- **Screen:** Adjust **Docks** slider to `100`, **FPS** to `15`, **Edge Filter** to `96%`; quick glance at **Spec & Architecture** tab.
- **Say:**
  > "Finally, the scaling simulator shows why edge keyframe filtering matters: at 100 docks and 15 FPS, calling a cloud VLM on every frame explodes in cost, whereas filtering 96% at the edge before VLM escalation drops projected spend dramatically while deterministic reflex rules stay independent of VLM latency."

---

## PART 2: ENGINEERING PROCESS — ~1 min 25 sec (~20%)

### [5:45 – 7:10] 11. How I Directed AI Tools, Bugs Caught & Verified Checks
- **Screen:** Switch to IDE showing `docs/FEATURE_SPEC.md`, `src/drone_agent/evaluation.py`, `artifacts/test_results.txt` (**29/29 passing**), and `docs/PROCESS_AND_AI_LOG.md`.
- **Say:**
  > "To wrap up on my process: before generating code, I reviewed the assignment and planned a modular drone security analyst combining video observations, telemetry, geofencing, entity tracking, alerting, searchable evidence, and grounded Q&A — keeping explicit safety boundaries like advisory-only RTH instead of commanding flight hardware. I worked with **Google Antigravity** and **ChatGPT** — summarizing the problem into a full prototype, dashboard, tests, docs, and evaluation — and then reviewed the code, architecture, evaluation logic, and documentation to guide iterative fixes.
  >
  > Auditing the generated code and real CLI outputs caught several real bugs we fixed: first, `dock_pad` overlapped `courtyard` and matched `'return-to-dock'`. Second, cooldown-suppressed alerts skipped alert IDs (`ALT-001, ALT-003, ALT-007`). Third — a subtle evaluation bug — drone-health battery/wind alerts were originally lumped into security precision/recall, artificially padding Baseline A's security F1 from `0.656` to `0.696`; separating those buckets made the evaluation honest. I also caught frame/evidence discrepancies in the earlier draft script (`ALT-001` at F#10 `11:58`, `ALT-002` merging 4 frames `16–19`), fixed a smoke-plume duplicate track, and tightened Q&A abstention so `'submarine docked?'` abstains instead of matching `'dock'`.
  >
  > The workspace test suite passes all **29 Python unit tests**, the TypeScript production build is clean, the dashboard is live at `sentineldock-ai.netlify.app`, and the full architecture and caveats are in the 4-page PDF report. Thanks for watching!"
