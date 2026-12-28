import { buildIndexedFrame } from './indexSearch';
import { computeQualityBreakdown, parseFrameDetections } from './perception';
import { generateOneSentenceSummary } from './qaAgent';
import { DEFAULT_ALERT_CONFIG, RuleEngine, type AlertConfig } from './rules';
import { DEFAULT_VISIT_GAP_SEC, EntityTracker } from './tracker';
import type { AblationMode, Alert, FrameAnalysis, FrameInput, IndexedFrame, RunResult } from './types';
import { resolveTimePolicy, resolveZone } from './zones';

export function runAgentPipeline(
  scenarioId: string,
  frames: FrameInput[],
  mode: AblationMode = 'full_agent',
  alertConfig: AlertConfig = DEFAULT_ALERT_CONFIG,
  visitGapSec = DEFAULT_VISIT_GAP_SEC
): RunResult {
  const tracker = new EntityTracker(visitGapSec, mode === 'full_agent');
  const rules = new RuleEngine(mode, alertConfig);
  const useGating = mode === 'telemetry_gated' || mode === 'full_agent';

  const analyses: FrameAnalysis[] = [];
  const logs: string[] = [];
  const alerts: Alert[] = [];
  const indexed: IndexedFrame[] = [];

  for (const frame of frames) {
    const [zone, distM] = resolveZone(frame.telemetry, frame.raw_description);
    const timePolicy = resolveTimePolicy(frame.timestamp);
    const quality = computeQualityBreakdown(frame.telemetry, frame.vlm_confidence);
    const detections = parseFrameDetections(frame, zone.zone_id, quality, useGating);
    const hhmm = frame.timestamp.slice(0, 5);
    const linkedIds: string[] = [];
    const frameLogs: string[] = [];

    for (const det of detections) {
      const track = tracker.update(frame, det, zone.zone_id);
      let logLine: string;
      if (track) {
        if (!linkedIds.includes(track.entity_id)) linkedIds.push(track.entity_id);
        const suffix = mode === 'full_agent' && track.category === 'vehicle' && track.visit_count >= 2 ? ` [Visit #${track.visit_count}]` : '';
        const verb = det.action === 'observed' || det.action === 'parked' || det.action === 'spotted' ? 'spotted' : det.action.replaceAll('_', ' ');
        logLine = `${det.label} ${verb} at ${zone.label.toLowerCase()}, ${hhmm}.${suffix}`;
      } else {
        logLine = `${det.label} at ${zone.label.toLowerCase()}, ${hhmm}.`;
      }
      det.event_log_text = logLine;
      frameLogs.push(logLine);
    }

    const { triggered, suppressed } = rules.evaluate(frame, zone, timePolicy, quality, detections, tracker);
    if (!frame.telemetry) {
      suppressed.push('Telemetry warning: packet missing; zone inferred from text hint and confidence downgraded');
    }
    const analysis: FrameAnalysis = {
      frame_id: frame.frame_id,
      timestamp: frame.timestamp,
      elapsed_sec: frame.telemetry ? frame.telemetry.elapsed_sec : frame.frame_id * 60,
      raw_description: frame.raw_description,
      telemetry: frame.telemetry,
      zone_id: zone.zone_id,
      zone_label: zone.label,
      zone_security_level: zone.security_level,
      time_policy: timePolicy,
      distance_from_property_m: distM,
      quality,
      detections,
      logs: frameLogs,
      alerts_triggered: triggered,
      alerts_suppressed: suppressed,
      linked_entity_ids: linkedIds,
      expected_incident_group: frame.expected_incident_group,
      expected_health_groups: frame.expected_health_groups,
      expected_severity: frame.expected_severity,
      is_false_positive_trap: frame.is_false_positive_trap,
      note: frame.note,
      image_data_url: frame.image_data_url,
    };

    analyses.push(analysis);
    logs.push(...frameLogs);
    alerts.push(...triggered);
    indexed.push(buildIndexedFrame(analysis));
  }

  const tracks = tracker.allTracks();
  return {
    mode,
    scenario_id: scenarioId,
    summary: generateOneSentenceSummary(analyses, tracks, alerts),
    analyses,
    logs,
    alerts,
    tracks,
    indexed,
  };
}
