"""Two-tier alert rule engine: Fast Reflex + Stateful Contextual Escalation.

Supports all three ablation modes cleanly so the dashboard and report can
quantify the exact impact of telemetry gating, policy awareness, temporal
confirmation, cooldown suppression, and cross-zone escalation.
"""

from __future__ import annotations

from dataclasses import dataclass

from .models import (
    AblationMode,
    Alert,
    Detection,
    EntityTrack,
    FrameInput,
    QualityBreakdown,
    Severity,
    TimePolicy,
    ZoneDefinition,
)
from .tracker import EntityTracker

SEVERITY_RANK: dict[Severity, int] = {
    "INFO": 0,
    "LOW": 1,
    "MEDIUM": 2,
    "HIGH": 3,
    "CRITICAL": 4,
}


@dataclass
class AlertConfig:
    min_alert_confidence: float = 0.45
    cooldown_sec: int = 300
    smoke_confirm_frames: int = 1
    battery_warning_pct: float = 20.0
    battery_critical_pct: float = 18.0
    wind_alert_mps: float = 14.0


class RuleEngine:
    """Evaluates security and drone-safety rules across frames."""

    def __init__(self, mode: AblationMode = "full_agent", config: AlertConfig | None = None) -> None:
        self.mode = mode
        self.config = config or AlertConfig()
        self._seq = 0
        self._last_alert_by_key: dict[str, tuple[int, Alert]] = {}
        self._smoke_streak_by_zone: dict[str, int] = {}

    def reset(self) -> None:
        self._seq = 0
        self._last_alert_by_key.clear()
        self._smoke_streak_by_zone.clear()

    def _next_id(self) -> str:
        self._seq += 1
        return f"ALT-{self._seq:03d}"

    def _emit_or_suppress(
        self,
        frame: FrameInput,
        alert: Alert,
        suppressed: list[str],
        triggered: list[Alert],
    ) -> None:
        # Naive and telemetry-only modes emit every raw trigger without cooldown dedup
        if self.mode != "full_agent":
            alert.alert_id = self._next_id()
            triggered.append(alert)
            return

        key = alert.dedup_key
        prev = self._last_alert_by_key.get(key)
        elapsed_now = frame.telemetry.elapsed_sec if frame.telemetry is not None else frame.frame_id * 60
        if prev is not None:
            prev_elapsed, prev_alert = prev
            dt = elapsed_now - prev_elapsed
            if dt <= self.config.cooldown_sec:
                # Allow emission only if severity strictly ESCALATED!
                if SEVERITY_RANK[alert.severity] > SEVERITY_RANK[prev_alert.severity]:
                    alert.alert_id = self._next_id()
                    alert.escalated_from = f"{prev_alert.alert_id} ({prev_alert.severity})"
                    self._last_alert_by_key[key] = (elapsed_now, alert)
                    triggered.append(alert)
                    return
                # Merge evidence frame into existing alert and suppress duplicate notification
                if frame.frame_id not in prev_alert.evidence_frame_ids:
                    prev_alert.evidence_frame_ids.append(frame.frame_id)
                prev_alert.suppressed_duplicates += 1
                suppressed.append(
                    f"Cooldown dedup: {alert.rule_id} at {alert.zone_label} merged into {prev_alert.alert_id} (dt={dt}s)"
                )
                return

        alert.alert_id = self._next_id()
        self._last_alert_by_key[key] = (elapsed_now, alert)
        triggered.append(alert)

    def evaluate(
        self,
        frame: FrameInput,
        zone: ZoneDefinition,
        time_policy: TimePolicy,
        quality: QualityBreakdown,
        detections: list[Detection],
        tracker: EntityTracker,
    ) -> tuple[list[Alert], list[str]]:
        triggered: list[Alert] = []
        suppressed: list[str] = []
        t = frame.telemetry
        hhmm = frame.timestamp[:5]
        use_gating = self.mode in ("telemetry_gated", "full_agent")
        use_context = self.mode == "full_agent"

        # Reset smoke streak if no hazard present in this frame
        hazard_zones = {d.zone_id for d in detections if d.category == "hazard"}
        for hz in list(self._smoke_streak_by_zone.keys()):
            if hz not in hazard_zones:
                self._smoke_streak_by_zone[hz] = 0

        for det in detections:
            # --- 1. Drone safety reflex rules (only when telemetry packet is present) ---
            if det.category == "drone_health" and t is not None:
                if "Battery" in det.label:
                    sev: Severity = "CRITICAL" if t.battery_pct <= self.config.battery_critical_pct else "HIGH"
                    alert = Alert(
                        alert_id="PENDING",
                        tier="reflex",
                        severity=sev,
                        rule_id="R-SAFE-BATTERY",
                        title="Drone Battery Critical — Recommend RTH",
                        message=f"Drone battery at {t.battery_pct:.0f}% while airborne over {zone.label}, {hhmm}.",
                        zone_id=zone.zone_id,
                        zone_label=zone.label,
                        timestamp=frame.timestamp,
                        frame_id=frame.frame_id,
                        evidence_frame_ids=[frame.frame_id],
                        entity_id=None,
                        confidence=1.0,
                        rationale=(
                            f"The deterministic safety rule raises a {sev} Return-to-Dock recommendation and notifies the operator "
                            f"because battery ({t.battery_pct:.0f}%) breached threshold ({self.config.battery_warning_pct:.0f}%) during {t.dock_state}."
                        ),
                        recommended_action=(
                            "Recommend immediate Return-to-Dock (RTH) and notify the operator for confirmation "
                            "(prototype does not execute MAVLink or dock flight commands)."
                        ),
                        dedup_key="R-SAFE-BATTERY|global",
                    )
                    self._emit_or_suppress(frame, alert, suppressed, triggered)
                    continue

                if "Wind" in det.label:
                    alert = Alert(
                        alert_id="PENDING",
                        tier="reflex",
                        severity="HIGH" if t.wind_mps >= 15.0 else "MEDIUM",
                        rule_id="R-SAFE-WIND",
                        title="High Wind Gust — Flight Stability Risk",
                        message=f"Wind gust {t.wind_mps:.1f} m/s recorded over {zone.label}, {hhmm}.",
                        zone_id=zone.zone_id,
                        zone_label=zone.label,
                        timestamp=frame.timestamp,
                        frame_id=frame.frame_id,
                        evidence_frame_ids=[frame.frame_id],
                        entity_id=None,
                        confidence=1.0,
                        rationale=f"Measured wind ({t.wind_mps:.1f} m/s) exceeds safe docked-patrol limit ({self.config.wind_alert_mps:.1f} m/s).",
                        recommended_action=(
                            "Recommend operator review for sheltered corridor hold or RTH if gusts persist >30s "
                            "(advisory only; prototype does not send flight commands)."
                        ),
                        dedup_key="R-SAFE-WIND|global",
                    )
                    self._emit_or_suppress(frame, alert, suppressed, triggered)
                    continue

            # --- 2. Geofence rejection (outside monitored property) ---
            if use_gating and zone.zone_id == "outside_perimeter":
                det.suppressed_reason = "Outside monitored property geofence"
                suppressed.append(f"Geofence filter: '{det.label}' ignored (outside_perimeter)")
                continue

            # --- 3. Telemetry confidence gating ---
            if use_gating and det.category != "hazard" and det.fused_conf < self.config.min_alert_confidence:
                det.suppressed_reason = f"Fused conf {det.fused_conf:.2f} < {self.config.min_alert_confidence:.2f} ({', '.join(quality.flags) or 'low_conf'})"
                suppressed.append(f"Quality gate: '{det.label}' suppressed (fused_conf={det.fused_conf:.2f})")
                continue

            # --- 4. Artifacts (shadows, waving tarps, blurry figures) ---
            if det.category == "artifact":
                if not use_gating:
                    alert = Alert(
                        alert_id="PENDING",
                        tier="reflex",
                        severity="HIGH" if time_policy == "after_hours" else "MEDIUM",
                        rule_id="R-NAIVE-MOTION",
                        title="Unverified Silhouette / Motion Detected",
                        message=f"{det.label} flagged at {zone.label}, {hhmm}.",
                        zone_id=zone.zone_id,
                        zone_label=zone.label,
                        timestamp=frame.timestamp,
                        frame_id=frame.frame_id,
                        evidence_frame_ids=[frame.frame_id],
                        entity_id=None,
                        confidence=det.raw_conf,
                        rationale="Naive single-frame rule fired without telemetry quality gating or artifact rejection.",
                        recommended_action="Manual video review required.",
                        dedup_key=f"R-NAIVE-MOTION|{zone.zone_id}|{frame.frame_id}",
                    )
                    self._emit_or_suppress(frame, alert, suppressed, triggered)
                else:
                    det.suppressed_reason = det.suppressed_reason or "Visual artifact / non-object motion"
                    suppressed.append(f"Artifact filter: '{det.label}' suppressed (conf={det.fused_conf:.2f})")
                continue

            # --- 5. Wildlife / animal ---
            if det.category == "animal":
                if not use_gating:
                    alert = Alert(
                        alert_id="PENDING",
                        tier="reflex",
                        severity="MEDIUM",
                        rule_id="R-NAIVE-MOVER",
                        title="Moving Object Detected",
                        message=f"{det.label} spotted at {zone.label}, {hhmm}.",
                        zone_id=zone.zone_id,
                        zone_label=zone.label,
                        timestamp=frame.timestamp,
                        frame_id=frame.frame_id,
                        evidence_frame_ids=[frame.frame_id],
                        entity_id=det.entity_id,
                        confidence=det.raw_conf,
                        rationale="Naive baseline alerts on any moving entity including wildlife.",
                        recommended_action="Verify if animal or threat.",
                        dedup_key=f"R-NAIVE-MOVER|{zone.zone_id}|{frame.frame_id}",
                    )
                    self._emit_or_suppress(frame, alert, suppressed, triggered)
                else:
                    det.suppressed_reason = "Benign wildlife classification"
                    suppressed.append(f"Class filter: '{det.label}' logged only (benign wildlife)")
                continue

            # --- 6. Environmental hazards (smoke / fire / spill) ---
            if det.category == "hazard":
                self._smoke_streak_by_zone[zone.zone_id] = self._smoke_streak_by_zone.get(zone.zone_id, 0) + 1
                streak = self._smoke_streak_by_zone[zone.zone_id]
                is_critical_zone = zone.security_level == "critical" or "fire" in det.label.lower()
                sev = "CRITICAL" if (is_critical_zone and streak >= 2) or "fire" in det.label.lower() else "HIGH"
                alert = Alert(
                    alert_id="PENDING",
                    tier="reflex" if sev == "HIGH" and streak == 1 else "contextual",
                    severity=sev,
                    rule_id="R-SAFE-HAZARD",
                    title=f"{det.label} Near {zone.label}",
                    message=f"{det.label} detected at {zone.label}, {hhmm}.",
                    zone_id=zone.zone_id,
                    zone_label=zone.label,
                    timestamp=frame.timestamp,
                    frame_id=frame.frame_id,
                    evidence_frame_ids=[frame.frame_id],
                    entity_id=det.entity_id,
                    confidence=det.fused_conf,
                    rationale=(
                        f"Hazard observed for {streak} consecutive frame(s) in {zone.security_level} zone ({zone.label})."
                    ),
                    recommended_action=(
                        "Recommend immediate fire-services dispatch and fuel-zone isolation; notify operator to keep drone upwind (advisory only)."
                        if sev == "CRITICAL"
                        else "Recommend zooming onto source to confirm ignition and alerting the on-site safety lead."
                    ),
                    dedup_key=f"R-SAFE-HAZARD|{zone.zone_id}",
                )
                self._emit_or_suppress(frame, alert, suppressed, triggered)
                continue

            # --- 7. Person rules (policy-aware + dwell + multi-zone escalation) ---
            track: EntityTrack | None = tracker.get(det.entity_id)
            if det.category == "person":
                if not use_gating:
                    alert = Alert(
                        alert_id="PENDING",
                        tier="reflex",
                        severity="HIGH" if time_policy == "after_hours" else "MEDIUM",
                        rule_id="R-NAIVE-PERSON",
                        title="Person Detected",
                        message=f"{det.label} {det.action} at {zone.label}, {hhmm}.",
                        zone_id=zone.zone_id,
                        zone_label=zone.label,
                        timestamp=frame.timestamp,
                        frame_id=frame.frame_id,
                        evidence_frame_ids=[frame.frame_id],
                        entity_id=det.entity_id,
                        confidence=det.raw_conf,
                        rationale="Naive baseline fires on every person frame regardless of authorization or context.",
                        recommended_action="Check camera feed.",
                        dedup_key=f"R-NAIVE-PERSON|{zone.zone_id}|{frame.frame_id}",
                    )
                    self._emit_or_suppress(frame, alert, suppressed, triggered)
                    continue

                # Authorized daytime staff allowed in permitted zones
                if det.is_authorized and time_policy == "daytime" and zone.day_allow_people:
                    suppressed.append(f"Policy allow: authorized '{det.label}' in {zone.label} (daytime)")
                    continue

                # Forced entry / tampering / weapon / critical zone breach
                if det.action in ("forced_entry", "tampering") or det.distinguisher == "crowbar":
                    evidence = track.frame_ids[-4:] if (use_context and track) else [frame.frame_id]
                    if track:
                        track.threat_score = min(100, max(track.threat_score, 96))
                    alert = Alert(
                        alert_id="PENDING",
                        tier="reflex",
                        severity="CRITICAL",
                        rule_id="R-SEC-FORCED-ENTRY",
                        title="Forced Entry / Tampering Detected",
                        message=f"{det.label} attempting {det.action.replace('_', ' ')} at {zone.label}, {hhmm}.",
                        zone_id=zone.zone_id,
                        zone_label=zone.label,
                        timestamp=frame.timestamp,
                        frame_id=frame.frame_id,
                        evidence_frame_ids=evidence,
                        entity_id=det.entity_id,
                        confidence=det.fused_conf,
                        rationale=f"Active tampering/forced-entry cue ({det.distinguisher or det.action}) at {zone.label}.",
                        recommended_action="Dispatch security/police immediately, maintain drone spotlight & live tracking, preserve clip.",
                        dedup_key=f"R-SEC-INTRUSION|{det.entity_id or zone.zone_id}",
                    )
                    self._emit_or_suppress(frame, alert, suppressed, triggered)
                    continue

                # After-hours person in non-permitted zone
                if time_policy == "after_hours" and not zone.night_allow_people:
                    dwell = tracker.current_dwell_in_zone(det.entity_id, zone.zone_id) if use_context else 0
                    recent_zones = tracker.unique_zones_in_latest_visit(det.entity_id) if use_context else [zone.zone_id]
                    is_progression = use_context and len(recent_zones) >= 2
                    is_loiter = det.action in ("loitering", "crouching", "probing", "climbing") or dwell >= zone.loiter_sec_night

                    if use_context and len(recent_zones) >= 3:
                        sev = "CRITICAL"
                        rule_id = "R-CTX-PROGRESSION"
                        title = "Multi-Zone Intrusion Escalation"
                        msg = f"{det.label} progressed across {len(recent_zones)} zones ({' → '.join(recent_zones)}) reaching {zone.label}, {hhmm}."
                        action_text = "Immediate security dispatch & lock down perimeter; keep drone on active follow."
                        tier = "contextual"
                        if track:
                            track.threat_score = min(100, 88 + len(recent_zones) * 3)
                    elif is_progression:
                        sev = "HIGH"
                        rule_id = "R-CTX-PROGRESSION"
                        title = "Cross-Zone After-Hours Intrusion"
                        msg = f"{det.label} moved from {recent_zones[-2]} to {zone.label}, {hhmm}."
                        action_text = "Alert on-call guard, activate deterrent strobe, and track trajectory toward buildings."
                        tier = "contextual"
                        if track:
                            track.threat_score = min(100, max(track.threat_score, 78))
                    elif is_loiter:
                        sev = "HIGH"
                        rule_id = "R-SEC-LOITER-NIGHT"
                        title = "After-Hours Loitering Detected"
                        verb = "loitering" if det.action != "crouching" else "crouching"
                        msg = f"{det.label} {verb} at {zone.label}, {hhmm}."
                        action_text = "Trigger spotlight/audio deterrence warning and notify property security."
                        tier = "contextual" if use_context and dwell > 0 else "reflex"
                        if track:
                            track.threat_score = min(100, max(track.threat_score, 72))
                    else:
                        sev = "MEDIUM"
                        rule_id = "R-SEC-AFTERHOURS-PERSON"
                        title = "Unauthorized After-Hours Person"
                        msg = f"{det.label} {det.action} at {zone.label}, {hhmm}."
                        action_text = "Monitor entity track; escalate if person lingers past policy threshold or enters restricted zone."
                        tier = "reflex"
                        if track:
                            track.threat_score = min(100, max(track.threat_score, 48))

                    evidence = track.frame_ids[-5:] if (use_context and track) else [frame.frame_id]
                    dedup_key = f"R-SEC-INTRUSION|{det.entity_id or zone.zone_id}" if use_context else f"{rule_id}|{zone.zone_id}|{frame.frame_id}"
                    alert = Alert(
                        alert_id="PENDING",
                        tier=tier,
                        severity=sev,
                        rule_id=rule_id,
                        title=title,
                        message=msg,
                        zone_id=zone.zone_id,
                        zone_label=zone.label,
                        timestamp=frame.timestamp,
                        frame_id=frame.frame_id,
                        evidence_frame_ids=evidence,
                        entity_id=det.entity_id,
                        confidence=det.fused_conf,
                        rationale=(
                            f"After-hours policy prohibits personnel in {zone.label}; "
                            f"dwell={dwell}s, zones_visited={len(recent_zones)}, fused_conf={det.fused_conf:.2f}."
                        ),
                        recommended_action=action_text,
                        dedup_key=dedup_key,
                    )
                    self._emit_or_suppress(frame, alert, suppressed, triggered)
                elif not zone.day_allow_people:
                    alert = Alert(
                        alert_id="PENDING",
                        tier="reflex",
                        severity="MEDIUM",
                        rule_id="R-SEC-RESTRICTED-ZONE",
                        title="Person in Restricted Perimeter Zone",
                        message=f"{det.label} at {zone.label}, {hhmm}.",
                        zone_id=zone.zone_id,
                        zone_label=zone.label,
                        timestamp=frame.timestamp,
                        frame_id=frame.frame_id,
                        evidence_frame_ids=[frame.frame_id],
                        entity_id=det.entity_id,
                        confidence=det.fused_conf,
                        rationale=f"Zone {zone.label} disallows pedestrian entry even during daytime.",
                        recommended_action="Confirm maintenance authorization with site manager.",
                        dedup_key=f"R-SEC-RESTRICTED|{det.entity_id or zone.zone_id}",
                    )
                    self._emit_or_suppress(frame, alert, suppressed, triggered)
                continue

            # --- 8. Vehicle rules ---
            if det.category == "vehicle":
                if not use_gating:
                    alert = Alert(
                        alert_id="PENDING",
                        tier="reflex",
                        severity="MEDIUM",
                        rule_id="R-NAIVE-VEHICLE",
                        title="Vehicle Sighted",
                        message=f"{det.label} spotted at {zone.label}, {hhmm}.",
                        zone_id=zone.zone_id,
                        zone_label=zone.label,
                        timestamp=frame.timestamp,
                        frame_id=frame.frame_id,
                        evidence_frame_ids=[frame.frame_id],
                        entity_id=det.entity_id,
                        confidence=det.raw_conf,
                        rationale="Naive baseline fires an alert on every vehicle sighting.",
                        recommended_action="Review vehicle entry.",
                        dedup_key=f"R-NAIVE-VEHICLE|{zone.zone_id}|{frame.frame_id}",
                    )
                    self._emit_or_suppress(frame, alert, suppressed, triggered)
                    continue

                if time_policy == "after_hours" and not zone.night_allow_vehicles:
                    suspicious_lights = det.distinguisher in ("lights off", "headlights off")
                    sev = "HIGH" if suspicious_lights or det.action in ("waiting", "idling") else "MEDIUM"
                    if track:
                        track.threat_score = min(100, max(track.threat_score, 74 if sev == "HIGH" else 52))
                    alert = Alert(
                        alert_id="PENDING",
                        tier="reflex",
                        severity=sev,
                        rule_id="R-SEC-AFTERHOURS-VEHICLE",
                        title="After-Hours Vehicle Presence",
                        message=f"{det.label} {det.action} at {zone.label}, {hhmm}.",
                        zone_id=zone.zone_id,
                        zone_label=zone.label,
                        timestamp=frame.timestamp,
                        frame_id=frame.frame_id,
                        evidence_frame_ids=track.frame_ids[-4:] if (use_context and track) else [frame.frame_id],
                        entity_id=det.entity_id,
                        confidence=det.fused_conf,
                        rationale=(
                            f"Vehicles are disallowed in {zone.label} after hours"
                            + (f"; suspicious cue: {det.distinguisher}." if suspicious_lights else ".")
                        ),
                        recommended_action="Verify vehicle authorization, log entry trajectory, and keep gate camera recording.",
                        dedup_key=f"R-SEC-VEHICLE-NIGHT|{det.entity_id or zone.zone_id}",
                    )
                    self._emit_or_suppress(frame, alert, suppressed, triggered)
                elif use_context and track and track.visit_count >= 2 and det.action in ("entering", "parked", "spotted") and not det.is_authorized:
                    # Informational low-severity insight for repeat visits during daytime
                    alert = Alert(
                        alert_id="PENDING",
                        tier="contextual",
                        severity="LOW",
                        rule_id="R-CTX-REPEAT-VEHICLE",
                        title=f"Repeat Vehicle Visit (#{track.visit_count})",
                        message=f"{det.label} returned to {zone.label}, {hhmm} (visit #{track.visit_count} today).",
                        zone_id=zone.zone_id,
                        zone_label=zone.label,
                        timestamp=frame.timestamp,
                        frame_id=frame.frame_id,
                        evidence_frame_ids=list(track.frame_ids[-4:]),
                        entity_id=det.entity_id,
                        confidence=det.fused_conf,
                        rationale=(
                            f"Entity tracker matched {track.canonical_name} across {len(track.visits)} distinct visit episodes "
                            f"(first seen {track.first_seen_ts[:5]})."
                        ),
                        recommended_action="Log repeat visit for owner review; no urgent dispatch required during daytime.",
                        dedup_key=f"R-CTX-REPEAT|{track.entity_id}|v{track.visit_count}",
                    )
                    self._emit_or_suppress(frame, alert, suppressed, triggered)
                else:
                    suppressed.append(f"Policy allow: daytime vehicle '{det.label}' logged at {zone.label}")

        return triggered, suppressed
