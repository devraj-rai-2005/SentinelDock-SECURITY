"""Stateful cross-frame entity tracker and episodic visit memory.

Solves two core docked-drone failures:
1. Prevents parked or orbited vehicles from being double-counted as new arrivals.
2. Accurately counts distinct entry/re-entry episodes (e.g. "blue Ford F150 entered twice")
   and tracks multi-zone progression (e.g. north_fence -> main_gate -> garage).
"""

from __future__ import annotations

from .models import Detection, EntityTrack, FrameInput, VisitEpisode

# Unseen duration after which a returning vehicle/person counts as a new Visit Episode
DEFAULT_VISIT_GAP_SEC = 1800  # 30 minutes


def _build_fingerprint(det: Detection) -> str:
    """Create canonical identity key incorporating distinguishers to avoid merging twin vehicles."""
    parts = [det.category]
    if det.make_model:
        parts.append(det.make_model.lower().strip())
    if det.color:
        parts.append(det.color.lower().strip())
    if det.distinguisher and det.category != "hazard":
        # Keep physical identifiers; exclude transient hazard intensity ("faint"/"dense")
        parts.append(det.distinguisher.lower().strip())
    return "|".join(parts)


def _canonical_name(det: Detection) -> str:
    if det.category == "vehicle" and det.distinguisher:
        return f"{det.label} [{det.distinguisher}]"
    return det.label


class EntityTracker:
    """Tracks persistent entities across an entire patrol timeline."""

    def __init__(self, visit_gap_sec: int = DEFAULT_VISIT_GAP_SEC, enabled: bool = True) -> None:
        self.visit_gap_sec = visit_gap_sec
        self.enabled = enabled
        self._tracks_by_fp: dict[str, EntityTrack] = {}
        self._tracks_by_id: dict[str, EntityTrack] = {}
        self._seq = 0

    def reset(self) -> None:
        self._tracks_by_fp.clear()
        self._tracks_by_id.clear()
        self._seq = 0

    def all_tracks(self) -> list[EntityTrack]:
        return list(self._tracks_by_id.values())

    def get(self, entity_id: str | None) -> EntityTrack | None:
        if not entity_id:
            return None
        return self._tracks_by_id.get(entity_id)

    def _find_matching_track(self, det: Detection, fp: str) -> EntityTrack | None:
        if fp in self._tracks_by_fp:
            return self._tracks_by_fp[fp]
        # Soft match: if same category + make_model + color, and one lacks distinguisher
        # while the other has a non-conflicting clothing/feature (do NOT merge two distinct vehicles
        # that both carry DIFFERENT distinguishers like "ladder rack" vs "tarp"!).
        if det.category == "vehicle":
            for track in self._tracks_by_id.values():
                if (
                    track.category == "vehicle"
                    and track.make_model
                    and det.make_model
                    and track.make_model.lower() == det.make_model.lower()
                    and track.color == det.color
                ):
                    if track.distinguisher and det.distinguisher and track.distinguisher != det.distinguisher:
                        continue  # Twin vehicle disambiguation! Keep separate tracks.
                    # Only soft-merge if neither introduces a conflicting structural add-on
                    if not track.distinguisher and det.distinguisher in ("ladder rack", "tarp", "commercial logo"):
                        continue
                    if track.distinguisher in ("ladder rack", "tarp", "commercial logo") and not det.distinguisher:
                        continue
                    return track
        return None

    def update(self, frame: FrameInput, det: Detection, zone_id: str) -> EntityTrack | None:
        """Link a detection to an existing track or spawn a new track/visit episode."""
        if det.category in ("drone_health", "artifact"):
            return None
        if zone_id == "outside_perimeter" and self.enabled:
            return None

        fp = _build_fingerprint(det)
        elapsed = frame.telemetry.elapsed_sec if frame.telemetry is not None else frame.frame_id * 60

        # In naive disabled mode, every detection becomes a brand-new standalone sighting
        if not self.enabled:
            self._seq += 1
            eid = f"SIGHT-{self._seq:03d}"
            track = EntityTrack(
                entity_id=eid,
                canonical_name=_canonical_name(det),
                category=det.category,
                fingerprint=fp,
                color=det.color,
                make_model=det.make_model,
                distinguisher=det.distinguisher,
                first_seen_frame=frame.frame_id,
                last_seen_frame=frame.frame_id,
                first_seen_ts=frame.timestamp,
                last_seen_ts=frame.timestamp,
                last_elapsed_sec=elapsed,
                sightings_count=1,
                visit_count=1,
                zone_history=[zone_id],
                frame_ids=[frame.frame_id],
                visits=[
                    VisitEpisode(
                        visit_number=1,
                        entry_frame_id=frame.frame_id,
                        exit_frame_id=frame.frame_id,
                        entry_ts=frame.timestamp,
                        exit_ts=frame.timestamp,
                        entry_elapsed_sec=elapsed,
                        exit_elapsed_sec=elapsed,
                        zones=[zone_id],
                        dwell_sec=0,
                    )
                ],
                threat_score=0,
                last_zone_id=zone_id,
            )
            self._tracks_by_id[eid] = track
            det.entity_id = eid
            return track

        existing = self._find_matching_track(det, fp)
        if existing is None:
            self._seq += 1
            eid = f"ENT-{self._seq:03d}"
            track = EntityTrack(
                entity_id=eid,
                canonical_name=_canonical_name(det),
                category=det.category,
                fingerprint=fp,
                color=det.color,
                make_model=det.make_model,
                distinguisher=det.distinguisher,
                first_seen_frame=frame.frame_id,
                last_seen_frame=frame.frame_id,
                first_seen_ts=frame.timestamp,
                last_seen_ts=frame.timestamp,
                last_elapsed_sec=elapsed,
                sightings_count=1,
                visit_count=1,
                zone_history=[zone_id],
                frame_ids=[frame.frame_id],
                visits=[
                    VisitEpisode(
                        visit_number=1,
                        entry_frame_id=frame.frame_id,
                        exit_frame_id=frame.frame_id,
                        entry_ts=frame.timestamp,
                        exit_ts=frame.timestamp,
                        entry_elapsed_sec=elapsed,
                        exit_elapsed_sec=elapsed,
                        zones=[zone_id],
                        dwell_sec=0,
                    )
                ],
                threat_score=0,
                last_zone_id=zone_id,
            )
            self._tracks_by_fp[fp] = track
            self._tracks_by_id[eid] = track
            det.entity_id = eid
            return track

        gap = elapsed - existing.last_elapsed_sec
        existing.last_seen_frame = frame.frame_id
        existing.last_seen_ts = frame.timestamp
        existing.last_elapsed_sec = elapsed
        existing.sightings_count += 1
        existing.frame_ids.append(frame.frame_id)
        if not existing.zone_history or existing.zone_history[-1] != zone_id:
            existing.zone_history.append(zone_id)
        existing.last_zone_id = zone_id

        # Decide whether this is a continuation of the current visit or a new re-entry episode
        new_visit = gap >= self.visit_gap_sec
        if new_visit:
            existing.visit_count += 1
            existing.visits.append(
                VisitEpisode(
                    visit_number=existing.visit_count,
                    entry_frame_id=frame.frame_id,
                    exit_frame_id=frame.frame_id,
                    entry_ts=frame.timestamp,
                    exit_ts=frame.timestamp,
                    entry_elapsed_sec=elapsed,
                    exit_elapsed_sec=elapsed,
                    zones=[zone_id],
                    dwell_sec=0,
                )
            )
        else:
            current = existing.visits[-1]
            current.exit_frame_id = frame.frame_id
            current.exit_ts = frame.timestamp
            current.exit_elapsed_sec = elapsed
            current.dwell_sec = max(0, elapsed - current.entry_elapsed_sec)
            if zone_id not in current.zones:
                current.zones.append(zone_id)

        det.entity_id = existing.entity_id
        return existing

    def current_dwell_in_zone(self, entity_id: str | None, zone_id: str) -> int:
        """Compute approximate dwell time (sec) of entity in its latest visit."""
        track = self.get(entity_id)
        if not track or not track.visits:
            return 0
        latest = track.visits[-1]
        if zone_id in latest.zones:
            return latest.dwell_sec
        return 0

    def unique_zones_in_latest_visit(self, entity_id: str | None) -> list[str]:
        track = self.get(entity_id)
        if not track or not track.visits:
            return []
        return list(track.visits[-1].zones)
