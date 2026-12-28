"""End-to-end DroneSecurityAgent orchestrating telemetry fusion, perception, tracking, alerting, indexing, and Q&A."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from .index import FrameIndex, SearchHit, SearchQuery
from .models import AblationMode, Alert, EntityTrack, FrameAnalysis, FrameInput
from .perception import compute_quality_breakdown, parse_frame_detections
from .qa_agent import QAResponse, answer_question, generate_one_sentence_summary
from .rules import AlertConfig, RuleEngine
from .tracker import EntityTracker
from .zones import resolve_time_policy, resolve_zone


@dataclass
class RunResult:
    mode: AblationMode
    scenario_id: str
    analyses: list[FrameAnalysis] = field(default_factory=list)
    logs: list[str] = field(default_factory=list)
    alerts: list[Alert] = field(default_factory=list)
    tracks: list[EntityTrack] = field(default_factory=list)
    summary: str = ""

    def to_dict(self) -> dict[str, Any]:
        return {
            "mode": self.mode,
            "scenario_id": self.scenario_id,
            "summary": self.summary,
            "analyses": [a.to_dict() for a in self.analyses],
            "logs": list(self.logs),
            "alerts": [a.to_dict() for a in self.alerts],
            "tracks": [t.to_dict() for t in self.tracks],
        }


class DroneSecurityAgent:
    """Stateful autonomous drone security & safety analyst."""

    def __init__(
        self,
        mode: AblationMode = "full_agent",
        alert_config: AlertConfig | None = None,
        visit_gap_sec: int = 1800,
    ) -> None:
        self.mode = mode
        self.tracker = EntityTracker(visit_gap_sec=visit_gap_sec, enabled=(mode == "full_agent"))
        self.rules = RuleEngine(mode=mode, config=alert_config)
        self.index = FrameIndex()
        self.analyses: list[FrameAnalysis] = []
        self.alerts: list[Alert] = []
        self.logs: list[str] = []

    def reset(self) -> None:
        self.tracker.reset()
        self.rules.reset()
        self.index.reset()
        self.analyses.clear()
        self.alerts.clear()
        self.logs.clear()

    def process_frame(self, frame: FrameInput) -> FrameAnalysis:
        use_gating = self.mode in ("telemetry_gated", "full_agent")
        zone, dist_m = resolve_zone(frame.telemetry, frame.raw_description)
        time_policy = resolve_time_policy(frame.timestamp)
        quality = compute_quality_breakdown(frame.telemetry, base_conf=frame.vlm_confidence)

        detections = parse_frame_detections(
            frame=frame,
            zone_id=zone.zone_id,
            quality=quality,
            use_telemetry_gating=use_gating,
        )

        linked_ids: list[str] = []
        frame_logs: list[str] = []
        hhmm = frame.timestamp[:5]

        for det in detections:
            track = self.tracker.update(frame, det, zone.zone_id)
            if track is not None:
                if track.entity_id not in linked_ids:
                    linked_ids.append(track.entity_id)
                visit_suffix = (
                    f" [Visit #{track.visit_count}]"
                    if self.mode == "full_agent" and track.category == "vehicle" and track.visit_count >= 2
                    else ""
                )
                verb = "spotted" if det.action in ("observed", "parked", "spotted") else det.action.replace("_", " ")
                log_line = f"{det.label} {verb} at {zone.label.lower()}, {hhmm}.{visit_suffix}"
            else:
                log_line = f"{det.label} at {zone.label.lower()}, {hhmm}."
            det.event_log_text = log_line
            frame_logs.append(log_line)

        triggered, suppressed = self.rules.evaluate(
            frame=frame,
            zone=zone,
            time_policy=time_policy,
            quality=quality,
            detections=detections,
            tracker=self.tracker,
        )

        elapsed = frame.telemetry.elapsed_sec if frame.telemetry is not None else frame.frame_id * 60
        if frame.telemetry is None:
            suppressed.append("Telemetry warning: packet missing; zone inferred from text hint and confidence downgraded")
        analysis = FrameAnalysis(
            frame_id=frame.frame_id,
            timestamp=frame.timestamp,
            elapsed_sec=elapsed,
            raw_description=frame.raw_description,
            telemetry=frame.telemetry,
            zone_id=zone.zone_id,
            zone_label=zone.label,
            zone_security_level=zone.security_level,
            time_policy=time_policy,
            distance_from_property_m=dist_m,
            quality=quality,
            detections=detections,
            logs=frame_logs,
            alerts_triggered=triggered,
            alerts_suppressed=suppressed,
            linked_entity_ids=linked_ids,
            expected_incident_group=frame.expected_incident_group,
            expected_health_groups=frame.expected_health_groups,
            expected_severity=frame.expected_severity,
            is_false_positive_trap=frame.is_false_positive_trap,
            note=frame.note,
        )

        self.analyses.append(analysis)
        self.logs.extend(frame_logs)
        self.alerts.extend(triggered)
        self.index.add_frame(analysis)
        return analysis

    def run_scenario(self, scenario_id: str, frames: list[FrameInput]) -> RunResult:
        self.reset()
        for frame in frames:
            self.process_frame(frame)
        tracks = self.tracker.all_tracks()
        summary = generate_one_sentence_summary(self.analyses, tracks, self.alerts)
        return RunResult(
            mode=self.mode,
            scenario_id=scenario_id,
            analyses=list(self.analyses),
            logs=list(self.logs),
            alerts=list(self.alerts),
            tracks=tracks,
            summary=summary,
        )

    def search(self, query: SearchQuery) -> list[SearchHit]:
        return self.index.search(query)

    def ask(self, question: str) -> QAResponse:
        return answer_question(question, self.analyses, self.tracker.all_tracks(), self.alerts, self.index)

    def close(self) -> None:
        self.index.close()
