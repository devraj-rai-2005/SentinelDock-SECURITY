"""Strict data models for SentinelDock's telemetry-fused drone agent pipeline."""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from typing import Any, Literal

AblationMode = Literal["naive_single_frame", "telemetry_gated", "full_agent"]
LightingMode = Literal["day", "dusk", "night_ir"]
DockState = Literal["docked", "takeoff", "patrol", "rth"]
Severity = Literal["INFO", "LOW", "MEDIUM", "HIGH", "CRITICAL"]
AlertTier = Literal["reflex", "contextual"]
TimePolicy = Literal["daytime", "after_hours"]
Category = Literal["vehicle", "person", "animal", "hazard", "drone_health", "artifact"]


@dataclass(frozen=True)
class ZoneDefinition:
    """Geofenced property zone with local map coordinates and operational policy."""

    zone_id: str
    label: str
    center_lat: float
    center_lon: float
    radius_m: float
    security_level: Literal["safe", "monitored", "restricted", "critical"]
    map_x: float  # 0..100 normalized SVG map coordinate
    map_y: float  # 0..100 normalized SVG map coordinate
    map_r: float  # normalized SVG radius
    day_allow_vehicles: bool = True
    day_allow_people: bool = True
    night_allow_vehicles: bool = False
    night_allow_people: bool = False
    loiter_sec_day: int = 300
    loiter_sec_night: int = 60
    description: str = ""


@dataclass(frozen=True)
class TelemetryPacket:
    """Synchronized flight and sensor telemetry attached to a video frame."""

    timestamp: str  # HH:MM:SS (24-hour property local time)
    elapsed_sec: int  # seconds since scenario start
    lat: float
    lon: float
    altitude_m: float
    yaw_deg: float
    gimbal_pitch_deg: float
    groundspeed_mps: float
    wind_mps: float
    battery_pct: float
    lighting_mode: LightingMode
    dock_state: DockState

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass(frozen=True)
class FrameInput:
    """Raw incoming frame payload (simulated text caption or VLM output)."""

    frame_id: int
    timestamp: str
    raw_description: str
    telemetry: TelemetryPacket | None
    scenario_id: str = "custom"
    vlm_confidence: float | None = None
    # Ground truth evaluation labels (optional; only populated in benchmark scenarios)
    expected_incident_group: str | None = None
    expected_health_groups: tuple[str, ...] = ()
    expected_severity: Severity | None = None
    is_false_positive_trap: bool = False
    note: str = ""

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass
class QualityBreakdown:
    """Telemetry-derived visual observation quality factors in [0, 1]."""

    base_score: float
    motion_blur_factor: float
    altitude_factor: float
    wind_factor: float
    lighting_factor: float
    gimbal_factor: float
    combined_quality: float
    flags: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass
class Detection:
    """Structured object, hazard, or telemetry observation extracted from a frame."""

    detection_id: str
    frame_id: int
    category: Category
    label: str
    color: str | None
    make_model: str | None
    distinguisher: str | None
    action: str
    attributes: list[str]
    raw_conf: float
    fused_conf: float
    zone_id: str
    is_authorized: bool = False
    is_uncertain_artifact: bool = False
    suppressed_reason: str | None = None
    entity_id: str | None = None
    event_log_text: str = ""

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass
class VisitEpisode:
    """A single contiguous entry-to-exit episode for a tracked entity."""

    visit_number: int
    entry_frame_id: int
    exit_frame_id: int
    entry_ts: str
    exit_ts: str
    entry_elapsed_sec: int
    exit_elapsed_sec: int
    zones: list[str]
    dwell_sec: int

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass
class EntityTrack:
    """Persistent cross-frame identity for a vehicle, person, or animal."""

    entity_id: str
    canonical_name: str
    category: Category
    fingerprint: str
    color: str | None
    make_model: str | None
    distinguisher: str | None
    first_seen_frame: int
    last_seen_frame: int
    first_seen_ts: str
    last_seen_ts: str
    last_elapsed_sec: int
    sightings_count: int
    visit_count: int
    zone_history: list[str] = field(default_factory=list)
    frame_ids: list[int] = field(default_factory=list)
    visits: list[VisitEpisode] = field(default_factory=list)
    threat_score: int = 0
    last_zone_id: str = "unknown"

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass
class Alert:
    """Security or drone-safety alert produced by Tier-1 reflex or Tier-2 context rules."""

    alert_id: str
    tier: AlertTier
    severity: Severity
    rule_id: str
    title: str
    message: str
    zone_id: str
    zone_label: str
    timestamp: str
    frame_id: int
    evidence_frame_ids: list[int]
    entity_id: str | None
    confidence: float
    rationale: str
    recommended_action: str
    escalated_from: str | None = None
    dedup_key: str = ""
    suppressed_duplicates: int = 0

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass
class FrameAnalysis:
    """Full output of processing a single frame through the agent pipeline."""

    frame_id: int
    timestamp: str
    elapsed_sec: int
    raw_description: str
    telemetry: TelemetryPacket | None
    zone_id: str
    zone_label: str
    zone_security_level: str
    time_policy: TimePolicy
    distance_from_property_m: float
    quality: QualityBreakdown
    detections: list[Detection]
    logs: list[str]
    alerts_triggered: list[Alert]
    alerts_suppressed: list[str]
    linked_entity_ids: list[str]
    expected_incident_group: str | None = None
    expected_health_groups: tuple[str, ...] = ()
    expected_severity: Severity | None = None
    is_false_positive_trap: bool = False
    note: str = ""

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass
class IndexedFrame:
    """Searchable frame-by-frame index record."""

    frame_id: int
    timestamp: str
    elapsed_sec: int
    zone_id: str
    zone_label: str
    time_policy: TimePolicy
    raw_description: str
    summary_text: str
    categories: list[str]
    object_labels: list[str]
    colors: list[str]
    entity_ids: list[str]
    alert_ids: list[str]
    max_severity: Severity | None
    combined_quality: float
    lighting_mode: LightingMode
    battery_pct: float
    wind_mps: float
    groundspeed_mps: float
    altitude_m: float
    lat: float
    lon: float
    tokens: list[str]

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)
