"""Geofence zones, haversine distance projection, and time-of-day policy rules."""

from __future__ import annotations

import math

from .models import TelemetryPacket, TimePolicy, ZoneDefinition

# Anchor property centered near an industrial logistics campus
PROPERTY_ORIGIN_LAT = 37.77500
PROPERTY_ORIGIN_LON = -122.41940
PROPERTY_BOUNDARY_RADIUS_M = 165.0

PROPERTY_ZONES: list[ZoneDefinition] = [
    ZoneDefinition(
        zone_id="dock_pad",
        label="Dock Pad",
        center_lat=37.77492,
        center_lon=-122.41935,
        radius_m=14.0,
        security_level="safe",
        map_x=50.0,
        map_y=52.0,
        map_r=6.0,
        day_allow_vehicles=False,
        day_allow_people=True,
        night_allow_vehicles=False,
        night_allow_people=False,
        loiter_sec_day=180,
        loiter_sec_night=45,
        description="Automated drone charging dock on central rooftop/pad.",
    ),
    ZoneDefinition(
        zone_id="main_gate",
        label="Main Gate",
        center_lat=37.77442,
        center_lon=-122.41995,
        radius_m=32.0,
        security_level="restricted",
        map_x=27.0,
        map_y=79.0,
        map_r=10.0,
        day_allow_vehicles=True,
        day_allow_people=True,
        night_allow_vehicles=False,
        night_allow_people=False,
        loiter_sec_day=180,
        loiter_sec_night=45,
        description="Primary vehicle & pedestrian entry barrier on south-west side.",
    ),
    ZoneDefinition(
        zone_id="garage",
        label="North Garage",
        center_lat=37.77550,
        center_lon=-122.41915,
        radius_m=30.0,
        security_level="restricted",
        map_x=58.0,
        map_y=28.0,
        map_r=10.5,
        day_allow_vehicles=True,
        day_allow_people=True,
        night_allow_vehicles=False,
        night_allow_people=False,
        loiter_sec_day=300,
        loiter_sec_night=40,
        description="Covered fleet & equipment garage housing high-value assets.",
    ),
    ZoneDefinition(
        zone_id="loading_bay",
        label="Loading Bay",
        center_lat=37.77478,
        center_lon=-122.41845,
        radius_m=32.0,
        security_level="monitored",
        map_x=78.0,
        map_y=62.0,
        map_r=10.5,
        day_allow_vehicles=True,
        day_allow_people=True,
        night_allow_vehicles=False,
        night_allow_people=False,
        loiter_sec_day=360,
        loiter_sec_night=60,
        description="Commercial delivery dock on east side of main warehouse.",
    ),
    ZoneDefinition(
        zone_id="north_fence",
        label="Perimeter Fence North",
        center_lat=37.77586,
        center_lon=-122.41990,
        radius_m=34.0,
        security_level="critical",
        map_x=29.0,
        map_y=18.0,
        map_r=10.0,
        day_allow_vehicles=False,
        day_allow_people=False,
        night_allow_vehicles=False,
        night_allow_people=False,
        loiter_sec_day=90,
        loiter_sec_night=30,
        description="Unmanned northern chain-link perimeter boundary.",
    ),
    ZoneDefinition(
        zone_id="fuel_storage",
        label="Fuel Storage",
        center_lat=37.77542,
        center_lon=-122.41818,
        radius_m=24.0,
        security_level="critical",
        map_x=82.0,
        map_y=32.0,
        map_r=8.5,
        day_allow_vehicles=False,
        day_allow_people=True,
        night_allow_vehicles=False,
        night_allow_people=False,
        loiter_sec_day=90,
        loiter_sec_night=25,
        description="Backup generator diesel tanks — zero ignition/smoke tolerance.",
    ),
    ZoneDefinition(
        zone_id="courtyard",
        label="Central Courtyard",
        center_lat=37.77482,
        center_lon=-122.41965,
        radius_m=42.0,
        security_level="monitored",
        map_x=43.0,
        map_y=59.0,
        map_r=14.0,
        day_allow_vehicles=True,
        day_allow_people=True,
        night_allow_vehicles=False,
        night_allow_people=False,
        loiter_sec_day=300,
        loiter_sec_night=60,
        description="Open paved yard connecting gate, bay, and garage.",
    ),
]

OUTSIDE_ZONE = ZoneDefinition(
    zone_id="outside_perimeter",
    label="Outside Perimeter",
    center_lat=37.77340,
    center_lon=-122.42120,
    radius_m=0.0,
    security_level="safe",
    map_x=10.0,
    map_y=92.0,
    map_r=0.0,
    day_allow_vehicles=True,
    day_allow_people=True,
    night_allow_vehicles=True,
    night_allow_people=True,
    loiter_sec_day=9999,
    loiter_sec_night=9999,
    description="Public road or adjacent lot outside the monitored geofence.",
)

ZONE_MAP: dict[str, ZoneDefinition] = {z.zone_id: z for z in PROPERTY_ZONES}
ZONE_MAP[OUTSIDE_ZONE.zone_id] = OUTSIDE_ZONE

# Keywords allowing text hints to agree with / disambiguate telemetry only when close
ZONE_HINT_KEYWORDS: dict[str, tuple[str, ...]] = {
    "main_gate": ("main gate", "entry gate", "front gate", "gate"),
    "garage": ("garage", "north garage", "fleet bay"),
    "loading_bay": ("loading bay", "delivery dock", "loading dock", "bay"),
    "north_fence": ("north fence", "perimeter fence", "fence line", "fence"),
    "fuel_storage": ("fuel storage", "fuel tank", "diesel tank", "generator"),
    "dock_pad": ("dock pad", "charging dock", "home pad", "helipad", "dock status"),
    "courtyard": ("courtyard", "central yard", "yard", "driveway"),
    "outside_perimeter": ("public road", "highway", "outside perimeter", "adjacent road", "outside fence"),
}


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Great-circle distance in meters between two WGS84 coordinates."""
    r = 6_371_000.0
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2.0) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2.0) ** 2
    return 2.0 * r * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))


def resolve_time_policy(timestamp: str) -> TimePolicy:
    """Determine daytime vs after-hours policy from HH:MM:SS local property clock."""
    try:
        hour = int(timestamp.split(":")[0])
    except (ValueError, IndexError):
        return "after_hours"
    # After-hours: 22:00 through 05:59
    if hour >= 22 or hour < 6:
        return "after_hours"
    return "daytime"


def extract_zone_hint(text: str) -> str | None:
    """Find explicit zone reference in frame caption text if present."""
    lower = text.lower()
    # Check outside_perimeter first so "outside fence" does not match "fence",
    # and check "courtyard" before "dock_pad" so "return-to-dock over courtyard" stays courtyard.
    for zone_id in (
        "outside_perimeter",
        "fuel_storage",
        "north_fence",
        "loading_bay",
        "main_gate",
        "garage",
        "courtyard",
        "dock_pad",
    ):
        for kw in ZONE_HINT_KEYWORDS[zone_id]:
            if kw in lower:
                return zone_id
    return None


def resolve_zone(telemetry: TelemetryPacket | None, raw_description: str = "") -> tuple[ZoneDefinition, float]:
    """Project drone telemetry GPS onto the property geofence zones.

    Returns (ZoneDefinition, distance_from_property_origin_m).
    When telemetry is missing, falls back to explicit zone text hints (or courtyard
    with 0.0m sentinel distance) so the pipeline never crashes on dropped packets.
    If the frame explicitly describes a public road / outside perimeter scene
    while the drone is viewing past the boundary, or GPS exceeds boundary radius,
    returns OUTSIDE_ZONE.
    """
    hint = extract_zone_hint(raw_description)
    if telemetry is None:
        if hint and hint in ZONE_MAP:
            return ZONE_MAP[hint], -1.0
        return ZONE_MAP["courtyard"], -1.0

    dist_origin = haversine_m(
        telemetry.lat,
        telemetry.lon,
        PROPERTY_ORIGIN_LAT,
        PROPERTY_ORIGIN_LON,
    )
    hint = extract_zone_hint(raw_description)

    if hint == "outside_perimeter":
        return OUTSIDE_ZONE, round(dist_origin, 1)

    if dist_origin > PROPERTY_BOUNDARY_RADIUS_M:
        return OUTSIDE_ZONE, round(dist_origin, 1)

    # Check specific zones in priority order (prefer smaller/critical zones over courtyard)
    priority_order = [
        "fuel_storage",
        "dock_pad",
        "north_fence",
        "main_gate",
        "garage",
        "loading_bay",
        "courtyard",
    ]
    candidates: list[tuple[float, ZoneDefinition]] = []
    for zid in priority_order:
        z = ZONE_MAP[zid]
        d = haversine_m(telemetry.lat, telemetry.lon, z.center_lat, z.center_lon)
        if d <= z.radius_m:
            candidates.append((d, z))

    if candidates:
        # If the text hint matches one of the overlapping zones, favor it for oblique view alignment
        if hint:
            for _, z in candidates:
                if z.zone_id == hint:
                    return z, round(dist_origin, 1)
        # Prefer non-courtyard specific zone if any overlaps
        specific = [(d, z) for d, z in candidates if z.zone_id != "courtyard"]
        pool = specific if specific else candidates
        pool.sort(key=lambda pair: pair[0])
        return pool[0][1], round(dist_origin, 1)

    # Drone hovering just outside a zone radius looking inside: check hint within property bounds
    if hint and hint in ZONE_MAP:
        return ZONE_MAP[hint], round(dist_origin, 1)

    # Nearest zone fallback inside property boundary
    nearest = min(
        PROPERTY_ZONES,
        key=lambda z: haversine_m(telemetry.lat, telemetry.lon, z.center_lat, z.center_lon),
    )
    return nearest, round(dist_origin, 1)


def is_zone_empty_ok(text: str) -> bool:
    """Helper used to detect clear / all-calm frames."""
    lower = text.lower()
    markers = ("all clear", "empty", "no motion", "no activity", "calm", "quiet", "unoccupied", "routine patrol clear")
    return any(m in lower for m in markers)
