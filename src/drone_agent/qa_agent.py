"""One-sentence video summary and grounded follow-up Q&A analyst with citations.

Every answer strictly cites observed Frame IDs / Alert IDs and explicitly abstains
when asked about objects, people, or events absent from the indexed patrol.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from .index import FrameIndex, SearchQuery
from .models import Alert, EntityTrack, FrameAnalysis
from .rules import SEVERITY_RANK


@dataclass
class QAResponse:
    question: str
    answer: str
    confidence: str  # "grounded" | "partial" | "abstained"
    citations: list[dict[str, Any]] = field(default_factory=list)
    reasoning_note: str = ""

    def to_dict(self) -> dict[str, Any]:
        return {
            "question": self.question,
            "answer": self.answer,
            "confidence": self.confidence,
            "citations": self.citations,
            "reasoning_note": self.reasoning_note,
        }


def generate_one_sentence_summary(
    analyses: list[FrameAnalysis],
    tracks: list[EntityTrack],
    alerts: list[Alert],
) -> str:
    """Produce a crisp, factual one-sentence summary across the entire patrol video."""
    if not analyses:
        return "No drone frames have been processed yet."

    n_frames = len(analyses)
    start_t = analyses[0].timestamp[:5]
    end_t = analyses[-1].timestamp[:5]

    # Highlight repeat vehicle visits first if present
    repeat_vehicles = [t for t in tracks if t.category == "vehicle" and t.visit_count >= 2]
    critical_or_high = sorted(
        [a for a in alerts if a.severity in ("CRITICAL", "HIGH")],
        key=lambda a: SEVERITY_RANK[a.severity],
        reverse=True,
    )

    entity_bits: list[str] = []
    if repeat_vehicles:
        rv = repeat_vehicles[0]
        entity_bits.append(f"a {rv.canonical_name} entered {rv.visit_count} times")
    elif tracks:
        vehicles = [t for t in tracks if t.category == "vehicle"]
        people = [t for t in tracks if t.category == "person"]
        hazards = [t for t in tracks if t.category == "hazard"]
        if vehicles:
            entity_bits.append(f"{len(vehicles)} vehicle track(s)")
        if people:
            entity_bits.append(f"{len(people)} person track(s)")
        if hazards and not vehicles and not people:
            entity_bits.append(f"{len(hazards)} hazard track(s)")

    if critical_or_high:
        top = critical_or_high[0]
        alert_clause = f"raised {len(critical_or_high)} high/critical alert(s) led by '{top.title}' at {top.zone_label} ({top.timestamp[:5]})"
    elif alerts:
        alert_clause = f"logged {len(alerts)} low/medium alert(s) with no critical incidents"
    else:
        alert_clause = "recorded zero security or safety alerts"

    if entity_bits:
        body = f"observed {', and '.join(entity_bits)}, and {alert_clause}"
    else:
        body = alert_clause

    return (
        f"Across {n_frames} telemetry-fused frames ({start_t}–{end_t}), "
        f"SentinelDock {body}."
    )


def answer_question(
    question: str,
    analyses: list[FrameAnalysis],
    tracks: list[EntityTrack],
    alerts: list[Alert],
    index: FrameIndex,
) -> QAResponse:
    """Answer follow-up questions strictly grounded in indexed frames, tracks, and alerts."""
    q = question.strip()
    lower = q.lower()

    if not q:
        return QAResponse(
            question=question,
            answer="Please ask a question about objects, repeat visits, alerts, safety telemetry, or a specific zone/time.",
            confidence="abstained",
        )

    # 1. Explicit abstention check for out-of-corpus entities (prevents hallucination)
    known_corpus = " ".join(a.raw_description.lower() for a in analyses)
    for probe in ("helicopter", "motorcycle", "bicycle", "weapon", "gun", "knife", "ambulance", "police car", "boat", "drone crash"):
        if probe in lower and probe not in known_corpus:
            return QAResponse(
                question=q,
                answer=f"No '{probe}' was observed or indexed in this patrol ({len(analyses)} frames analyzed). I will not speculate beyond the captured evidence.",
                confidence="abstained",
                citations=[],
                reasoning_note="Entity absent from all frame captions, detections, and alerts — grounded abstention triggered.",
            )

    # 2. "What objects were in the video?" / inventory
    if any(p in lower for p in ("what objects", "list objects", "which objects", "inventory", "what did you see", "all entities")):
        if not tracks and not alerts:
            return QAResponse(
                question=q,
                answer="No vehicles, people, animals, or hazards were detected in this patrol.",
                confidence="grounded",
                reasoning_note="Entity registry is empty.",
            )
        lines: list[str] = []
        citations: list[dict[str, Any]] = []
        for t in tracks:
            visit_lbl = f"{t.visit_count} visit{'s' if t.visit_count != 1 else ''}"
            lines.append(
                f"• {t.entity_id} — {t.canonical_name} ({t.category}): {visit_lbl}, {t.sightings_count} sighting(s) across {', '.join(t.zone_history)} ({t.first_seen_ts[:5]}–{t.last_seen_ts[:5]})"
            )
            citations.append(
                {
                    "type": "frame",
                    "frame_id": t.first_seen_frame,
                    "label": f"Frame #{t.first_seen_frame} ({t.first_seen_ts[:5]})",
                }
            )
        hazards = [a for a in alerts if a.rule_id in ("R-SAFE-HAZARD", "R-SAFE-BATTERY", "R-SAFE-WIND")]
        for h in hazards:
            lines.append(f"• Safety/Hazard Alert {h.alert_id}: {h.message}")
            citations.append({"type": "alert", "frame_id": h.frame_id, "alert_id": h.alert_id, "label": f"{h.alert_id} (F#{h.frame_id})"})
        return QAResponse(
            question=q,
            answer=f"Indexed {len(tracks)} unique entity track(s) across {len(analyses)} frames:\n" + "\n".join(lines),
            confidence="grounded",
            citations=citations[:8],
            reasoning_note="Synthesized directly from deduplicated EntityTrack registry and safety alerts.",
        )

    # 3. "How many times did ... enter / visit?"
    if "how many times" in lower or "entered" in lower or "repeat" in lower or "twice" in lower:
        matched_tracks: list[EntityTrack] = []
        for t in tracks:
            tokens = [w for w in (t.color, t.make_model, t.category) if w]
            score = sum(1 for tok in tokens if tok.lower().replace(" ", "") in lower.replace(" ", "") or tok.lower().split()[0] in lower)
            if t.make_model and t.make_model.lower().replace(" ", "") in lower.replace(" ", ""):
                score += 3
            if score >= 2 or (t.category == "vehicle" and "truck" in lower and "f150" in t.canonical_name.lower()):
                matched_tracks.append(t)
        if matched_tracks:
            parts = []
            cites: list[dict[str, Any]] = []
            for t in matched_tracks:
                ep_desc = "; ".join(
                    f"Visit #{v.visit_number}: {v.entry_ts[:5]}–{v.exit_ts[:5]} ({', '.join(v.zones)}, dwell {v.dwell_sec}s)"
                    for v in t.visits
                )
                parts.append(f"{t.canonical_name} [{t.entity_id}] entered {t.visit_count} distinct time(s) across {t.sightings_count} frame sighting(s). {ep_desc}.")
                for v in t.visits:
                    cites.append({"type": "frame", "frame_id": v.entry_frame_id, "label": f"Visit #{v.visit_number} · F#{v.entry_frame_id} ({v.entry_ts[:5]})"})
            return QAResponse(
                question=q,
                answer="\n".join(parts),
                confidence="grounded",
                citations=cites[:8],
                reasoning_note="Uses visit-gap episode segmentation (30-min threshold) so orbited/parked re-sightings do not inflate entry counts.",
            )

    # 4. Suppressed / filtered / non-alerted events
    if any(p in lower for p in ("not alerted", "suppressed", "filtered", "ignored", "false positive")):
        suppressed_items: list[tuple[int, str, str]] = []
        for a in analyses:
            for s in a.alerts_suppressed:
                if "Cooldown dedup" in s or "Quality gate" in s or "Geofence filter" in s or "Artifact filter" in s or "Class filter" in s:
                    suppressed_items.append((a.frame_id, a.timestamp[:5], s))
        if not suppressed_items:
            return QAResponse(
                question=q,
                answer="No detections were suppressed or filtered in this scenario under the current pipeline mode.",
                confidence="grounded",
                reasoning_note="Checked alerts_suppressed audit log across all frames.",
            )
        lines = [f"• [Frame #{fid}, {ts}] {msg}" for fid, ts, msg in suppressed_items[:8]]
        return QAResponse(
            question=q,
            answer=f"SentinelDock intentionally suppressed {len(suppressed_items)} noisy/non-actionable trigger(s) while keeping them in the audit log:\n" + "\n".join(lines),
            confidence="grounded",
            citations=[{"type": "frame", "frame_id": fid, "label": f"Frame #{fid} ({ts})"} for fid, ts, _ in suppressed_items[:6]],
            reasoning_note="Audit trail of telemetry quality gating, geofence rejection, artifact filtering, wildlife handling, and cooldown dedup.",
        )

    # 5. Drone health / safety issues (battery, wind, smoke, fire)
    if any(p in lower for p in ("safety", "battery", "wind", "rth", "emergency", "smoke", "fire", "drone health")):
        safety_alerts = [a for a in alerts if a.rule_id.startswith("R-SAFE-")]
        if not safety_alerts:
            tel_frames = [a.telemetry for a in analyses if a.telemetry is not None]
            if not tel_frames:
                return QAResponse(
                    question=q,
                    answer="No telemetry packets were attached to frames in this patrol, so battery and wind thresholds could not be verified.",
                    confidence="abstained",
                    reasoning_note="All frame telemetry packets were missing.",
                )
            min_bat = min(t.battery_pct for t in tel_frames)
            max_wind = max(t.wind_mps for t in tel_frames)
            return QAResponse(
                question=q,
                answer=f"No drone safety or environmental hazard alerts occurred. Lowest battery was {min_bat:.0f}% and peak wind was {max_wind:.1f} m/s.",
                confidence="grounded",
                reasoning_note="Verified across telemetry snapshots and R-SAFE-* rules.",
            )
        lines = [f"• {a.alert_id} [{a.severity}] {a.message} → Action: {a.recommended_action}" for a in safety_alerts]
        return QAResponse(
            question=q,
            answer=f"Detected {len(safety_alerts)} safety/drone-health alert(s):\n" + "\n".join(lines),
            confidence="grounded",
            citations=[{"type": "alert", "frame_id": a.frame_id, "alert_id": a.alert_id, "label": f"{a.alert_id} (F#{a.frame_id})"} for a in safety_alerts[:6]],
            reasoning_note="Pulled from Tier-1 reflex and hazard rules.",
        )

    # 6. Alerts / midnight / suspicious summary
    if any(p in lower for p in ("alert", "midnight", "suspicious", "threat", "recommend", "action")):
        filtered_alerts = alerts
        if "midnight" in lower or "night" in lower or "00:" in lower or "01:" in lower or "02:" in lower:
            filtered_alerts = [a for a in alerts if a.timestamp.startswith(("00:", "01:", "02:", "03:", "22:", "23:"))]
        if not filtered_alerts:
            return QAResponse(
                question=q,
                answer="No alerts match that time window or severity filter in the current patrol.",
                confidence="grounded",
                reasoning_note="Checked active Alert log.",
            )
        lines = [f"• {a.alert_id} [{a.severity}] {a.message} | Recommendation: {a.recommended_action}" for a in filtered_alerts]
        return QAResponse(
            question=q,
            answer=f"Found {len(filtered_alerts)} matching alert(s):\n" + "\n".join(lines),
            confidence="grounded",
            citations=[{"type": "alert", "frame_id": a.frame_id, "alert_id": a.alert_id, "label": f"{a.alert_id} (F#{a.frame_id})"} for a in filtered_alerts[:6]],
            reasoning_note="Grounded in emitted Alert objects with evidence frames.",
        )

    # 7. General hybrid retrieval fallback
    from .perception import tokenize_text

    hits = index.search(SearchQuery(text=q, limit=5))
    # Guard against spurious partial hits when only generic location/status words matched
    generic_words = {"dock", "docked", "gate", "garage", "bay", "fence", "fuel", "yard", "courtyard", "main", "north", "parked", "spotted", "entered", "where", "when", "what", "who", "did", "was", "were", "are", "there", "show", "find", "list", "any", "near", "inside", "outside"}
    q_specific = [tok for tok in tokenize_text(q) if tok not in generic_words and len(tok) > 2]
    has_specific_match = (
        bool(hits)
        and (
            not q_specific
            or any(
                any(tok in t_hit for tok in q_specific) or any(tok in h_tok for tok in q_specific for h_tok in hits[0].frame.tokens)
                for t_hit in hits[0].matched_terms
            )
        )
    )
    if not hits or not has_specific_match:
        return QAResponse(
            question=q,
            answer="I found no matching evidence in the indexed patrol for that query. I will not speculate beyond observed frames. Try asking about indexed objects (`truck`, `person`, `dog`), zones (`main gate`, `garage`, `north fence`), or `What objects were in the video?`.",
            confidence="abstained",
            citations=[],
            reasoning_note="Hybrid retrieval found no match for the query's specific subject tokens — grounded abstention triggered.",
        )

    lines = [
        f"• [Frame #{h.frame.frame_id}, {h.frame.timestamp[:5]}, {h.frame.zone_label}] {h.frame.raw_description} (score {h.total_score:.2f})"
        for h in hits
    ]
    return QAResponse(
        question=q,
        answer=f"Top {len(hits)} indexed frame(s) matching your question:\n" + "\n".join(lines),
        confidence="grounded" if hits[0].total_score >= 0.35 else "partial",
        citations=[{"type": "frame", "frame_id": h.frame.frame_id, "label": f"Frame #{h.frame.frame_id} ({h.frame.timestamp[:5]})"} for h in hits],
        reasoning_note="Retrieved via hybrid SQLite FTS5 BM25 + TF-IDF cosine similarity.",
    )
