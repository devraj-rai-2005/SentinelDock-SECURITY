# Final Video Recording Guide — SentinelDock

**Target length:** ~7 minutes (safely inside FlytBase's **5 to 8 minute** requirement)  
**Split:** ~80% live demo (5:30) / ~20% engineering process, limitations & wrap-up (1:30)  
**Live app:** https://sentineldock-ai.netlify.app/  
**Voice requirement:** Record **in your own voice** — videos without voiceover are outright rejected.

> **Tip:** You don't need to read these lines word-for-word like a script. They are written in natural, conversational English so you can speak comfortably while staying accurate to the actual project and report.

---

## Pre-Recording Setup (Takes 2 Minutes)

- Open **https://sentineldock-ai.netlify.app/** in a clean Chrome tab (zoom `100%`, viewport around `1440×900`, Light or Dark theme — whichever reads clearest on your screen).
- Start on the **Operations** tab with **Patrol: `24h Mixed Property Patrol`** and **Engine: `Full Agent (C)`** selected. *(By default, it lands on Frame #16 in Night IR mode.)*
- Keep a second window ready behind Chrome with your IDE showing:
  - `docs/FEATURE_SPEC.md`
  - `src/drone_agent/evaluation.py`
  - `artifacts/test_results.txt` (`29/29` passing in `0.212s`)
  - `docs/PROCESS_AND_AI_LOG.md`
- Close unrelated browser tabs, mute desktop notifications, and test your mic level with a 5-second clip first.

---

## Timestamped Recording Sections

### 1. Opening & The Problem `[0:00 – 0:45]`
- **Dashboard tab / feature:** `Operations` — One-Sentence AI Patrol Summary, KPI strip, and overview screen.
- **What to show on screen:** The live `Operations` tab loaded on `https://sentineldock-ai.netlify.app/`.
- **Action to perform:** Keep the mouse still or slowly hover over the top **One-Sentence AI Patrol Summary** banner and the KPI cards.
- **Exact sentences to speak:**
  > "Hi FlytBase team, I'm Devraj. This is SentinelDock, my prototype for a Drone Security Analyst Agent.
  >
  > When I started this assignment, I focused on the real problems property owners run into with docked security drones. If you analyze video frames one by one, you get three issues right away: alert fatigue from shadows, wildlife, or blurry frames; no context across time, so you double-count parked vehicles or miss repeated visits; and very high cost if you send every frame straight to a cloud vision model.
  >
  > So SentinelDock combines simulated video descriptions with flight telemetry, keeps track of objects across the whole patrol, separates immediate safety checks from multi-frame reasoning, and stores everything in a searchable index. Right here at the top, the app also gives a one-sentence summary of the whole 22-frame patrol."

---

### 2. High-Level Architecture & Agent Reasoning `[0:45 – 1:25]`
- **Dashboard tab / feature:** `Spec & Architecture` — Dual-Path Architecture diagram and Rules table.
- **What to show on screen:** Click the **`Spec & Architecture`** tab so the pipeline diagram and the 11-policy rules table are visible.
- **Action to perform:** Trace your cursor left-to-right across the diagram (`Video Stream` + `Telemetry Feed` → `1. Sync & Fusion` → `2. Perception` → `3a. Tier-1 Fast Reflex` & `3b. Tier-2 Context Agent` → `4. Hybrid Index & UI`), then glance down at the rules table.
- **Exact sentences to speak:**
  > "Before I walk through the patrol events, here is how the pipeline works. Every frame comes in with a matching telemetry packet — GPS, altitude, speed, wind, battery, gimbal angle, and lighting mode.
  >
  > Step one matches that GPS location to our property geofence zones, sets daytime versus after-hours policy, and computes a quality score. Fast drone movement, high wind, high altitude, or night mode all lower confidence. Step two extracts structured objects like vehicles, people, animals, or smoke. From there, it splits into two paths: fast deterministic reflex rules for immediate safety and forced entry, and a stateful context path that tracks objects over time, checks dwell time, and merges duplicate alerts. Everything lands in a searchable frame index and powers the dashboard."

---

### 3. Detection, Tracking & Repeat Vehicle Visits `[1:25 – 2:20]`
- **Dashboard tab / feature:** `Operations` (aerial HUD, Geofence Map, scrubber) + `Entities`.
- **What to show on screen:** Switch back to **`Operations`**.
- **Action to perform:**
  1. Click scrubber tick **F#03 (`08:14`)**, **F#04 (`08:15`)**, and **F#05 (`08:18`)** briefly to show Visit #1.
  2. Click **F#08 (`09:15`)** (stray dog), **F#09 (`10:02`)** (outside-perimeter red pickup), and **F#13 (`16:12`)** (motion-blur silhouette — point at the **Telemetry Quality Fusion** bars on the right).
  3. Click **F#10 (`11:58`)** and **F#11 (`12:00`)**, then point to **`ALT-001`**.
- **Exact sentences to speak:**
  > "Let's look at how detection and tracking behave across a 24-hour mixed patrol. On Frame 3 at 8:14 AM, a blue Ford F150 enters at the main gate, parks at the north garage on Frame 4, and exits on Frame 5. That's all counted as Visit #1.
  >
  > Next, we have three false-positive traps that the agent filters out: a stray dog on Frame 8, a red pickup driving on the public road outside our geofence on Frame 9, and a blurry silhouette on Frame 13 during a fast pan at 13.5 meters per second. You can see the motion-blur quality factor drop to 56 percent, which keeps it from raising a false alarm.
  >
  > Later, on Frame 10 at 11:58 AM, the same blue Ford F150 comes back after more than a 30-minute gap. Frame 10 raises `ALT-001`, a low-severity repeat-visit alert. When it's spotted at the garage two minutes later on Frame 11 at 12:00, SentinelDock logs it as Visit #2 and merges it into `ALT-001` instead of sending a second alert. You can see all five linked frames right in the evidence buttons: 3, 4, 5, 10, and 11."

---

### 4. Alert Generation: Midnight Loitering & Advisory RTH `[2:20 – 3:10]`
- **Dashboard tab / feature:** `Operations` — Alerts panel and **`Audit Filtered (13)`** toggle.
- **What to show on screen:** `Security & Safety Alerts (3)` panel on the bottom-left and `Contextual Event Logs` on the bottom-right.
- **Action to perform:**
  1. Click **`ALT-002`** (jumps to Frame #16, `00:01` Night IR). Point to the evidence buttons `F#16`, `F#17`, `F#18`, `F#19` and the `3 dup merged` chip.
  2. Click **`ALT-003`** (jumps to Frame #20, `00:06`, battery `18%`). Highlight its `Recommended action` box.
  3. Click **`Audit Filtered (13)`** on the right panel so the suppressed/merged entries appear.
- **Exact sentences to speak:**
  > "Now let's look at midnight alerts. On Frame 16 at 12:01 AM, the drone in night IR mode spots a person in a dark hoodie loitering at the main gate. That triggers `ALT-002`, a high-severity alert. The person stays there on Frames 17 and 18, and walks into the courtyard on Frame 19. Instead of spamming four separate notifications, the cooldown logic merges all four frames — 16, 17, 18, and 19 — into one alert with three duplicates merged.
  >
  > On Frame 20 at 12:06 AM, battery drops to 18 percent while airborne over fuel storage. Here, the deterministic safety rule raises a critical Return-to-Dock recommendation — `ALT-003` — and notifies the operator, and Frame 21 merges into it. One important boundary: this prototype separates detection, alert generation, and operator recommendation from actual flight control. It does not execute MAVLink commands or physically command a drone to fly back — a human operator confirms any action.
  >
  > And if I click `Audit Filtered`, nothing is silently thrown away. All 13 filtered or merged triggers stay visible for review."

---

### 5. Entity Tracking Across Adversarial Cases `[3:10 – 3:40]`
- **Dashboard tab / feature:** `Entities` tab + top `Patrol` dropdown.
- **What to show on screen:** The **`Entities`** tab showing tracked entity cards.
- **Action to perform:**
  1. Briefly point at `ENT-001 Blue Ford F150` (`2 visits`, `5 sightings`).
  2. Change the top **`Patrol`** dropdown to **`Adversarial False-Positive Gauntlet`**.
  3. Point to `Silver Toyota Tacoma` (`1 visit`, `4 sightings`) and the two blue trucks (`Blue Ford F150 [ladder rack]` and `Blue Chevy Silverado [tarp]`).
  4. Switch the **`Patrol`** dropdown back to **`24h Mixed Property Patrol`**.
- **Exact sentences to speak:**
  > "In the Entities tab, each object keeps a persistent track. Here you see the blue Ford F150 with 2 visits across 5 sightings. If I switch to the Adversarial False-Positive Gauntlet, a parked silver Toyota Tacoma seen four times while the drone orbits stays one visit, not four. And two different blue pickups — one with a ladder rack and one with a tarp — stay as two separate tracks so we don't accidentally merge distinct vehicles."

---

### 6. Frame-by-Frame Indexing & Hybrid Search `[3:40 – 4:15]`
- **Dashboard tab / feature:** `Frame Index` tab.
- **What to show on screen:** Click the **`Frame Index`** tab.
- **Action to perform:**
  1. Confirm `"show all truck events"` is loaded (shows `6 / 22` frames) and point to the `BM25`, `Vec`, and `Boost` score breakdown bars.
  2. Click **`Reset`**, then type **`00:00`** in `Time From` and **`00:05`** in `Time To` (shows `4 / 22` frames: `#16`–`#19`).
- **Exact sentences to speak:**
  > "Every frame is indexed in a queryable frame-by-frame index. In the Python engine, that uses SQLite FTS5 BM25 keyword search combined with TF-IDF cosine similarity and metadata boosts. When I search `show all truck events`, it matches the Ford F150 frames through synonym expansion and shows the exact score breakdown for each result. I can also filter directly by time window — for example, midnight to 12:05 AM pulls back Frames 16 through 19 right away — or filter by zone, object category, lighting, and severity."

---

### 7. Grounded Analyst Q&A & Abstention `[4:15 – 4:50]`
- **Dashboard tab / feature:** `Analyst Q&A` tab.
- **What to show on screen:** Click the **`Analyst Q&A`** tab.
- **Action to perform:**
  1. Click the suggestion chip **`"How many times did the blue Ford F150 enter?"`** (show `GROUNDED` badge + clickable citations).
  2. Click **`"Was there a helicopter landing on the roof?"`** (show `ABSTAINED` badge + zero citations).
  3. Type and submit **`"Where is the submarine docked?"`** (show `ABSTAINED` badge + zero citations).
- **Exact sentences to speak:**
  > "In Analyst Q&A, the agent answers follow-up questions strictly from indexed records with clickable citations. Asking how many times the blue Ford F150 entered returns two distinct visits with exact times, zones, and source links back to Frames 3 and 10.
  >
  > Just as important, when I ask about something that wasn't in the patrol — like a helicopter — it abstains instead of guessing. And even a tricky prompt like `Where is the submarine docked?` abstains cleanly rather than returning a bad match just because the word `dock` exists in `dock pad`."

---

### 8. Dynamic Event Injection `[4:50 – 5:15]`
- **Dashboard tab / feature:** `Live Inject & Video` tab.
- **What to show on screen:** Click **`Live Inject & Video`**.
- **Action to perform:**
  1. Click the **`Smoke Near Fuel Tanks`** preset chip.
  2. Click **`Analyze, Index & Inject Frame #23`** (it jumps straight back to `Operations` and shows the new `HIGH ALT-004` smoke alert).
  3. Briefly mention the media upload card before clicking submit (no API key needed).
- **Exact sentences to speak:**
  > "Reviewers can also test dynamic inputs live. On the Live Inject tab, there's a form with telemetry sliders and a local browser video frame extractor — and an optional Gemini Vision key field, though I did not configure or test a live Gemini key for this prototype; everything you see runs locally. If I inject the `Smoke Near Fuel Tanks` preset right now, it immediately runs through zone lookup, quality scoring, indexing, and alerting, bringing us back to Operations with a new high-severity smoke alert, `ALT-004`."

---

### 9. Evaluation Results, Synthetic Disclosure & Scale `[5:15 – 6:10]`
- **Dashboard tab / feature:** `Experiments & Scale` tab.
- **What to show on screen:** Click **`Experiments & Scale`**, scroll gently from the metrics table and chart down to the **Fleet Scale & VLM Cost Simulator**.
- **Action to perform:**
  1. Point at the heading **`Synthetic Benchmark Results`**, the 3 rows (`Naive A`, `Gated B`, `Full C`), and the yellow disclosure line below the chart.
  2. Scroll to the **Fleet Scale & VLM Cost Simulator** and drag **Docked Drones** from `25` to **`100`** (shows `$388.8K` naive vs. `$19.8K` tiered/month at `10 FPS`, `8h/day`, `96%` filtered).
- **Exact sentences to speak:**
  > "To check whether each layer actually helped, I ran a three-mode comparison across 4 deterministic synthetic scenarios — 57 frames and 10 false-positive traps total. One important design choice here was keeping security and perception alerts strictly separated from drone-health telemetry rules, so battery or wind alerts don't distort perception metrics.
  >
  > Baseline A, the naive single-frame approach, emits 50 total alerts — 41 security and 9 health — triggers all 10 false-positive traps, has a Re-ID visit error of 7, and a security F1 of 0.656. Variant B, with telemetry and policy gating, drops every false-positive trap and reaches precision 1.000, but security recall dips to 0.900 because without tracking it misses the repeat F150 visits. Full Agent C brings total alerts down by 72 percent — 78 percent fewer security alerts — drops Re-ID error from 7 to 0, keeps health F1 at 1.000, and reaches security F1 of 1.000.
  >
  > To be completely upfront, those are synthetic benchmark results on scripted text captions, not real-world computer vision accuracy. Real optical and thermal video will be much noisier and remains future work.
  >
  > Below that is a simple fleet scaling estimate. At 100 docks, 10 FPS, and 8 patrol hours a day, sending every frame to a cloud vision model would cost roughly 389 thousand dollars a month on our illustrative estimate, whereas filtering 96 percent of frames at the edge before cloud escalation drops that to under 20 thousand a month."

---

### 10. Process, Limitations & Conclusion `[6:10 – 7:05]`
- **Dashboard tab / feature:** Switch to your IDE window briefly.
- **What to show on screen:** `artifacts/test_results.txt` (`29/29` passed in `0.212s`), `src/drone_agent/evaluation.py`, and `docs/PROCESS_AND_AI_LOG.md`.
- **Action to perform:** Briefly show the passing test summary, then stop on `docs/PROCESS_AND_AI_LOG.md` (or return to the live dashboard for the last 5 seconds).
- **Exact sentences to speak:**
  > "Briefly on how I worked: before asking AI tools to generate code, I reviewed the assignment and planned a modular design combining video observations, telemetry, geofencing, tracking, alerts, searchable evidence, and Q&A — with clear safety boundaries like advisory-only RTH. I used Google Antigravity and ChatGPT to build the prototype, dashboard, tests, evaluation, and documentation, then reviewed the code, architecture, and outputs with both tools to guide fixes.
  >
  > That review caught real bugs — for example, `dock_pad` originally overlapped `courtyard`, suppressed alerts skipped alert IDs, and the first version of the evaluation script mixed drone-health alerts into security F1, hiding the naive baseline's lower score of 0.656. We also fixed a split smoke-plume track, tightened Q&A abstention, aligned the frame references for `ALT-001` and `ALT-002`, and added graceful handling for missing telemetry.
  >
  > On limitations: the benchmark is synthetic text only, the optional Gemini Vision adapter is unconfigured and untested, state is in-memory rather than backed by persistent databases, and flight commands are intentionally out of scope. All 29 Python unit tests pass in 0.212 seconds, and the live app is up at `sentineldock-ai.netlify.app`.
  >
  > Thanks for taking the time to watch this walkthrough. I'd be glad to discuss the design tradeoffs and next steps toward real aerial video testing with the team."

---

## Quick Section Timing Summary

| Time | Section | Tab / Screen |
|---|---|---|
| `0:00 – 0:45` | Opening & Problem | `Operations` |
| `0:45 – 1:25` | Architecture & Agent Reasoning | `Spec & Architecture` |
| `1:25 – 2:20` | Detection, Tracking & Repeat Vehicle Visits | `Operations` (`F#03–05`, `08–09`, `13`, `10–11`) |
| `2:20 – 3:10` | Alert Generation: Midnight Loitering & Advisory RTH | `Operations` (`ALT-002`, `ALT-003`, `Audit Filtered`) |
| `3:10 – 3:40` | Entity Tracking & Twin Trucks | `Entities` (Mixed → Adversarial → Mixed) |
| `3:40 – 4:15` | Frame Indexing & Hybrid Search | `Frame Index` |
| `4:15 – 4:50` | Grounded Analyst Q&A & Abstention | `Analyst Q&A` |
| `4:50 – 5:15` | Dynamic Event Injection | `Live Inject & Video` |
| `5:15 – 6:10` | Synthetic Evaluation Results & Scaling | `Experiments & Scale` |
| `6:10 – 7:05` | Process, Limitations & Conclusion | IDE + Live Dashboard |

**Total target:** ~**7 min 05 sec** *(well within 5:00–8:00 — even if you speak slightly slower, you still stay comfortably under 8:00)*.

---

## Recording Checklist (Use Before, During & After)

### Before Recording
- [ ] Chrome is open at `https://sentineldock-ai.netlify.app/` on `24h Mixed Property Patrol` / `Full Agent (C)`.
- [ ] Refresh the page once right before recording (clears any injected `ALT-004` smoke alert from practice runs).
- [ ] IDE is open behind Chrome showing `artifacts/test_results.txt` (`29/29`), `src/drone_agent/evaluation.py`, and `docs/PROCESS_AND_AI_LOG.md`.
- [ ] Notifications muted, extra tabs closed, microphone tested (clear voice, low background noise).
- [ ] Timer visible on phone or corner so you stay between **5:00 and 8:00**.

### Must-Cover Items While Recording
- [ ] Problem statement (alert fatigue, context blindness, cloud VLM cost at scale).
- [ ] Dual-path architecture (Tier-1 deterministic reflex vs. Tier-2 stateful context).
- [ ] Blue Ford F150 repeat visit: Visit #1 (`F#03–05`), `ALT-001` emitted at **`F#10` (`11:58`)**, **`F#11` (`12:00`)** merged into `ALT-001` (`ev=[3, 4, 5, 10, 11]`).
- [ ] False-positive filtering (`F#08` dog, `F#09` outside perimeter, `F#13` motion blur) + `Audit Filtered (13)`.
- [ ] Midnight loitering **`ALT-002`** at **`F#16` (`00:01`)** merging **4 frames** (`16, 17, 18, 19`; `3 dup merged`).
- [ ] Low-battery **`ALT-003`** at **`F#20` (`00:06`)** clearly described as a **CRITICAL Return-to-Dock recommendation and operator notification — NOT an executed flight command**.
- [ ] `Entities` tab twin-vehicle separation (`Ford F150 [ladder rack]` vs. `Chevy Silverado [tarp]`) + parked Tacoma (`1 visit, 4 sightings`).
- [ ] `Frame Index` synonym search (`"show all truck events"`) + time filter (`00:00`–`00:05`).
- [ ] `Analyst Q&A` grounded citation answer + abstention on `"helicopter"` and `"Where is the submarine docked?"`.
- [ ] `Live Inject & Video` preset injection (`Smoke Near Fuel Tanks` → `ALT-004`), noting the optional Gemini adapter is **unconfigured/untested**.
- [ ] `Experiments & Scale` exact numbers (`Naive A`: `50 (41/9)`, Sec F1 `0.656`; `Gated B`: `27 (18/9)`, Sec F1 `0.947`; `Full C`: `14 (9/5)`, Sec F1 `1.000`, `72%` total / `78%` security alert reduction, `0/10` traps, `0` Re-ID err).
- [ ] Explicit statement that benchmark results are **synthetic**, not real-world computer vision accuracy.
- [ ] Honest scaling estimate (100 docks, 10 FPS, 8h/day, 96% filtered: ~$388.8K → ~$19.8K/mo).
- [ ] Process using **Google Antigravity** and **ChatGPT**, real bugs caught/fixed, `29/29` tests (`0.212s`), limitations, and short closing.

### After Recording
- [ ] Check total duration is strictly between **5:00 and 8:00**.
- [ ] Play back the start, middle, and end to confirm clear voiceover audio and readable screen text.
- [ ] Upload to Loom, unlisted YouTube, or Google Drive with *"Anyone with the link can view"*.
- [ ] Test the video link in an **incognito window** before pasting it into the FlytBase submission portal.
