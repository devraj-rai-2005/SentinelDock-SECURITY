import type {
  AblationMode,
  Alert,
  Detection,
  FrameInput,
  QualityBreakdown,
  Severity,
  TimePolicy,
  ZoneDefinition,
} from './types';
import { EntityTracker } from './tracker';

export const SEVERITY_RANK: Record<Severity, number> = {
  INFO: 0,
  LOW: 1,
  MEDIUM: 2,
  HIGH: 3,
  CRITICAL: 4,
};

export interface AlertConfig {
  min_alert_confidence: number;
  cooldown_sec: number;
  battery_warning_pct: number;
  battery_critical_pct: number;
  wind_alert_mps: number;
}

export const DEFAULT_ALERT_CONFIG: AlertConfig = {
  min_alert_confidence: 0.45,
  cooldown_sec: 300,
  battery_warning_pct: 20,
  battery_critical_pct: 18,
  wind_alert_mps: 14,
};

export class RuleEngine {
  private seq = 0;
  private lastByKey = new Map<string, { elapsed: number; alert: Alert }>();
  private smokeStreak = new Map<string, number>();

  constructor(private mode: AblationMode = 'full_agent', private config: AlertConfig = DEFAULT_ALERT_CONFIG) {}

  reset(): void {
    this.seq = 0;
    this.lastByKey.clear();
    this.smokeStreak.clear();
  }

  private nextId(): string {
    return `ALT-${String(++this.seq).padStart(3, '0')}`;
  }

  private emitOrSuppress(frame: FrameInput, alert: Alert, suppressed: string[], triggered: Alert[]): void {
    if (this.mode !== 'full_agent') {
      alert.alert_id = this.nextId();
      triggered.push(alert);
      return;
    }

    const prev = this.lastByKey.get(alert.dedup_key);
    const elapsedNow = frame.telemetry ? frame.telemetry.elapsed_sec : frame.frame_id * 60;
    if (prev) {
      const dt = elapsedNow - prev.elapsed;
      if (dt <= this.config.cooldown_sec) {
        if (SEVERITY_RANK[alert.severity] > SEVERITY_RANK[prev.alert.severity]) {
          alert.alert_id = this.nextId();
          alert.escalated_from = `${prev.alert.alert_id} (${prev.alert.severity})`;
          this.lastByKey.set(alert.dedup_key, { elapsed: elapsedNow, alert });
          triggered.push(alert);
          return;
        }
        if (!prev.alert.evidence_frame_ids.includes(frame.frame_id)) {
          prev.alert.evidence_frame_ids.push(frame.frame_id);
        }
        prev.alert.suppressed_duplicates += 1;
        suppressed.push(`Cooldown dedup: ${alert.rule_id} at ${alert.zone_label} merged into ${prev.alert.alert_id} (dt=${dt}s)`);
        return;
      }
    }

    alert.alert_id = this.nextId();
    this.lastByKey.set(alert.dedup_key, { elapsed: elapsedNow, alert });
    triggered.push(alert);
  }

  evaluate(
    frame: FrameInput,
    zone: ZoneDefinition,
    timePolicy: TimePolicy,
    quality: QualityBreakdown,
    detections: Detection[],
    tracker: EntityTracker
  ): { triggered: Alert[]; suppressed: string[] } {
    const triggered: Alert[] = [];
    const suppressed: string[] = [];
    const t = frame.telemetry;
    const hhmm = frame.timestamp.slice(0, 5);
    const useGating = this.mode === 'telemetry_gated' || this.mode === 'full_agent';
    const useContext = this.mode === 'full_agent';

    const hazardZones = new Set(detections.filter((d) => d.category === 'hazard').map((d) => d.zone_id));
    for (const hz of Array.from(this.smokeStreak.keys())) {
      if (!hazardZones.has(hz)) this.smokeStreak.set(hz, 0);
    }

    for (const det of detections) {
      if (det.category === 'drone_health' && t) {
        if (det.label.includes('Battery')) {
          const sev: Severity = t.battery_pct <= this.config.battery_critical_pct ? 'CRITICAL' : 'HIGH';
          this.emitOrSuppress(
            frame,
            {
              alert_id: 'PENDING',
              tier: 'reflex',
              severity: sev,
              rule_id: 'R-SAFE-BATTERY',
              title: 'Drone Battery Critical — Recommend RTH',
              message: `Drone battery at ${Math.round(t.battery_pct)}% while airborne over ${zone.label}, ${hhmm}.`,
              zone_id: zone.zone_id,
              zone_label: zone.label,
              timestamp: frame.timestamp,
              frame_id: frame.frame_id,
              evidence_frame_ids: [frame.frame_id],
              entity_id: null,
              confidence: 1,
              rationale: `The deterministic safety rule raises a ${sev} Return-to-Dock recommendation and notifies the operator because battery (${Math.round(t.battery_pct)}%) breached threshold (${this.config.battery_warning_pct}%) during ${t.dock_state}.`,
              recommended_action: 'Recommend immediate Return-to-Dock (RTH) and notify the operator for confirmation (prototype does not execute MAVLink or dock flight commands).',
              escalated_from: null,
              dedup_key: 'R-SAFE-BATTERY|global',
              suppressed_duplicates: 0,
            },
            suppressed,
            triggered
          );
          continue;
        }
        if (det.label.includes('Wind')) {
          this.emitOrSuppress(
            frame,
            {
              alert_id: 'PENDING',
              tier: 'reflex',
              severity: t.wind_mps >= 15 ? 'HIGH' : 'MEDIUM',
              rule_id: 'R-SAFE-WIND',
              title: 'High Wind Gust — Flight Stability Risk',
              message: `Wind gust ${t.wind_mps.toFixed(1)} m/s recorded over ${zone.label}, ${hhmm}.`,
              zone_id: zone.zone_id,
              zone_label: zone.label,
              timestamp: frame.timestamp,
              frame_id: frame.frame_id,
              evidence_frame_ids: [frame.frame_id],
              entity_id: null,
              confidence: 1,
              rationale: `Measured wind (${t.wind_mps.toFixed(1)} m/s) exceeds safe docked-patrol limit (${this.config.wind_alert_mps} m/s).`,
              recommended_action: 'Recommend operator review for sheltered corridor hold or RTH if gusts persist >30s (advisory only; prototype does not send flight commands).',
              escalated_from: null,
              dedup_key: 'R-SAFE-WIND|global',
              suppressed_duplicates: 0,
            },
            suppressed,
            triggered
          );
          continue;
        }
      }

      if (useGating && zone.zone_id === 'outside_perimeter') {
        det.suppressed_reason = 'Outside monitored property geofence';
        suppressed.push(`Geofence filter: '${det.label}' ignored (outside_perimeter)`);
        continue;
      }

      if (useGating && det.category !== 'hazard' && det.fused_conf < this.config.min_alert_confidence) {
        det.suppressed_reason = `Fused conf ${det.fused_conf.toFixed(2)} < ${this.config.min_alert_confidence.toFixed(2)} (${quality.flags.join(', ') || 'low_conf'})`;
        suppressed.push(`Quality gate: '${det.label}' suppressed (fused_conf=${det.fused_conf.toFixed(2)})`);
        continue;
      }

      if (det.category === 'artifact') {
        if (!useGating) {
          this.emitOrSuppress(
            frame,
            {
              alert_id: 'PENDING',
              tier: 'reflex',
              severity: timePolicy === 'after_hours' ? 'HIGH' : 'MEDIUM',
              rule_id: 'R-NAIVE-MOTION',
              title: 'Unverified Silhouette / Motion Detected',
              message: `${det.label} flagged at ${zone.label}, ${hhmm}.`,
              zone_id: zone.zone_id,
              zone_label: zone.label,
              timestamp: frame.timestamp,
              frame_id: frame.frame_id,
              evidence_frame_ids: [frame.frame_id],
              entity_id: null,
              confidence: det.raw_conf,
              rationale: 'Naive single-frame rule fired without telemetry quality gating or artifact rejection.',
              recommended_action: 'Manual video review required.',
              escalated_from: null,
              dedup_key: `R-NAIVE-MOTION|${zone.zone_id}|${frame.frame_id}`,
              suppressed_duplicates: 0,
            },
            suppressed,
            triggered
          );
        } else {
          det.suppressed_reason = det.suppressed_reason ?? 'Visual artifact / non-object motion';
          suppressed.push(`Artifact filter: '${det.label}' suppressed (conf=${det.fused_conf.toFixed(2)})`);
        }
        continue;
      }

      if (det.category === 'animal') {
        if (!useGating) {
          this.emitOrSuppress(
            frame,
            {
              alert_id: 'PENDING',
              tier: 'reflex',
              severity: 'MEDIUM',
              rule_id: 'R-NAIVE-MOVER',
              title: 'Moving Object Detected',
              message: `${det.label} spotted at ${zone.label}, ${hhmm}.`,
              zone_id: zone.zone_id,
              zone_label: zone.label,
              timestamp: frame.timestamp,
              frame_id: frame.frame_id,
              evidence_frame_ids: [frame.frame_id],
              entity_id: det.entity_id,
              confidence: det.raw_conf,
              rationale: 'Naive baseline alerts on any moving entity including wildlife.',
              recommended_action: 'Verify if animal or threat.',
              escalated_from: null,
              dedup_key: `R-NAIVE-MOVER|${zone.zone_id}|${frame.frame_id}`,
              suppressed_duplicates: 0,
            },
            suppressed,
            triggered
          );
        } else {
          det.suppressed_reason = 'Benign wildlife classification';
          suppressed.push(`Class filter: '${det.label}' logged only (benign wildlife)`);
        }
        continue;
      }

      if (det.category === 'hazard') {
        const streak = (this.smokeStreak.get(zone.zone_id) ?? 0) + 1;
        this.smokeStreak.set(zone.zone_id, streak);
        const isCriticalZone = zone.security_level === 'critical' || det.label.toLowerCase().includes('fire');
        const sev: Severity = (isCriticalZone && streak >= 2) || det.label.toLowerCase().includes('fire') ? 'CRITICAL' : 'HIGH';
        this.emitOrSuppress(
          frame,
          {
            alert_id: 'PENDING',
            tier: sev === 'HIGH' && streak === 1 ? 'reflex' : 'contextual',
            severity: sev,
            rule_id: 'R-SAFE-HAZARD',
            title: `${det.label} Near ${zone.label}`,
            message: `${det.label} detected at ${zone.label}, ${hhmm}.`,
            zone_id: zone.zone_id,
            zone_label: zone.label,
            timestamp: frame.timestamp,
            frame_id: frame.frame_id,
            evidence_frame_ids: [frame.frame_id],
            entity_id: det.entity_id,
            confidence: det.fused_conf,
            rationale: `Hazard observed for ${streak} consecutive frame(s) in ${zone.security_level} zone (${zone.label}).`,
            recommended_action:
              sev === 'CRITICAL'
                ? 'Recommend immediate fire-services dispatch and fuel-zone isolation; notify operator to keep drone upwind (advisory only).'
                : 'Recommend zooming onto source to confirm ignition and alerting the on-site safety lead.',
            escalated_from: null,
            dedup_key: `R-SAFE-HAZARD|${zone.zone_id}`,
            suppressed_duplicates: 0,
          },
          suppressed,
          triggered
        );
        continue;
      }

      const track = tracker.get(det.entity_id);
      if (det.category === 'person') {
        if (!useGating) {
          this.emitOrSuppress(
            frame,
            {
              alert_id: 'PENDING',
              tier: 'reflex',
              severity: timePolicy === 'after_hours' ? 'HIGH' : 'MEDIUM',
              rule_id: 'R-NAIVE-PERSON',
              title: 'Person Detected',
              message: `${det.label} ${det.action} at ${zone.label}, ${hhmm}.`,
              zone_id: zone.zone_id,
              zone_label: zone.label,
              timestamp: frame.timestamp,
              frame_id: frame.frame_id,
              evidence_frame_ids: [frame.frame_id],
              entity_id: det.entity_id,
              confidence: det.raw_conf,
              rationale: 'Naive baseline fires on every person frame regardless of authorization or context.',
              recommended_action: 'Check camera feed.',
              escalated_from: null,
              dedup_key: `R-NAIVE-PERSON|${zone.zone_id}|${frame.frame_id}`,
              suppressed_duplicates: 0,
            },
            suppressed,
            triggered
          );
          continue;
        }
        if (det.is_authorized && timePolicy === 'daytime' && zone.day_allow_people) {
          suppressed.push(`Policy allow: authorized '${det.label}' in ${zone.label} (daytime)`);
          continue;
        }
        if (['forced_entry', 'tampering'].includes(det.action) || det.distinguisher === 'crowbar') {
          if (track) track.threat_score = Math.min(100, Math.max(track.threat_score, 96));
          this.emitOrSuppress(
            frame,
            {
              alert_id: 'PENDING',
              tier: 'reflex',
              severity: 'CRITICAL',
              rule_id: 'R-SEC-FORCED-ENTRY',
              title: 'Forced Entry / Tampering Detected',
              message: `${det.label} attempting ${det.action.replaceAll('_', ' ')} at ${zone.label}, ${hhmm}.`,
              zone_id: zone.zone_id,
              zone_label: zone.label,
              timestamp: frame.timestamp,
              frame_id: frame.frame_id,
              evidence_frame_ids: useContext && track ? track.frame_ids.slice(-4) : [frame.frame_id],
              entity_id: det.entity_id,
              confidence: det.fused_conf,
              rationale: `Active tampering/forced-entry cue (${det.distinguisher ?? det.action}) at ${zone.label}.`,
              recommended_action: 'Dispatch security/police immediately, maintain drone spotlight & live tracking, preserve clip.',
              escalated_from: null,
              dedup_key: `R-SEC-INTRUSION|${det.entity_id ?? zone.zone_id}`,
              suppressed_duplicates: 0,
            },
            suppressed,
            triggered
          );
          continue;
        }
        if (timePolicy === 'after_hours' && !zone.night_allow_people) {
          const dwell = useContext ? tracker.currentDwellInZone(det.entity_id, zone.zone_id) : 0;
          const recentZones = useContext ? tracker.uniqueZonesInLatestVisit(det.entity_id) : [zone.zone_id];
          const isProg = useContext && recentZones.length >= 2;
          const isLoiter = ['loitering', 'crouching', 'probing', 'climbing'].includes(det.action) || dwell >= zone.loiter_sec_night;

          let sev: Severity = 'MEDIUM';
          let ruleId = 'R-SEC-AFTERHOURS-PERSON';
          let title = 'Unauthorized After-Hours Person';
          let msg = `${det.label} ${det.action} at ${zone.label}, ${hhmm}.`;
          let rec = 'Monitor entity track; escalate if person lingers past policy threshold or enters restricted zone.';
          let tier: 'reflex' | 'contextual' = 'reflex';

          if (useContext && recentZones.length >= 3) {
            sev = 'CRITICAL';
            ruleId = 'R-CTX-PROGRESSION';
            title = 'Multi-Zone Intrusion Escalation';
            msg = `${det.label} progressed across ${recentZones.length} zones (${recentZones.join(' → ')}) reaching ${zone.label}, ${hhmm}.`;
            rec = 'Immediate security dispatch & lock down perimeter; keep drone on active follow.';
            tier = 'contextual';
            if (track) track.threat_score = Math.min(100, 88 + recentZones.length * 3);
          } else if (isProg) {
            sev = 'HIGH';
            ruleId = 'R-CTX-PROGRESSION';
            title = 'Cross-Zone After-Hours Intrusion';
            msg = `${det.label} moved from ${recentZones[recentZones.length - 2]} to ${zone.label}, ${hhmm}.`;
            rec = 'Alert on-call guard, activate deterrent strobe, and track trajectory toward buildings.';
            tier = 'contextual';
            if (track) track.threat_score = Math.min(100, Math.max(track.threat_score, 78));
          } else if (isLoiter) {
            sev = 'HIGH';
            ruleId = 'R-SEC-LOITER-NIGHT';
            title = 'After-Hours Loitering Detected';
            msg = `${det.label} ${det.action === 'crouching' ? 'crouching' : 'loitering'} at ${zone.label}, ${hhmm}.`;
            rec = 'Trigger spotlight/audio deterrence warning and notify property security.';
            tier = useContext && dwell > 0 ? 'contextual' : 'reflex';
            if (track) track.threat_score = Math.min(100, Math.max(track.threat_score, 72));
          } else if (track) {
            track.threat_score = Math.min(100, Math.max(track.threat_score, 48));
          }

          this.emitOrSuppress(
            frame,
            {
              alert_id: 'PENDING',
              tier,
              severity: sev,
              rule_id: ruleId,
              title,
              message: msg,
              zone_id: zone.zone_id,
              zone_label: zone.label,
              timestamp: frame.timestamp,
              frame_id: frame.frame_id,
              evidence_frame_ids: useContext && track ? track.frame_ids.slice(-5) : [frame.frame_id],
              entity_id: det.entity_id,
              confidence: det.fused_conf,
              rationale: `After-hours policy prohibits personnel in ${zone.label}; dwell=${dwell}s, zones_visited=${recentZones.length}, fused_conf=${det.fused_conf.toFixed(2)}.`,
              recommended_action: rec,
              escalated_from: null,
              dedup_key: useContext ? `R-SEC-INTRUSION|${det.entity_id ?? zone.zone_id}` : `${ruleId}|${zone.zone_id}|${frame.frame_id}`,
              suppressed_duplicates: 0,
            },
            suppressed,
            triggered
          );
        } else if (!zone.day_allow_people) {
          this.emitOrSuppress(
            frame,
            {
              alert_id: 'PENDING',
              tier: 'reflex',
              severity: 'MEDIUM',
              rule_id: 'R-SEC-RESTRICTED-ZONE',
              title: 'Person in Restricted Perimeter Zone',
              message: `${det.label} at ${zone.label}, ${hhmm}.`,
              zone_id: zone.zone_id,
              zone_label: zone.label,
              timestamp: frame.timestamp,
              frame_id: frame.frame_id,
              evidence_frame_ids: [frame.frame_id],
              entity_id: det.entity_id,
              confidence: det.fused_conf,
              rationale: `Zone ${zone.label} disallows pedestrian entry even during daytime.`,
              recommended_action: 'Confirm maintenance authorization with site manager.',
              escalated_from: null,
              dedup_key: `R-SEC-RESTRICTED|${det.entity_id ?? zone.zone_id}`,
              suppressed_duplicates: 0,
            },
            suppressed,
            triggered
          );
        }
        continue;
      }

      if (det.category === 'vehicle') {
        if (!useGating) {
          this.emitOrSuppress(
            frame,
            {
              alert_id: 'PENDING',
              tier: 'reflex',
              severity: 'MEDIUM',
              rule_id: 'R-NAIVE-VEHICLE',
              title: 'Vehicle Sighted',
              message: `${det.label} spotted at ${zone.label}, ${hhmm}.`,
              zone_id: zone.zone_id,
              zone_label: zone.label,
              timestamp: frame.timestamp,
              frame_id: frame.frame_id,
              evidence_frame_ids: [frame.frame_id],
              entity_id: det.entity_id,
              confidence: det.raw_conf,
              rationale: 'Naive baseline fires an alert on every vehicle sighting.',
              recommended_action: 'Review vehicle entry.',
              escalated_from: null,
              dedup_key: `R-NAIVE-VEHICLE|${zone.zone_id}|${frame.frame_id}`,
              suppressed_duplicates: 0,
            },
            suppressed,
            triggered
          );
          continue;
        }

        if (timePolicy === 'after_hours' && !zone.night_allow_vehicles) {
          const lights = det.distinguisher === 'lights off' || det.distinguisher === 'headlights off';
          const sev: Severity = lights || ['waiting', 'idling'].includes(det.action) ? 'HIGH' : 'MEDIUM';
          if (track) track.threat_score = Math.min(100, Math.max(track.threat_score, sev === 'HIGH' ? 74 : 52));
          this.emitOrSuppress(
            frame,
            {
              alert_id: 'PENDING',
              tier: 'reflex',
              severity: sev,
              rule_id: 'R-SEC-AFTERHOURS-VEHICLE',
              title: 'After-Hours Vehicle Presence',
              message: `${det.label} ${det.action} at ${zone.label}, ${hhmm}.`,
              zone_id: zone.zone_id,
              zone_label: zone.label,
              timestamp: frame.timestamp,
              frame_id: frame.frame_id,
              evidence_frame_ids: useContext && track ? track.frame_ids.slice(-4) : [frame.frame_id],
              entity_id: det.entity_id,
              confidence: det.fused_conf,
              rationale: `Vehicles are disallowed in ${zone.label} after hours${lights ? `; suspicious cue: ${det.distinguisher}.` : '.'}`,
              recommended_action: 'Verify vehicle authorization, log entry trajectory, and keep gate camera recording.',
              escalated_from: null,
              dedup_key: `R-SEC-VEHICLE-NIGHT|${det.entity_id ?? zone.zone_id}`,
              suppressed_duplicates: 0,
            },
            suppressed,
            triggered
          );
        } else if (useContext && track && track.visit_count >= 2 && ['entering', 'parked', 'spotted'].includes(det.action) && !det.is_authorized) {
          this.emitOrSuppress(
            frame,
            {
              alert_id: 'PENDING',
              tier: 'contextual',
              severity: 'LOW',
              rule_id: 'R-CTX-REPEAT-VEHICLE',
              title: `Repeat Vehicle Visit (#${track.visit_count})`,
              message: `${det.label} returned to ${zone.label}, ${hhmm} (visit #${track.visit_count} today).`,
              zone_id: zone.zone_id,
              zone_label: zone.label,
              timestamp: frame.timestamp,
              frame_id: frame.frame_id,
              evidence_frame_ids: track.frame_ids.slice(-4),
              entity_id: det.entity_id,
              confidence: det.fused_conf,
              rationale: `Entity tracker matched ${track.canonical_name} across ${track.visits.length} distinct visit episodes (first seen ${track.first_seen_ts.slice(0, 5)}).`,
              recommended_action: 'Log repeat visit for owner review; no urgent dispatch required during daytime.',
              escalated_from: null,
              dedup_key: `R-CTX-REPEAT|${track.entity_id}|v${track.visit_count}`,
              suppressed_duplicates: 0,
            },
            suppressed,
            triggered
          );
        } else {
          suppressed.push(`Policy allow: daytime vehicle '${det.label}' logged at ${zone.label}`);
        }
      }
    }

    return { triggered, suppressed };
  }
}
