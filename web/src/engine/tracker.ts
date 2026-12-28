import type { Detection, EntityTrack, FrameInput } from './types';

export const DEFAULT_VISIT_GAP_SEC = 1800;

function fingerprint(det: Detection): string {
  const parts: string[] = [det.category];
  if (det.make_model) parts.push(det.make_model.toLowerCase().trim());
  if (det.color) parts.push(det.color.toLowerCase().trim());
  if (det.distinguisher && det.category !== 'hazard') parts.push(det.distinguisher.toLowerCase().trim());
  return parts.join('|');
}

function canonicalName(det: Detection): string {
  return det.category === 'vehicle' && det.distinguisher ? `${det.label} [${det.distinguisher}]` : det.label;
}

export class EntityTracker {
  private tracksByFp = new Map<string, EntityTrack>();
  private tracksById = new Map<string, EntityTrack>();
  private seq = 0;

  constructor(private visitGapSec = DEFAULT_VISIT_GAP_SEC, private enabled = true) {}

  reset(): void {
    this.tracksByFp.clear();
    this.tracksById.clear();
    this.seq = 0;
  }

  allTracks(): EntityTrack[] {
    return Array.from(this.tracksById.values());
  }

  get(entityId: string | null): EntityTrack | undefined {
    return entityId ? this.tracksById.get(entityId) : undefined;
  }

  private findMatch(det: Detection, fp: string): EntityTrack | undefined {
    const exact = this.tracksByFp.get(fp);
    if (exact) return exact;
    if (det.category === 'vehicle') {
      const struct = new Set(['ladder rack', 'tarp', 'commercial logo']);
      for (const track of this.tracksById.values()) {
        if (
          track.category === 'vehicle' &&
          track.make_model?.toLowerCase() === det.make_model?.toLowerCase() &&
          track.color === det.color
        ) {
          if (track.distinguisher && det.distinguisher && track.distinguisher !== det.distinguisher) continue;
          if (!track.distinguisher && det.distinguisher && struct.has(det.distinguisher)) continue;
          if (track.distinguisher && struct.has(track.distinguisher) && !det.distinguisher) continue;
          return track;
        }
      }
    }
    return undefined;
  }

  update(frame: FrameInput, det: Detection, zoneId: string): EntityTrack | null {
    if (det.category === 'drone_health' || det.category === 'artifact') return null;
    if (zoneId === 'outside_perimeter' && this.enabled) return null;

    const fp = fingerprint(det);
    const elapsed = frame.telemetry ? frame.telemetry.elapsed_sec : frame.frame_id * 60;

    const spawn = (prefix: string): EntityTrack => {
      const eid = `${prefix}-${String(++this.seq).padStart(3, '0')}`;
      const track: EntityTrack = {
        entity_id: eid,
        canonical_name: canonicalName(det),
        category: det.category,
        fingerprint: fp,
        color: det.color,
        make_model: det.make_model,
        distinguisher: det.distinguisher,
        first_seen_frame: frame.frame_id,
        last_seen_frame: frame.frame_id,
        first_seen_ts: frame.timestamp,
        last_seen_ts: frame.timestamp,
        last_elapsed_sec: elapsed,
        sightings_count: 1,
        visit_count: 1,
        zone_history: [zoneId],
        frame_ids: [frame.frame_id],
        visits: [
          {
            visit_number: 1,
            entry_frame_id: frame.frame_id,
            exit_frame_id: frame.frame_id,
            entry_ts: frame.timestamp,
            exit_ts: frame.timestamp,
            entry_elapsed_sec: elapsed,
            exit_elapsed_sec: elapsed,
            zones: [zoneId],
            dwell_sec: 0,
          },
        ],
        threat_score: 0,
        last_zone_id: zoneId,
      };
      this.tracksById.set(eid, track);
      det.entity_id = eid;
      return track;
    };

    if (!this.enabled) return spawn('SIGHT');

    const existing = this.findMatch(det, fp);
    if (!existing) {
      const t = spawn('ENT');
      this.tracksByFp.set(fp, t);
      return t;
    }

    const gap = elapsed - existing.last_elapsed_sec;
    existing.last_seen_frame = frame.frame_id;
    existing.last_seen_ts = frame.timestamp;
    existing.last_elapsed_sec = elapsed;
    existing.sightings_count += 1;
    existing.frame_ids.push(frame.frame_id);
    if (existing.zone_history[existing.zone_history.length - 1] !== zoneId) {
      existing.zone_history.push(zoneId);
    }
    existing.last_zone_id = zoneId;

    if (gap >= this.visitGapSec) {
      existing.visit_count += 1;
      existing.visits.push({
        visit_number: existing.visit_count,
        entry_frame_id: frame.frame_id,
        exit_frame_id: frame.frame_id,
        entry_ts: frame.timestamp,
        exit_ts: frame.timestamp,
        entry_elapsed_sec: elapsed,
        exit_elapsed_sec: elapsed,
        zones: [zoneId],
        dwell_sec: 0,
      });
    } else {
      const cur = existing.visits[existing.visits.length - 1];
      cur.exit_frame_id = frame.frame_id;
      cur.exit_ts = frame.timestamp;
      cur.exit_elapsed_sec = elapsed;
      cur.dwell_sec = Math.max(0, elapsed - cur.entry_elapsed_sec);
      if (!cur.zones.includes(zoneId)) cur.zones.push(zoneId);
    }

    det.entity_id = existing.entity_id;
    return existing;
  }

  currentDwellInZone(entityId: string | null, zoneId: string): number {
    const t = this.get(entityId);
    if (!t || t.visits.length === 0) return 0;
    const latest = t.visits[t.visits.length - 1];
    return latest.zones.includes(zoneId) ? latest.dwell_sec : 0;
  }

  uniqueZonesInLatestVisit(entityId: string | null): string[] {
    const t = this.get(entityId);
    if (!t || t.visits.length === 0) return [];
    return [...t.visits[t.visits.length - 1].zones];
  }
}
