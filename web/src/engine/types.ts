export type AblationMode = 'naive_single_frame' | 'telemetry_gated' | 'full_agent';
export type LightingMode = 'day' | 'dusk' | 'night_ir';
export type DockState = 'docked' | 'takeoff' | 'patrol' | 'rth';
export type Severity = 'INFO' | 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
export type AlertTier = 'reflex' | 'contextual';
export type TimePolicy = 'daytime' | 'after_hours';
export type Category = 'vehicle' | 'person' | 'animal' | 'hazard' | 'drone_health' | 'artifact';

export interface ZoneDefinition {
  zone_id: string;
  label: string;
  center_lat: number;
  center_lon: number;
  radius_m: number;
  security_level: 'safe' | 'monitored' | 'restricted' | 'critical';
  map_x: number;
  map_y: number;
  map_r: number;
  day_allow_vehicles: boolean;
  day_allow_people: boolean;
  night_allow_vehicles: boolean;
  night_allow_people: boolean;
  loiter_sec_day: number;
  loiter_sec_night: number;
  description: string;
}

export interface TelemetryPacket {
  timestamp: string;
  elapsed_sec: number;
  lat: number;
  lon: number;
  altitude_m: number;
  yaw_deg: number;
  gimbal_pitch_deg: number;
  groundspeed_mps: number;
  wind_mps: number;
  battery_pct: number;
  lighting_mode: LightingMode;
  dock_state: DockState;
}

export interface FrameInput {
  frame_id: number;
  timestamp: string;
  raw_description: string;
  telemetry: TelemetryPacket | null;
  scenario_id: string;
  vlm_confidence?: number | null;
  expected_incident_group?: string | null;
  expected_health_groups?: string[];
  expected_severity?: Severity | null;
  is_false_positive_trap?: boolean;
  note?: string;
  image_data_url?: string;
}

export interface QualityBreakdown {
  base_score: number;
  motion_blur_factor: number;
  altitude_factor: number;
  wind_factor: number;
  lighting_factor: number;
  gimbal_factor: number;
  combined_quality: number;
  flags: string[];
}

export interface Detection {
  detection_id: string;
  frame_id: number;
  category: Category;
  label: string;
  color: string | null;
  make_model: string | null;
  distinguisher: string | null;
  action: string;
  attributes: string[];
  raw_conf: number;
  fused_conf: number;
  zone_id: string;
  is_authorized: boolean;
  is_uncertain_artifact: boolean;
  suppressed_reason: string | null;
  entity_id: string | null;
  event_log_text: string;
}

export interface VisitEpisode {
  visit_number: number;
  entry_frame_id: number;
  exit_frame_id: number;
  entry_ts: string;
  exit_ts: string;
  entry_elapsed_sec: number;
  exit_elapsed_sec: number;
  zones: string[];
  dwell_sec: number;
}

export interface EntityTrack {
  entity_id: string;
  canonical_name: string;
  category: Category;
  fingerprint: string;
  color: string | null;
  make_model: string | null;
  distinguisher: string | null;
  first_seen_frame: number;
  last_seen_frame: number;
  first_seen_ts: string;
  last_seen_ts: string;
  last_elapsed_sec: number;
  sightings_count: number;
  visit_count: number;
  zone_history: string[];
  frame_ids: number[];
  visits: VisitEpisode[];
  threat_score: number;
  last_zone_id: string;
}

export interface Alert {
  alert_id: string;
  tier: AlertTier;
  severity: Severity;
  rule_id: string;
  title: string;
  message: string;
  zone_id: string;
  zone_label: string;
  timestamp: string;
  frame_id: number;
  evidence_frame_ids: number[];
  entity_id: string | null;
  confidence: number;
  rationale: string;
  recommended_action: string;
  escalated_from: string | null;
  dedup_key: string;
  suppressed_duplicates: number;
}

export interface FrameAnalysis {
  frame_id: number;
  timestamp: string;
  elapsed_sec: number;
  raw_description: string;
  telemetry: TelemetryPacket | null;
  zone_id: string;
  zone_label: string;
  zone_security_level: string;
  time_policy: TimePolicy;
  distance_from_property_m: number;
  quality: QualityBreakdown;
  detections: Detection[];
  logs: string[];
  alerts_triggered: Alert[];
  alerts_suppressed: string[];
  linked_entity_ids: string[];
  expected_incident_group?: string | null;
  expected_health_groups?: string[];
  expected_severity?: Severity | null;
  is_false_positive_trap?: boolean;
  note?: string;
  image_data_url?: string;
}

export interface IndexedFrame {
  frame_id: number;
  timestamp: string;
  elapsed_sec: number;
  zone_id: string;
  zone_label: string;
  time_policy: TimePolicy;
  raw_description: string;
  summary_text: string;
  categories: string[];
  object_labels: string[];
  colors: string[];
  entity_ids: string[];
  alert_ids: string[];
  max_severity: Severity | null;
  combined_quality: number;
  lighting_mode: LightingMode;
  battery_pct: number;
  wind_mps: number;
  groundspeed_mps: number;
  altitude_m: number;
  lat: number;
  lon: number;
  tokens: string[];
}

export interface RunResult {
  mode: AblationMode;
  scenario_id: string;
  summary: string;
  analyses: FrameAnalysis[];
  logs: string[];
  alerts: Alert[];
  tracks: EntityTrack[];
  indexed: IndexedFrame[];
}

export interface ModeMetrics {
  mode: AblationMode;
  scenario_id?: string;
  total_frames: number;
  total_alerts_emitted: number;
  security_alerts_emitted: number;
  drone_health_alerts_emitted: number;
  true_positive_frames: number;
  false_positive_frames: number;
  missed_positive_frames: number;
  precision: number;
  recall: number;
  f1: number;
  false_positive_traps_total: number;
  false_positive_traps_triggered: number;
  incident_groups_total: number;
  incident_groups_detected: number;
  incident_recall: number;
  alerts_per_true_incident: number;
  health_tp: number;
  health_fp: number;
  health_fn: number;
  health_precision: number;
  health_recall: number;
  health_f1: number;
  health_groups_total: number;
  health_groups_detected: number;
  critical_safety_total: number;
  critical_safety_detected: number;
  critical_safety_recall: number;
  reid_error_count: number;
  suppressed_count: number;
  expected_vehicle_visits_total?: number;
  predicted_vehicle_visits_total?: number;
}

export interface EngineDataBundle {
  meta: {
    system_name: string;
    version: string;
    generated_by: string;
    origin: { lat: number; lon: number; boundary_radius_m: number };
  };
  zones: ZoneDefinition[];
  scenarios: ScenarioDataset[];
  benchmark: {
    benchmark_type: string;
    disclaimer: string;
    aggregate: Record<AblationMode, ModeMetrics>;
    per_scenario: Record<string, Record<AblationMode, ModeMetrics>>;
    headline: {
      alert_reduction_pct: number;
      security_alert_reduction_pct: number;
      f1_gain: number;
      fp_traps_eliminated: number;
      reid_error_eliminated: number;
    };
  };
}

export interface SearchQuery {
  text?: string;
  category?: string;
  zone_id?: string;
  min_severity?: Severity | 'all';
  entity_id?: string;
  time_from?: string;
  time_to?: string;
  lighting_mode?: string;
  limit?: number;
}

export interface SearchHit {
  frame: IndexedFrame;
  total_score: number;
  bm25_score: number;
  vector_score: number;
  metadata_boost: number;
  matched_terms: string[];
}

export interface QACitation {
  type: 'frame' | 'alert';
  frame_id: number;
  alert_id?: string;
  label: string;
}

export interface QAResponse {
  question: string;
  answer: string;
  confidence: 'grounded' | 'partial' | 'abstained';
  citations: QACitation[];
  reasoning_note: string;
}

export interface ScenarioDataset {
  scenario_id: string;
  title: string;
  subtitle: string;
  expected_vehicle_visits: Record<string, number>;
  frame_count: number;
  frames: FrameInput[];
}
