"""Structured perception parser and telemetry quality scorer.

In production, this module wraps a Vision-Language Model (e.g., Gemini Flash Vision)
or edge detector (YOLO-World + ByteTrack) via a clean adapter interface. For the
reproducible local prototype, it parses simulated frame descriptions into strict
Detection records and fuses them with flight telemetry quality penalties.
"""

from __future__ import annotations

import re

from .models import Category, Detection, FrameInput, QualityBreakdown, TelemetryPacket

COLORS = ("blue", "red", "white", "black", "silver", "dark", "gray", "grey", "brown", "yellow", "green", "orange")

VEHICLE_MAKES: list[tuple[str, str]] = [
    ("ford f-150", "Ford F150"),
    ("ford f150", "Ford F150"),
    ("f-150", "Ford F150"),
    ("f150", "Ford F150"),
    ("chevy silverado", "Chevy Silverado"),
    ("silverado", "Chevy Silverado"),
    ("toyota tacoma", "Toyota Tacoma"),
    ("tacoma", "Toyota Tacoma"),
    ("delivery van", "Delivery Van"),
    ("cargo van", "Cargo Van"),
    ("sprinter van", "Sprinter Van"),
    ("suv", "SUV"),
    ("pickup truck", "Pickup Truck"),
    ("pickup", "Pickup"),
    ("sedan", "Sedan"),
    ("truck", "Truck"),
    ("van", "Van"),
    ("car", "Car"),
]

DISTINGUISHERS = (
    "ladder rack",
    "tarp",
    "roof rack",
    "commercial logo",
    "parcel logo",
    "high-vis vest",
    "dark hoodie",
    "black jacket",
    "backpack",
    "crowbar",
    "flashlight",
    "headlights off",
    "hazard lights",
    "lights off",
)

ANIMAL_KEYWORDS = ("dog", "raccoon", "cat", "deer", "fox", "bird", "wildlife", "stray")
HAZARD_KEYWORDS = ("smoke", "plume", "fire", "flame", "sparks", "spill", "leak")
ARTIFACT_KEYWORDS = ("shadow", "tarp flapping", "waving tarp", "reflection", "glare", "ambiguous", "blurry silhouette", "motion artifact", "ghost")
CLEAR_KEYWORDS = ("all clear", "no activity", "empty", "quiet", "unoccupied", "nothing unusual", "routine sweep clear", "normal dock status")

PERSON_KEYWORDS = ("person", "individual", "suspect", "intruder", "worker", "courier", "driver", "guard", "man", "woman", "figure", "accomplice")

ACTIONS: list[tuple[str, str]] = [
    ("climbing", "climbing"),
    ("climb", "climbing"),
    ("forcing", "forced_entry"),
    ("prying", "forced_entry"),
    ("crowbar", "forced_entry"),
    ("tampering", "tampering"),
    ("testing latch", "tampering"),
    ("testing door", "tampering"),
    ("crouching", "crouching"),
    ("loitering", "loitering"),
    ("lingering", "loitering"),
    ("pacing", "loitering"),
    ("standing", "lingering"),
    ("waiting", "waiting"),
    ("fleeing", "fleeing"),
    ("running", "fleeing"),
    ("probing", "probing"),
    ("unloading", "delivering"),
    ("delivering", "delivering"),
    ("dropping parcel", "delivering"),
    ("entering", "entering"),
    ("entered", "entering"),
    ("arriving", "entering"),
    ("exiting", "exiting"),
    ("leaving", "exiting"),
    ("departing", "exiting"),
    ("passing", "passing"),
    ("parked", "parked"),
    ("stationary", "parked"),
    ("idling", "idling"),
    ("trotting", "moving"),
    ("walking", "moving"),
    ("approaching", "approaching"),
    ("moving", "moving"),
    ("spotted", "spotted"),
    ("rising", "rising"),
    ("smoldering", "smoldering"),
]


def compute_quality_breakdown(telemetry: TelemetryPacket | None, base_conf: float | None = None) -> QualityBreakdown:
    """Compute observation confidence multiplier from flight telemetry.

    Models physical failure modes encountered on real docked drones:
    - Missing telemetry lowers confidence conservatively without suppressing critical hazards.
    - High groundspeed causes motion blur and rolling-shutter distortion.
    - Excessive altitude shrinks pixel footprints (fewer px/meter).
    - High wind causes gimbal vibration and micro-jitter.
    - Night IR / dusk increases sensor noise and reduces color reliability.
    - Steep grazing gimbal pitch degrades bounding-box geometry.
    """
    base = base_conf if base_conf is not None else 0.96
    if telemetry is None:
        return QualityBreakdown(
            base_score=round(base, 3),
            motion_blur_factor=0.75,
            altitude_factor=0.75,
            wind_factor=0.85,
            lighting_factor=0.85,
            gimbal_factor=0.85,
            combined_quality=round(max(0.15, min(1.0, base * 0.55)), 3),
            flags=["missing_telemetry"],
        )
    flags: list[str] = []

    # Motion blur factor
    if telemetry.groundspeed_mps <= 4.0:
        motion = 1.0
    elif telemetry.groundspeed_mps <= 8.0:
        motion = 0.92
    elif telemetry.groundspeed_mps <= 11.0:
        motion = 0.78
        flags.append("moderate_motion_blur")
    else:
        motion = 0.56
        flags.append("high_motion_blur")

    # Altitude factor
    if telemetry.altitude_m <= 30.0:
        alt = 1.0
    elif telemetry.altitude_m <= 50.0:
        alt = 0.90
    elif telemetry.altitude_m <= 75.0:
        alt = 0.76
        flags.append("high_altitude_small_target")
    else:
        alt = 0.62
        flags.append("excessive_altitude")

    # Wind jitter factor
    if telemetry.wind_mps <= 8.0:
        wind = 1.0
    elif telemetry.wind_mps <= 12.0:
        wind = 0.93
    elif telemetry.wind_mps <= 14.0:
        wind = 0.84
        flags.append("elevated_wind_jitter")
    else:
        wind = 0.72
        flags.append("severe_wind_gust")

    # Lighting / IR factor
    if telemetry.lighting_mode == "day":
        light = 1.0
    elif telemetry.lighting_mode == "dusk":
        light = 0.90
        flags.append("dusk_low_contrast")
    else:
        light = 0.86
        flags.append("night_ir_mode")

    # Gimbal angle factor (-90 is nadir, -45 ideal oblique, near 0 or > -12 is horizon grazing)
    if -85.0 <= telemetry.gimbal_pitch_deg <= -20.0:
        gimbal = 1.0
    elif -90.0 <= telemetry.gimbal_pitch_deg < -85.0:
        gimbal = 0.95
    else:
        gimbal = 0.80
        flags.append("oblique_horizon_angle")

    combined = max(0.15, min(1.0, base * motion * alt * wind * light * gimbal))
    return QualityBreakdown(
        base_score=round(base, 3),
        motion_blur_factor=round(motion, 3),
        altitude_factor=round(alt, 3),
        wind_factor=round(wind, 3),
        lighting_factor=round(light, 3),
        gimbal_factor=round(gimbal, 3),
        combined_quality=round(combined, 3),
        flags=flags,
    )


def _find_action(lower: str) -> str:
    for kw, normalized in ACTIONS:
        if re.search(rf"\b{re.escape(kw)}\b", lower):
            return normalized
    return "observed"


def _find_color_near(lower: str, target_terms: tuple[str, ...]) -> str | None:
    for term in target_terms:
        idx = lower.find(term)
        if idx == -1:
            continue
        window = lower[max(0, idx - 26) : idx + len(term) + 20]
        for color in COLORS:
            if re.search(rf"\b{re.escape(color)}\b", window):
                return "gray" if color == "grey" else color
    return None


def _find_distinguisher(lower: str) -> str | None:
    for phrase in DISTINGUISHERS:
        if phrase in lower:
            return phrase
    return None


def _parse_confidence_hint(lower: str, default_conf: float) -> float:
    m = re.search(r"conf(?:idence)?[:=\s]+(0?\.\d+|1\.0)", lower)
    if m:
        try:
            return max(0.1, min(1.0, float(m.group(1))))
        except ValueError:
            pass
    if any(k in lower for k in ("ambiguous", "blurry", "faint shadow", "ghost", "unconfirmed", "possibly")):
        return 0.48
    if "faint" in lower:
        return 0.62
    return default_conf


def tokenize_text(text: str) -> list[str]:
    """Lowercase alphanumeric tokenizer preserving useful drone/security terms."""
    cleaned = text.lower().replace("f-150", "f150")
    tokens = re.findall(r"[a-z0-9]+", cleaned)
    stop = {"the", "a", "an", "at", "in", "on", "of", "to", "for", "with", "and", "is", "are", "was", "from", "by", "as", "it"}
    return [t for t in tokens if t not in stop and len(t) > 1]


def parse_frame_detections(
    frame: FrameInput,
    zone_id: str,
    quality: QualityBreakdown,
    use_telemetry_gating: bool,
) -> list[Detection]:
    """Extract structured Detection objects from frame text + telemetry."""
    lower = frame.raw_description.lower()
    detections: list[Detection] = []
    det_idx = 0

    def next_id() -> str:
        nonlocal det_idx
        det_idx += 1
        return f"F{frame.frame_id}-D{det_idx}"

    def make_conf(raw: float, is_artifact: bool = False) -> float:
        if not use_telemetry_gating:
            return round(raw, 3)
        mult = quality.combined_quality
        if is_artifact:
            mult *= 0.85
        return round(max(0.05, min(0.99, raw * mult)), 3)

    is_clear = any(k in lower for k in CLEAR_KEYWORDS)
    has_hazard = any(re.search(rf"\b{re.escape(k)}\b", lower) for k in HAZARD_KEYWORDS)
    has_animal = any(re.search(rf"\b{re.escape(k)}\b", lower) for k in ANIMAL_KEYWORDS)
    is_artifact_phrase = any(k in lower for k in ARTIFACT_KEYWORDS)
    action = _find_action(lower)
    distinguisher = _find_distinguisher(lower)
    base_raw_conf = frame.vlm_confidence if frame.vlm_confidence is not None else _parse_confidence_hint(lower, 0.92)

    # 1. Hazards (fire / smoke / chemical spill)
    if has_hazard:
        hazard_label = "Smoke Plume" if ("smoke" in lower or "plume" in lower) else "Fire Hazard"
        if "spill" in lower or "leak" in lower:
            hazard_label = "Chemical / Fuel Spill"
        raw = max(0.76, base_raw_conf) if "confirmed" in lower or "thick" in lower or "bright" in lower else max(0.68, base_raw_conf)
        fused = make_conf(raw)
        detections.append(
            Detection(
                detection_id=next_id(),
                frame_id=frame.frame_id,
                category="hazard",
                label=hazard_label,
                color=None,
                make_model=hazard_label,
                distinguisher="dense" if "thick" in lower or "dense" in lower else ("faint" if "faint" in lower else None),
                action="rising" if "smoke" in lower or "plume" in lower else "active",
                attributes=tokenize_text(hazard_label + " " + action),
                raw_conf=round(raw, 3),
                fused_conf=fused,
                zone_id=zone_id,
            )
        )

    # 2. Ambiguous / artifact detections (shadows, waving tarps, motion blur silhouettes)
    if is_artifact_phrase:
        raw = min(base_raw_conf, 0.56)
        fused = make_conf(raw, is_artifact=True)
        label = "Ambiguous Silhouette"
        if "shadow" in lower:
            label = "Moving Shadow"
        elif "tarp" in lower:
            label = "Waving Tarp"
        elif "reflection" in lower or "glare" in lower:
            label = "Glare / Reflection"
        detections.append(
            Detection(
                detection_id=next_id(),
                frame_id=frame.frame_id,
                category="artifact",
                label=label,
                color=_find_color_near(lower, ("shadow", "silhouette", "figure", "tarp")),
                make_model=label,
                distinguisher=None,
                action="artifact_motion",
                attributes=tokenize_text(label + " " + frame.raw_description),
                raw_conf=round(raw, 3),
                fused_conf=fused,
                zone_id=zone_id,
                is_uncertain_artifact=True,
                suppressed_reason=(
                    f"Low fused confidence ({fused:.2f}) / visual artifact cue"
                    if use_telemetry_gating and fused < 0.52
                    else None
                ),
            )
        )

    # 3. Vehicles (check specific make/model first)
    vehicle_found: tuple[str, str] | None = None
    for kw, canonical in VEHICLE_MAKES:
        if re.search(rf"\b{re.escape(kw)}\b", lower):
            vehicle_found = (kw, canonical)
            break
    if vehicle_found:
        kw, canonical = vehicle_found
        # Avoid matching "pickup" separately if we already caught a specific truck
        v_color = _find_color_near(lower, (kw, "truck", "van", "suv", "pickup", "sedan", "car"))
        # Filter accidental "dark" if it belongs to "dark hoodie"
        if v_color == "dark" and "dark hoodie" in lower:
            v_color = None
        is_authorized = (
            "authorized" in lower
            or "company fleet" in lower
            or "scheduled delivery" in lower
            or ("delivery van" in lower and "parcel" in lower)
        )
        v_dist = distinguisher if distinguisher in ("ladder rack", "tarp", "roof rack", "commercial logo", "parcel logo", "headlights off", "hazard lights", "lights off") else None
        raw = base_raw_conf if not is_artifact_phrase else min(base_raw_conf, 0.72)
        fused = make_conf(raw)
        label_parts = [p for p in [v_color.title() if v_color else None, canonical] if p]
        label = " ".join(label_parts)
        attrs = tokenize_text(f"{label} {v_dist or ''} {action} vehicle")
        detections.append(
            Detection(
                detection_id=next_id(),
                frame_id=frame.frame_id,
                category="vehicle",
                label=label,
                color=v_color,
                make_model=canonical,
                distinguisher=v_dist,
                action=action,
                attributes=list(dict.fromkeys(attrs)),
                raw_conf=round(raw, 3),
                fused_conf=fused,
                zone_id=zone_id,
                is_authorized=is_authorized,
            )
        )

    # 4. People (skip if purely an ambiguous artifact phrase like "ambiguous dark figure")
    person_match = None
    if not is_artifact_phrase:
        for pk in PERSON_KEYWORDS:
            if re.search(rf"\b{re.escape(pk)}\b", lower):
                person_match = pk
                break
    if person_match:
        p_role = "Person"
        if person_match in ("worker", "maintenance worker"):
            p_role = "Maintenance Worker"
        elif person_match == "courier":
            p_role = "Delivery Courier"
        elif person_match == "guard":
            p_role = "Security Guard"
        elif person_match == "accomplice":
            p_role = "Accomplice"
        p_dist = distinguisher if distinguisher in ("high-vis vest", "dark hoodie", "black jacket", "backpack", "crowbar", "flashlight") else None
        p_color = _find_color_near(lower, (person_match, "hoodie", "jacket", "vest"))
        is_authorized = (
            "authorized" in lower
            or "high-vis vest" in lower
            or "maintenance worker" in lower
            or "delivery courier" in lower
            or "security guard" in lower
        )
        raw = base_raw_conf
        fused = make_conf(raw)
        label = p_role
        if p_dist and p_dist not in ("crowbar", "flashlight"):
            label = f"{p_role} ({p_dist})"
        elif p_color and p_role == "Person":
            label = f"Person ({p_color})"
        # Check for forced entry / tool cues
        p_action = action
        if "crowbar" in lower:
            p_action = "forced_entry"
        attrs = tokenize_text(f"{label} {p_dist or ''} {p_action} person")
        detections.append(
            Detection(
                detection_id=next_id(),
                frame_id=frame.frame_id,
                category="person",
                label=label,
                color=p_color,
                make_model=p_role,
                distinguisher=p_dist,
                action=p_action,
                attributes=list(dict.fromkeys(attrs)),
                raw_conf=round(raw, 3),
                fused_conf=fused,
                zone_id=zone_id,
                is_authorized=is_authorized,
            )
        )

    # 5. Animals / Wildlife
    if has_animal:
        a_name = next((a for a in ANIMAL_KEYWORDS if re.search(rf"\b{re.escape(a)}\b", lower)), "animal")
        a_color = _find_color_near(lower, (a_name,))
        label = f"{a_color.title() + ' ' if a_color else ''}{a_name.title()}"
        fused = make_conf(min(0.92, base_raw_conf))
        detections.append(
            Detection(
                detection_id=next_id(),
                frame_id=frame.frame_id,
                category="animal",
                label=label,
                color=a_color,
                make_model=a_name.title(),
                distinguisher="wildlife",
                action=action,
                attributes=tokenize_text(f"{label} animal wildlife {action}"),
                raw_conf=round(min(0.92, base_raw_conf), 3),
                fused_conf=fused,
                zone_id=zone_id,
                is_authorized=True,
            )
        )

    # 6. Drone health / telemetry observations (only when telemetry packet is present)
    t = frame.telemetry
    if t is not None and t.battery_pct <= 20.0 and t.dock_state != "docked":
        detections.append(
            Detection(
                detection_id=next_id(),
                frame_id=frame.frame_id,
                category="drone_health",
                label=f"Low Battery ({t.battery_pct:.0f}%)",
                color=None,
                make_model="Battery Telemetry",
                distinguisher="critical" if t.battery_pct <= 18.0 else "warning",
                action="rth_recommended",
                attributes=["drone", "battery", "low", "telemetry", "rth", "safety"],
                raw_conf=1.0,
                fused_conf=1.0,
                zone_id=zone_id,
            )
        )
    if t is not None and t.wind_mps >= 14.0 and t.dock_state != "docked":
        detections.append(
            Detection(
                detection_id=next_id(),
                frame_id=frame.frame_id,
                category="drone_health",
                label=f"High Wind Gust ({t.wind_mps:.1f} m/s)",
                color=None,
                make_model="Wind Telemetry",
                distinguisher="gust",
                action="stability_warning",
                attributes=["drone", "wind", "gust", "telemetry", "safety", "stability"],
                raw_conf=1.0,
                fused_conf=1.0,
                zone_id=zone_id,
            )
        )

    if is_clear and not detections:
        return []

    return detections
