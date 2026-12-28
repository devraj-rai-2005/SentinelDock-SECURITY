"""Four curated docked-drone patrol scenarios with realistic telemetry and ground-truth labels.

Designed specifically to demonstrate:
1. Standard 24h mixed patrol (including the blue Ford F150 entering twice & midnight main gate loitering).
2. Adversarial false-positive gauntlet (parked re-sighting, twin blue trucks, motion blur, wildlife, highway car).
3. Multi-zone night intrusion escalation (north_fence -> main_gate -> garage progression + forced entry).
4. Environmental & drone-health safety emergency (high wind gust + smoke plume near fuel + critical battery RTH).
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from .models import FrameInput, TelemetryPacket


@dataclass(frozen=True)
class ScenarioSpec:
    scenario_id: str
    title: str
    subtitle: str
    expected_vehicle_visits: dict[str, int]  # canonical substring -> expected distinct visits
    frames: list[FrameInput]

    def to_meta(self) -> dict[str, Any]:
        return {
            "scenario_id": self.scenario_id,
            "title": self.title,
            "subtitle": self.subtitle,
            "expected_vehicle_visits": self.expected_vehicle_visits,
            "frame_count": len(self.frames),
        }


def _tel(
    ts: str,
    elapsed: int,
    lat: float,
    lon: float,
    alt: float = 24.0,
    yaw: float = 90.0,
    pitch: float = -45.0,
    speed: float = 2.5,
    wind: float = 4.2,
    battery: float = 86.0,
    lighting: str = "day",
    dock_state: str = "patrol",
) -> TelemetryPacket:
    return TelemetryPacket(
        timestamp=ts,
        elapsed_sec=elapsed,
        lat=lat,
        lon=lon,
        altitude_m=alt,
        yaw_deg=yaw,
        gimbal_pitch_deg=pitch,
        groundspeed_mps=speed,
        wind_mps=wind,
        battery_pct=battery,
        lighting_mode=lighting,  # type: ignore[arg-type]
        dock_state=dock_state,  # type: ignore[arg-type]
    )


# Zone anchor coordinates matching zones.py
DOCK = (37.77492, -122.41935)
GATE = (37.77442, -122.41995)
GARAGE = (37.77550, -122.41915)
BAY = (37.77478, -122.41845)
FENCE = (37.77586, -122.41990)
FUEL = (37.77542, -122.41818)
YARD = (37.77482, -122.41965)
ROAD = (37.77315, -122.42160)


def build_scenarios() -> dict[str, ScenarioSpec]:
    # 1. Mixed 24h Patrol (flagship demo matching FlytBase assignment examples)
    mixed_24h = ScenarioSpec(
        scenario_id="mixed_24h",
        title="24h Mixed Property Patrol",
        subtitle="Blue Ford F150 visits twice (08:14 & 11:58/12:00), delivery van, false-positive traps, midnight gate loitering & low-battery RTH advisory.",
        expected_vehicle_visits={"Ford F150": 2, "Delivery Van": 1},
        frames=[
            FrameInput(1, "08:10:00", "Drone launch check complete; dock pad all clear.", _tel("08:10:00", 0, *DOCK, alt=8, speed=1.2, battery=98, dock_state="takeoff"), "mixed_24h", note="Routine morning launch"),
            FrameInput(2, "08:12:00", "Central courtyard unoccupied; routine sweep clear.", _tel("08:12:00", 120, *YARD, alt=26, speed=3.5, battery=95), "mixed_24h"),
            FrameInput(3, "08:14:00", "Blue Ford F150 entering at main gate.", _tel("08:14:00", 240, *GATE, alt=24, yaw=195, speed=1.8, battery=93), "mixed_24h", note="Visit #1 entry"),
            FrameInput(4, "08:15:30", "Blue Ford F150 parked at north garage.", _tel("08:15:30", 330, *GARAGE, alt=22, yaw=15, speed=1.0, battery=91), "mixed_24h", note="Same Visit #1 — must NOT double-count"),
            FrameInput(5, "08:18:00", "Blue Ford F150 exiting via main gate.", _tel("08:18:00", 480, *GATE, alt=25, yaw=200, speed=2.2, battery=89), "mixed_24h", note="Visit #1 exit"),
            FrameInput(6, "09:05:00", "Scheduled delivery van arriving at loading bay with parcel logo.", _tel("09:05:00", 3300, *BAY, alt=24, yaw=95, speed=1.5, battery=84), "mixed_24h", note="Authorized daytime delivery"),
            FrameInput(7, "09:06:30", "Delivery courier in high-vis vest unloading parcel at loading bay.", _tel("09:06:30", 3390, *BAY, alt=20, yaw=90, speed=0.8, battery=82), "mixed_24h", note="Authorized staff"),
            FrameInput(8, "09:15:00", "Stray brown dog trotting across central courtyard.", _tel("09:15:00", 3900, *YARD, alt=25, yaw=40, speed=2.8, battery=80), "mixed_24h", is_false_positive_trap=True, note="Wildlife FP trap"),
            FrameInput(9, "10:02:00", "Red pickup truck passing on public road outside perimeter.", _tel("10:02:00", 6720, *ROAD, alt=35, yaw=220, speed=4.0, battery=76), "mixed_24h", is_false_positive_trap=True, note="Outside geofence FP trap"),
            FrameInput(10, "11:58:00", "Blue Ford F150 entering at main gate again.", _tel("11:58:00", 13680, *GATE, alt=23, yaw=190, speed=2.0, battery=72), "mixed_24h", expected_incident_group="repeat_f150", expected_severity="LOW", note="Visit #2 entry (>30 min gap)"),
            FrameInput(11, "12:00:00", "Blue Ford F150 spotted at garage.", _tel("12:00:00", 13800, *GARAGE, alt=21, yaw=12, speed=0.9, battery=70), "mixed_24h", expected_incident_group="repeat_f150", expected_severity="LOW", note="Exact assignment example log"),
            FrameInput(12, "12:04:00", "Central courtyard calm; north garage bay doors closed.", _tel("12:04:00", 14040, *YARD, alt=28, yaw=30, speed=3.2, battery=68), "mixed_24h"),
            FrameInput(13, "16:12:00", "Ambiguous blurry silhouette near north fence during rapid pan.", _tel("16:12:00", 28920, *FENCE, alt=52, yaw=350, pitch=-16, speed=13.5, wind=10.5, battery=56, lighting="dusk"), "mixed_24h", is_false_positive_trap=True, note="Motion-blur + high-altitude + oblique FP trap"),
            FrameInput(14, "16:15:00", "Perimeter fence north all clear after stabilization.", _tel("16:15:00", 29100, *FENCE, alt=25, yaw=0, speed=2.0, battery=54, lighting="dusk"), "mixed_24h"),
            FrameInput(15, "23:59:00", "Night IR patrol launched; dock pad and courtyard empty.", _tel("23:59:00", 56940, *YARD, alt=26, yaw=180, speed=2.4, battery=42, lighting="night_ir"), "mixed_24h", note="After-hours policy active"),
            FrameInput(16, "00:01:00", "Person in dark hoodie loitering at main gate.", _tel("00:01:00", 57060, *GATE, alt=22, yaw=200, speed=1.2, battery=38, lighting="night_ir"), "mixed_24h", expected_incident_group="midnight_gate_loiter", expected_severity="HIGH", note="Exact assignment alert example"),
            FrameInput(17, "00:02:00", "Person in dark hoodie still lingering at main gate keypad.", _tel("00:02:00", 57120, *GATE, alt=20, yaw=205, speed=0.8, battery=35, lighting="night_ir"), "mixed_24h", expected_incident_group="midnight_gate_loiter", expected_severity="HIGH", note="Should dedup into active loiter alert"),
            FrameInput(18, "00:03:00", "Person in dark hoodie pacing near main gate barrier.", _tel("00:03:00", 57180, *GATE, alt=20, yaw=202, speed=0.9, battery=31, lighting="night_ir"), "mixed_24h", expected_incident_group="midnight_gate_loiter", expected_severity="HIGH", note="Same loiter incident — cooldown merge"),
            FrameInput(19, "00:04:30", "Person in dark hoodie walking away from main gate into courtyard.", _tel("00:04:30", 57270, *YARD, alt=24, yaw=120, speed=2.2, battery=24, lighting="night_ir"), "mixed_24h", expected_incident_group="midnight_gate_loiter", expected_severity="HIGH", note="Cross-zone move (main_gate -> courtyard) stays HIGH and merges into ALT-002 (ev=[16,17,18,19])"),
            FrameInput(20, "00:06:00", "Fuel storage area quiet; no activity detected.", _tel("00:06:00", 57360, *FUEL, alt=24, yaw=60, speed=2.8, battery=18, lighting="night_ir"), "mixed_24h", expected_health_groups=("battery_critical",), expected_severity="CRITICAL", note="Drone health event: recommends RTH & notifies operator (no flight commands sent)"),
            FrameInput(21, "00:08:30", "Return-to-dock approach over central courtyard; area clear.", _tel("00:08:30", 57510, *YARD, alt=16, yaw=0, speed=4.2, battery=16, lighting="night_ir", dock_state="rth"), "mixed_24h", expected_health_groups=("battery_critical",), expected_severity="CRITICAL", note="Drone health cooldown merge into ALT-003 (ev=[20,21])"),
            FrameInput(22, "00:10:00", "Safe landing confirmed on dock pad; normal dock status.", _tel("00:10:00", 57600, *DOCK, alt=0, yaw=0, speed=0.0, battery=15, lighting="night_ir", dock_state="docked"), "mixed_24h"),
        ],
    )

    # 2. Adversarial False-Positive Gauntlet
    adversarial_fp = ScenarioSpec(
        scenario_id="adversarial_fp",
        title="Adversarial False-Positive Gauntlet",
        subtitle="Stress-tests re-ID, twin blue trucks, orbit re-sightings, wind/shadow artifacts, wildlife & one subtle fuel-zone threat.",
        expected_vehicle_visits={"Toyota Tacoma": 1, "Ford F150": 1, "Chevy Silverado": 1},
        frames=[
            FrameInput(1, "10:00:00", "Silver Toyota Tacoma parked at loading bay.", _tel("10:00:00", 0, *BAY, alt=22, yaw=0, speed=2.0, battery=95), "adversarial_fp", note="Orbit sighting 1/4"),
            FrameInput(2, "10:01:00", "Silver Toyota Tacoma stationary at loading bay.", _tel("10:01:00", 60, *BAY, alt=22, yaw=90, speed=2.0, battery=94), "adversarial_fp", note="Orbit sighting 2/4"),
            FrameInput(3, "10:02:00", "Silver Toyota Tacoma parked at loading bay.", _tel("10:02:00", 120, *BAY, alt=22, yaw=180, speed=2.0, battery=93), "adversarial_fp", note="Orbit sighting 3/4"),
            FrameInput(4, "10:03:00", "Silver Toyota Tacoma stationary at loading bay.", _tel("10:03:00", 180, *BAY, alt=22, yaw=270, speed=2.0, battery=92), "adversarial_fp", note="Orbit sighting 4/4 — still Visit #1"),
            FrameInput(5, "10:15:00", "Blue Ford F150 with ladder rack parked at north garage.", _tel("10:15:00", 900, *GARAGE, alt=21, speed=1.5, battery=88), "adversarial_fp", note="Twin truck A"),
            FrameInput(6, "10:18:00", "Blue Chevy Silverado with tarp entering at main gate.", _tel("10:18:00", 1080, *GATE, alt=21, speed=1.8, battery=86), "adversarial_fp", note="Twin truck B — must NOT merge with F150"),
            FrameInput(7, "11:05:00", "Authorized maintenance worker in high-vis vest inspecting loading bay.", _tel("11:05:00", 3900, *BAY, alt=19, speed=1.2, battery=82), "adversarial_fp", is_false_positive_trap=True),
            FrameInput(8, "11:07:00", "Authorized maintenance worker in high-vis vest walking across courtyard.", _tel("11:07:00", 4020, *YARD, alt=22, speed=1.8, battery=80), "adversarial_fp", is_false_positive_trap=True),
            FrameInput(9, "13:10:00", "White sedan passing rapidly on public road outside perimeter.", _tel("13:10:00", 11400, *ROAD, alt=30, speed=3.5, battery=74), "adversarial_fp", is_false_positive_trap=True),
            FrameInput(10, "18:45:00", "Waving tarp flapping near loading bay creating motion artifact.", _tel("18:45:00", 31500, *BAY, alt=32, speed=5.0, wind=11.0, battery=62, lighting="dusk"), "adversarial_fp", is_false_positive_trap=True),
            FrameInput(11, "19:10:00", "Moving shadow across courtyard pavement near dock pad.", _tel("19:10:00", 33000, *YARD, alt=28, speed=3.0, battery=58, lighting="dusk"), "adversarial_fp", is_false_positive_trap=True),
            FrameInput(12, "23:15:00", "Blurry silhouette ghost near north fence during high-speed sweep.", _tel("23:15:00", 47700, *FENCE, alt=58, pitch=-14, speed=14.2, wind=11.5, battery=49, lighting="night_ir"), "adversarial_fp", is_false_positive_trap=True),
            FrameInput(13, "23:40:00", "Raccoon trotting along perimeter fence north.", _tel("23:40:00", 49200, *FENCE, alt=22, speed=1.8, battery=45, lighting="night_ir"), "adversarial_fp", is_false_positive_trap=True),
            FrameInput(14, "02:14:00", "Person in black jacket crouching near fuel storage tanks.", _tel("02:14:00", 58440, *FUEL, alt=21, speed=1.2, battery=38, lighting="night_ir"), "adversarial_fp", expected_incident_group="fuel_intruder", expected_severity="HIGH", note="True subtle threat — must keep 100% recall"),
            FrameInput(15, "02:15:00", "Person in black jacket probing valve lock at fuel storage.", _tel("02:15:00", 58500, *FUEL, alt=19, speed=0.8, battery=36, lighting="night_ir"), "adversarial_fp", expected_incident_group="fuel_intruder", expected_severity="HIGH"),
            FrameInput(16, "02:20:00", "Fuel storage empty; return to dock pad complete.", _tel("02:20:00", 58800, *DOCK, alt=0, speed=0.0, battery=32, lighting="night_ir", dock_state="docked"), "adversarial_fp"),
        ],
    )

    # 3. Multi-Zone Night Intrusion Escalation
    night_intrusion = ScenarioSpec(
        scenario_id="night_intrusion",
        title="Multi-Zone Night Intrusion Escalation",
        subtitle="Tracks a coordinated perimeter breach from north fence -> main gate -> garage with crowbar + getaway SUV.",
        expected_vehicle_visits={"SUV": 1},
        frames=[
            FrameInput(1, "01:00:00", "Dock pad and central courtyard all clear.", _tel("01:00:00", 0, *DOCK, alt=18, speed=1.5, battery=90, lighting="night_ir"), "night_intrusion"),
            FrameInput(2, "01:02:00", "Person in black jacket probing perimeter fence north.", _tel("01:02:00", 120, *FENCE, alt=24, yaw=350, speed=1.6, battery=87, lighting="night_ir"), "night_intrusion", expected_incident_group="coordinated_breach", expected_severity="HIGH"),
            FrameInput(3, "01:03:00", "Person in black jacket testing latch on north fence.", _tel("01:03:00", 180, *FENCE, alt=21, yaw=355, speed=0.8, battery=85, lighting="night_ir"), "night_intrusion", expected_incident_group="coordinated_breach", expected_severity="CRITICAL"),
            FrameInput(4, "01:05:00", "Person in black jacket climbing north fence into property.", _tel("01:05:00", 300, *FENCE, alt=20, yaw=0, speed=1.0, battery=83, lighting="night_ir"), "night_intrusion", expected_incident_group="coordinated_breach", expected_severity="HIGH"),
            FrameInput(5, "01:06:30", "Person in black jacket approaching main gate from inside.", _tel("01:06:30", 390, *GATE, alt=22, yaw=190, speed=1.8, battery=81, lighting="night_ir"), "night_intrusion", expected_incident_group="coordinated_breach", expected_severity="HIGH"),
            FrameInput(6, "01:07:30", "Black SUV idling at main gate with headlights off.", _tel("01:07:30", 450, *GATE, alt=22, yaw=185, speed=1.0, battery=79, lighting="night_ir"), "night_intrusion", expected_incident_group="getaway_suv", expected_severity="HIGH"),
            FrameInput(7, "01:09:00", "Person in black jacket at north garage carrying crowbar.", _tel("01:09:00", 540, *GARAGE, alt=19, yaw=20, speed=1.0, battery=76, lighting="night_ir"), "night_intrusion", expected_incident_group="coordinated_breach", expected_severity="CRITICAL"),
            FrameInput(8, "01:10:00", "Person in black jacket forcing bay lock at north garage.", _tel("01:10:00", 600, *GARAGE, alt=18, yaw=20, speed=0.8, battery=74, lighting="night_ir"), "night_intrusion", expected_incident_group="coordinated_breach", expected_severity="CRITICAL"),
            FrameInput(9, "01:11:30", "Person in black jacket fleeing across courtyard toward gate.", _tel("01:11:30", 690, *YARD, alt=24, yaw=150, speed=3.5, battery=72, lighting="night_ir"), "night_intrusion", expected_incident_group="coordinated_breach", expected_severity="CRITICAL"),
            FrameInput(10, "01:12:30", "Black SUV departing rapidly from main gate.", _tel("01:12:30", 750, *GATE, alt=25, yaw=210, speed=3.8, battery=70, lighting="night_ir"), "night_intrusion", expected_incident_group="getaway_suv", expected_severity="HIGH"),
            FrameInput(11, "01:15:00", "Main gate and north garage unoccupied; perimeter quiet.", _tel("01:15:00", 900, *GATE, alt=26, yaw=90, speed=2.2, battery=66, lighting="night_ir"), "night_intrusion"),
        ],
    )

    # 4. Safety & Drone Health Emergency
    safety_emergency = ScenarioSpec(
        scenario_id="safety_emergency",
        title="Safety & Drone Health Emergency",
        subtitle="Wind gusts exceed limits while smoke plume erupts near diesel fuel tanks and drone battery drops to critical RTH.",
        expected_vehicle_visits={},
        frames=[
            FrameInput(1, "19:00:00", "Evening yard sweep clear; normal dock status.", _tel("19:00:00", 0, *YARD, alt=24, wind=6.5, battery=42, lighting="dusk"), "safety_emergency"),
            FrameInput(2, "19:02:00", "North garage doors secured; no activity.", _tel("19:02:00", 120, *GARAGE, alt=26, wind=10.8, battery=37, lighting="dusk"), "safety_emergency"),
            FrameInput(3, "19:04:00", "Loading bay clear; camera buffeted slightly.", _tel("19:04:00", 240, *BAY, alt=28, wind=15.4, battery=31, lighting="dusk"), "safety_emergency", expected_health_groups=("high_wind",), expected_severity="HIGH"),
            FrameInput(4, "19:06:00", "Faint smoke plume rising near fuel storage tanks.", _tel("19:06:00", 360, *FUEL, alt=24, wind=15.8, battery=26, lighting="dusk"), "safety_emergency", expected_incident_group="fuel_smoke", expected_health_groups=("high_wind",), expected_severity="HIGH"),
            FrameInput(5, "19:07:00", "Confirmed thick smoke plume rising from fuel storage generator.", _tel("19:07:00", 420, *FUEL, alt=25, wind=16.1, battery=23, lighting="dusk"), "safety_emergency", expected_incident_group="fuel_smoke", expected_health_groups=("high_wind",), expected_severity="CRITICAL"),
            FrameInput(6, "19:08:30", "Dense smoke expanding at fuel storage; visibility reduced.", _tel("19:08:30", 510, *FUEL, alt=30, wind=15.2, battery=19, lighting="dusk"), "safety_emergency", expected_incident_group="fuel_smoke", expected_health_groups=("high_wind", "battery_critical"), expected_severity="CRITICAL"),
            FrameInput(7, "19:10:00", "Return-to-dock advisory corridor over courtyard.", _tel("19:10:00", 600, *YARD, alt=22, wind=14.6, battery=16, lighting="dusk", dock_state="rth"), "safety_emergency", expected_health_groups=("high_wind", "battery_critical"), expected_severity="CRITICAL"),
            FrameInput(8, "19:12:00", "Safe touchdown confirmed on dock pad.", _tel("19:12:00", 720, *DOCK, alt=0, wind=13.0, battery=14, lighting="dusk", dock_state="docked"), "safety_emergency"),
        ],
    )

    return {
        "mixed_24h": mixed_24h,
        "adversarial_fp": adversarial_fp,
        "night_intrusion": night_intrusion,
        "safety_emergency": safety_emergency,
    }
