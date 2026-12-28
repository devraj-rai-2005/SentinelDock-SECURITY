"""Reproducible synthetic ablation benchmark separating security/perception from drone-health telemetry.

Compares:
1. Baseline A (`naive_single_frame`): single-frame rules, no telemetry gating, no geofence, no tracking/dedup.
2. Variant B  (`telemetry_gated`):    adds telemetry quality scoring, geofence rejection & time-of-day policy.
3. Proposed C (`full_agent`):         adds stateful EntityTrack re-ID, cooldown dedup & multi-zone escalation.

Evaluation discipline:
- Security/perception alerts (`rule_id not in DRONE_HEALTH_RULES`) are scored strictly against
  `expected_incident_group` and `is_false_positive_trap`.
- Drone-health telemetry alerts (`R-SAFE-BATTERY`, `R-SAFE-WIND`) are scored separately against
  `expected_health_groups` so a legitimate low-battery or wind alert on a benign/clear frame
  never inflates security TP or falsely triggers a security FP.
- Deduplicated alerts in `full_agent` mode credit coverage for positive frames listed in
  `evidence_frame_ids` (using set membership so no frame is ever double-counted).
"""

from __future__ import annotations

from dataclasses import asdict, dataclass
from typing import Any

from .models import AblationMode
from .pipeline import DroneSecurityAgent, RunResult
from .scenarios import ScenarioSpec, build_scenarios

ABLATION_MODES: tuple[AblationMode, ...] = (
    "naive_single_frame",
    "telemetry_gated",
    "full_agent",
)

DRONE_HEALTH_RULES: frozenset[str] = frozenset({"R-SAFE-BATTERY", "R-SAFE-WIND"})
HEALTH_GROUP_TO_RULE: dict[str, str] = {
    "battery_critical": "R-SAFE-BATTERY",
    "high_wind": "R-SAFE-WIND",
}
CRITICAL_SAFETY_GROUPS: frozenset[str] = frozenset(
    {
        "midnight_gate_loiter",
        "fuel_intruder",
        "coordinated_breach",
        "getaway_suv",
        "fuel_smoke",
        "battery_critical",
        "high_wind",
    }
)


@dataclass
class ModeMetrics:
    mode: AblationMode
    scenario_id: str
    total_frames: int
    # Alert counts (separated + total)
    total_alerts_emitted: int
    security_alerts_emitted: int
    drone_health_alerts_emitted: int
    # Security / Perception metrics (excludes drone-health telemetry rules)
    true_positive_frames: int
    false_positive_frames: int
    missed_positive_frames: int
    precision: float
    recall: float
    f1: float
    false_positive_traps_total: int
    false_positive_traps_triggered: int
    incident_groups_total: int
    incident_groups_detected: int
    incident_recall: float
    alerts_per_true_incident: float
    # Drone-Health Safety metrics (evaluated per (frame_id, rule_id) pair — zero double-counting)
    health_tp: int
    health_fp: int
    health_fn: int
    health_precision: float
    health_recall: float
    health_f1: float
    health_groups_total: int
    health_groups_detected: int
    # Combined critical safety incident coverage (security critical + hazard + drone health)
    critical_safety_total: int
    critical_safety_detected: int
    critical_safety_recall: float
    # Tracking / suppression
    reid_error_count: int
    expected_vehicle_visits_total: int
    predicted_vehicle_visits_total: int
    suppressed_count: int

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def _match_vehicle_visits(result: RunResult, expected: dict[str, int]) -> tuple[int, int, int]:
    """Return (expected_total, predicted_total, absolute_error)."""
    exp_total = sum(expected.values())
    pred_total = 0
    err = 0
    for key, exp_count in expected.items():
        k_low = key.lower().replace(" ", "")
        matched_tracks = [
            t
            for t in result.tracks
            if t.category == "vehicle" and k_low in t.canonical_name.lower().replace(" ", "")
        ]
        pred_count = sum(t.visit_count for t in matched_tracks)
        pred_total += pred_count
        err += abs(pred_count - exp_count)
    return exp_total, pred_total, err


def evaluate_run(spec: ScenarioSpec, result: RunResult) -> ModeMetrics:
    # 1. Partition emitted alerts cleanly — zero overlap between buckets
    security_alerts = [a for a in result.alerts if a.rule_id not in DRONE_HEALTH_RULES]
    health_alerts = [a for a in result.alerts if a.rule_id in DRONE_HEALTH_RULES]

    sec_alerted_frames = {a.frame_id for a in security_alerts}
    sec_covered_frames = set(sec_alerted_frames)
    if result.mode == "full_agent":
        for a in security_alerts:
            sec_covered_frames.update(a.evidence_frame_ids)

    # 2. Security / Perception evaluation (frame-level set membership — never double-counted)
    sec_tp = 0
    sec_fp = 0
    sec_fn = 0
    traps_total = 0
    traps_triggered = 0
    sec_groups: dict[str, bool] = {}

    for frame in spec.frames:
        is_sec_positive = frame.expected_incident_group is not None
        if frame.expected_incident_group:
            sec_groups.setdefault(frame.expected_incident_group, False)
        if frame.is_false_positive_trap:
            traps_total += 1
            if frame.frame_id in sec_alerted_frames:
                traps_triggered += 1

        if is_sec_positive:
            if frame.frame_id in sec_covered_frames:
                sec_tp += 1
                sec_groups[frame.expected_incident_group] = True  # type: ignore[index]
            else:
                sec_fn += 1
        else:
            if frame.frame_id in sec_alerted_frames:
                sec_fp += 1

    sec_prec = sec_tp / (sec_tp + sec_fp) if (sec_tp + sec_fp) > 0 else 1.0
    sec_rec = sec_tp / (sec_tp + sec_fn) if (sec_tp + sec_fn) > 0 else 1.0
    sec_f1 = (2 * sec_prec * sec_rec / (sec_prec + sec_rec)) if (sec_prec + sec_rec) > 0 else 0.0
    sec_groups_total = len(sec_groups)
    sec_groups_hit = sum(1 for v in sec_groups.values() if v)
    sec_inc_recall = sec_groups_hit / sec_groups_total if sec_groups_total > 0 else 1.0
    sec_alerts_per_inc = (
        len(security_alerts) / sec_groups_total if sec_groups_total > 0 else float(len(security_alerts))
    )

    # 3. Drone-Health Safety evaluation (keyed by unique (frame_id, rule_id) pairs)
    expected_health_pairs: set[tuple[int, str]] = set()
    health_groups: dict[str, bool] = {}
    for frame in spec.frames:
        for hg in frame.expected_health_groups:
            rule_id = HEALTH_GROUP_TO_RULE.get(hg, hg)
            expected_health_pairs.add((frame.frame_id, rule_id))
            health_groups.setdefault(hg, False)

    emitted_health_pairs: set[tuple[int, str]] = {(a.frame_id, a.rule_id) for a in health_alerts}
    covered_health_pairs = set(emitted_health_pairs)
    if result.mode == "full_agent":
        for a in health_alerts:
            for fid in a.evidence_frame_ids:
                covered_health_pairs.add((fid, a.rule_id))

    health_tp = len(expected_health_pairs & covered_health_pairs)
    health_fn = len(expected_health_pairs - covered_health_pairs)
    health_fp = len(emitted_health_pairs - expected_health_pairs)

    for frame in spec.frames:
        for hg in frame.expected_health_groups:
            rule_id = HEALTH_GROUP_TO_RULE.get(hg, hg)
            if (frame.frame_id, rule_id) in covered_health_pairs:
                health_groups[hg] = True

    h_prec = health_tp / (health_tp + health_fp) if (health_tp + health_fp) > 0 else 1.0
    h_rec = health_tp / (health_tp + health_fn) if (health_tp + health_fn) > 0 else 1.0
    h_f1 = (2 * h_prec * h_rec / (h_prec + h_rec)) if (h_prec + h_rec) > 0 else 0.0
    h_groups_total = len(health_groups)
    h_groups_hit = sum(1 for v in health_groups.values() if v)

    # 4. Critical Safety Incident Summary (union of HIGH/CRITICAL security/hazard + health groups)
    crit_sec_groups: set[str] = {
        frame.expected_incident_group
        for frame in spec.frames
        if frame.expected_incident_group
        and (
            frame.expected_severity in ("HIGH", "CRITICAL")
            or frame.expected_incident_group in CRITICAL_SAFETY_GROUPS
        )
    }
    crit_status: dict[str, bool] = {}
    for g, hit in sec_groups.items():
        if g in crit_sec_groups:
            crit_status[g] = hit
    for g, hit in health_groups.items():
        crit_status[g] = hit
    crit_total = len(crit_status)
    crit_hit = sum(1 for v in crit_status.values() if v)
    crit_recall = crit_hit / crit_total if crit_total > 0 else 1.0

    exp_v, pred_v, reid_err = _match_vehicle_visits(result, spec.expected_vehicle_visits)
    suppressed_total = sum(len(a.alerts_suppressed) for a in result.analyses)

    return ModeMetrics(
        mode=result.mode,
        scenario_id=spec.scenario_id,
        total_frames=len(spec.frames),
        total_alerts_emitted=len(result.alerts),
        security_alerts_emitted=len(security_alerts),
        drone_health_alerts_emitted=len(health_alerts),
        true_positive_frames=sec_tp,
        false_positive_frames=sec_fp,
        missed_positive_frames=sec_fn,
        precision=round(sec_prec, 3),
        recall=round(sec_rec, 3),
        f1=round(sec_f1, 3),
        false_positive_traps_total=traps_total,
        false_positive_traps_triggered=traps_triggered,
        incident_groups_total=sec_groups_total,
        incident_groups_detected=sec_groups_hit,
        incident_recall=round(sec_inc_recall, 3),
        alerts_per_true_incident=round(sec_alerts_per_inc, 2),
        health_tp=health_tp,
        health_fp=health_fp,
        health_fn=health_fn,
        health_precision=round(h_prec, 3),
        health_recall=round(h_rec, 3),
        health_f1=round(h_f1, 3),
        health_groups_total=h_groups_total,
        health_groups_detected=h_groups_hit,
        critical_safety_total=crit_total,
        critical_safety_detected=crit_hit,
        critical_safety_recall=round(crit_recall, 3),
        reid_error_count=reid_err,
        expected_vehicle_visits_total=exp_v,
        predicted_vehicle_visits_total=pred_v,
        suppressed_count=suppressed_total,
    )


def run_full_benchmark() -> dict[str, Any]:
    """Run all 3 modes across all 4 deterministic synthetic scenarios and return separated metrics."""
    scenarios = build_scenarios()
    per_scenario: dict[str, dict[str, Any]] = {}
    agg_by_mode: dict[str, dict[str, Any]] = {}

    for mode in ABLATION_MODES:
        agg_by_mode[mode] = {
            "total_frames": 0,
            "total_alerts_emitted": 0,
            "security_alerts_emitted": 0,
            "drone_health_alerts_emitted": 0,
            "tp": 0,
            "fp": 0,
            "fn": 0,
            "traps_total": 0,
            "traps_triggered": 0,
            "groups_total": 0,
            "groups_hit": 0,
            "h_tp": 0,
            "h_fp": 0,
            "h_fn": 0,
            "h_groups_total": 0,
            "h_groups_hit": 0,
            "crit_total": 0,
            "crit_hit": 0,
            "reid_error": 0,
            "suppressed": 0,
        }

    for sid, spec in scenarios.items():
        per_scenario[sid] = {}
        for mode in ABLATION_MODES:
            agent = DroneSecurityAgent(mode=mode)
            try:
                res = agent.run_scenario(sid, spec.frames)
                m = evaluate_run(spec, res)
                per_scenario[sid][mode] = m.to_dict()

                a = agg_by_mode[mode]
                a["total_frames"] += m.total_frames
                a["total_alerts_emitted"] += m.total_alerts_emitted
                a["security_alerts_emitted"] += m.security_alerts_emitted
                a["drone_health_alerts_emitted"] += m.drone_health_alerts_emitted
                a["tp"] += m.true_positive_frames
                a["fp"] += m.false_positive_frames
                a["fn"] += m.missed_positive_frames
                a["traps_total"] += m.false_positive_traps_total
                a["traps_triggered"] += m.false_positive_traps_triggered
                a["groups_total"] += m.incident_groups_total
                a["groups_hit"] += m.incident_groups_detected
                a["h_tp"] += m.health_tp
                a["h_fp"] += m.health_fp
                a["h_fn"] += m.health_fn
                a["h_groups_total"] += m.health_groups_total
                a["h_groups_hit"] += m.health_groups_detected
                a["crit_total"] += m.critical_safety_total
                a["crit_hit"] += m.critical_safety_detected
                a["reid_error"] += m.reid_error_count
                a["suppressed"] += m.suppressed_count
            finally:
                agent.close()

    aggregate: dict[str, Any] = {}
    for mode, a in agg_by_mode.items():
        tp, fp, fn = a["tp"], a["fp"], a["fn"]
        prec = tp / (tp + fp) if (tp + fp) else 1.0
        rec = tp / (tp + fn) if (tp + fn) else 1.0
        f1 = (2 * prec * rec / (prec + rec)) if (prec + rec) else 0.0

        htp, hfp, hfn = a["h_tp"], a["h_fp"], a["h_fn"]
        h_prec = htp / (htp + hfp) if (htp + hfp) else 1.0
        h_rec = htp / (htp + hfn) if (htp + hfn) else 1.0
        h_f1 = (2 * h_prec * h_rec / (h_prec + h_rec)) if (h_prec + h_rec) else 0.0

        aggregate[mode] = {
            "mode": mode,
            "total_frames": a["total_frames"],
            "total_alerts_emitted": a["total_alerts_emitted"],
            "security_alerts_emitted": a["security_alerts_emitted"],
            "drone_health_alerts_emitted": a["drone_health_alerts_emitted"],
            "true_positive_frames": tp,
            "false_positive_frames": fp,
            "missed_positive_frames": fn,
            "precision": round(prec, 3),
            "recall": round(rec, 3),
            "f1": round(f1, 3),
            "false_positive_traps_total": a["traps_total"],
            "false_positive_traps_triggered": a["traps_triggered"],
            "incident_groups_total": a["groups_total"],
            "incident_groups_detected": a["groups_hit"],
            "incident_recall": round(a["groups_hit"] / a["groups_total"], 3) if a["groups_total"] else 1.0,
            "alerts_per_true_incident": round(a["security_alerts_emitted"] / a["groups_total"], 2) if a["groups_total"] else 0.0,
            "health_tp": htp,
            "health_fp": hfp,
            "health_fn": hfn,
            "health_precision": round(h_prec, 3),
            "health_recall": round(h_rec, 3),
            "health_f1": round(h_f1, 3),
            "health_groups_total": a["h_groups_total"],
            "health_groups_detected": a["h_groups_hit"],
            "critical_safety_total": a["crit_total"],
            "critical_safety_detected": a["crit_hit"],
            "critical_safety_recall": round(a["crit_hit"] / a["crit_total"], 3) if a["crit_total"] else 1.0,
            "reid_error_count": a["reid_error"],
            "suppressed_count": a["suppressed"],
        }

    base_total = aggregate["naive_single_frame"]["total_alerts_emitted"]
    full_total = aggregate["full_agent"]["total_alerts_emitted"]
    base_sec = aggregate["naive_single_frame"]["security_alerts_emitted"]
    full_sec = aggregate["full_agent"]["security_alerts_emitted"]

    return {
        "benchmark_type": "synthetic_deterministic",
        "disclaimer": (
            "Synthetic benchmark results over 4 curated deterministic scenarios (57 frames, 10 false-positive traps). "
            "Not real-world computer vision accuracy; raw aerial video evaluation remains future work."
        ),
        "aggregate": aggregate,
        "per_scenario": per_scenario,
        "headline": {
            "alert_reduction_pct": round(((base_total - full_total) / base_total) * 100.0, 1) if base_total else 0.0,
            "security_alert_reduction_pct": round(((base_sec - full_sec) / base_sec) * 100.0, 1) if base_sec else 0.0,
            "f1_gain": round(aggregate["full_agent"]["f1"] - aggregate["naive_single_frame"]["f1"], 3),
            "fp_traps_eliminated": (
                aggregate["naive_single_frame"]["false_positive_traps_triggered"]
                - aggregate["full_agent"]["false_positive_traps_triggered"]
            ),
            "reid_error_eliminated": (
                aggregate["naive_single_frame"]["reid_error_count"]
                - aggregate["full_agent"]["reid_error_count"]
            ),
        },
    }
