"""Comprehensive test suite for SentinelDock (runs via stdlib unittest or pytest)."""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from drone_agent.evaluation import evaluate_run, run_full_benchmark
from drone_agent.index import SearchQuery
from drone_agent.models import FrameInput, TelemetryPacket
from drone_agent.pipeline import DroneSecurityAgent
from drone_agent.scenarios import ScenarioSpec, build_scenarios


def _make_tel(
    ts: str,
    elapsed: int,
    lat: float,
    lon: float,
    alt: float = 24.0,
    speed: float = 2.0,
    wind: float = 4.0,
    battery: float = 85.0,
    lighting: str = "day",
    dock_state: str = "patrol",
    pitch: float = -45.0,
) -> TelemetryPacket:
    return TelemetryPacket(
        timestamp=ts,
        elapsed_sec=elapsed,
        lat=lat,
        lon=lon,
        altitude_m=alt,
        yaw_deg=90.0,
        gimbal_pitch_deg=pitch,
        groundspeed_mps=speed,
        wind_mps=wind,
        battery_pct=battery,
        lighting_mode=lighting,  # type: ignore[arg-type]
        dock_state=dock_state,  # type: ignore[arg-type]
    )


class TestDroneSecurityAgent(unittest.TestCase):
    def setUp(self) -> None:
        self.scenarios = build_scenarios()
        self.agent = DroneSecurityAgent(mode="full_agent")

    def tearDown(self) -> None:
        self.agent.close()

    def test_truck_logged_correctly_at_garage_1200(self) -> None:
        spec = self.scenarios["mixed_24h"]
        res = self.agent.run_scenario("mixed_24h", spec.frames)
        f11_logs = [l for a in res.analyses if a.frame_id == 11 for l in a.logs]
        self.assertTrue(any("Blue Ford F150" in l and "garage" in l and "12:00" in l for l in f11_logs), f"Got logs: {f11_logs}")

    def test_blue_ford_f150_entered_twice_not_four_times(self) -> None:
        spec = self.scenarios["mixed_24h"]
        res = self.agent.run_scenario("mixed_24h", spec.frames)
        f150_tracks = [t for t in res.tracks if "Ford F150" in t.canonical_name]
        self.assertEqual(len(f150_tracks), 1)
        self.assertEqual(f150_tracks[0].visit_count, 2)
        self.assertEqual(f150_tracks[0].sightings_count, 5)

    def test_alert_raised_at_midnight_main_gate_loitering(self) -> None:
        spec = self.scenarios["mixed_24h"]
        res = self.agent.run_scenario("mixed_24h", spec.frames)
        gate_alerts = [a for a in res.alerts if a.zone_id == "main_gate" and "00:01" in a.message]
        self.assertGreaterEqual(len(gate_alerts), 1)
        self.assertIn(gate_alerts[0].severity, ("HIGH", "CRITICAL"))
        self.assertIn("loitering", gate_alerts[0].message.lower())

    def test_midnight_loitering_deduplicated_across_four_frames(self) -> None:
        spec = self.scenarios["mixed_24h"]
        res = self.agent.run_scenario("mixed_24h", spec.frames)
        # Frames 16, 17, 18 (main_gate) and Frame 19 (courtyard, same HIGH severity) merge into 1 alert ALT-002
        f16_19_alerts = [a for a in res.alerts if a.frame_id in (16, 17, 18, 19)]
        self.assertEqual(len(f16_19_alerts), 1)
        self.assertEqual(f16_19_alerts[0].alert_id, "ALT-002")
        self.assertEqual(f16_19_alerts[0].frame_id, 16)
        self.assertEqual(f16_19_alerts[0].evidence_frame_ids, [16, 17, 18, 19])
        self.assertEqual(f16_19_alerts[0].suppressed_duplicates, 3)

    def test_repeat_f150_alt001_emits_at_f10_and_merges_f11(self) -> None:
        spec = self.scenarios["mixed_24h"]
        res = self.agent.run_scenario("mixed_24h", spec.frames)
        alt1 = [a for a in res.alerts if a.rule_id == "R-CTX-REPEAT-VEHICLE"]
        self.assertEqual(len(alt1), 1)
        self.assertEqual(alt1[0].alert_id, "ALT-001")
        self.assertEqual(alt1[0].frame_id, 10)
        self.assertEqual(alt1[0].timestamp[:5], "11:58")
        self.assertEqual(alt1[0].evidence_frame_ids, [3, 4, 5, 10, 11])
        self.assertEqual(alt1[0].suppressed_duplicates, 1)

    def test_low_battery_emergency_triggers_rth_recommendation(self) -> None:
        spec = self.scenarios["mixed_24h"]
        res = self.agent.run_scenario("mixed_24h", spec.frames)
        bat_alerts = [a for a in res.alerts if a.rule_id == "R-SAFE-BATTERY"]
        self.assertEqual(len(bat_alerts), 1)  # deduped across frames 20 and 21
        self.assertEqual(bat_alerts[0].alert_id, "ALT-003")
        self.assertEqual(bat_alerts[0].frame_id, 20)
        self.assertEqual(bat_alerts[0].evidence_frame_ids, [20, 21])
        self.assertEqual(bat_alerts[0].severity, "CRITICAL")
        self.assertIn("recommend", bat_alerts[0].recommended_action.lower())
        self.assertIn("does not execute", bat_alerts[0].recommended_action.lower())
        self.assertNotIn("command return-to-dock", bat_alerts[0].recommended_action.lower())

    def test_wildlife_and_outside_perimeter_suppressed(self) -> None:
        spec = self.scenarios["mixed_24h"]
        res = self.agent.run_scenario("mixed_24h", spec.frames)
        alerted_frames = {a.frame_id for a in res.alerts}
        self.assertNotIn(8, alerted_frames)   # stray brown dog
        self.assertNotIn(9, alerted_frames)   # passing red pickup outside geofence
        self.assertNotIn(13, alerted_frames)  # blurry silhouette during high-speed pan

    def test_parked_orbit_resighting_counts_as_one_visit(self) -> None:
        spec = self.scenarios["adversarial_fp"]
        res = self.agent.run_scenario("adversarial_fp", spec.frames)
        tacoma = [t for t in res.tracks if "Toyota Tacoma" in t.canonical_name]
        self.assertEqual(len(tacoma), 1)
        self.assertEqual(tacoma[0].visit_count, 1)
        self.assertEqual(tacoma[0].sightings_count, 4)

    def test_twin_blue_trucks_not_merged(self) -> None:
        spec = self.scenarios["adversarial_fp"]
        res = self.agent.run_scenario("adversarial_fp", spec.frames)
        blue_trucks = [t for t in res.tracks if t.category == "vehicle" and t.color == "blue"]
        self.assertEqual(len(blue_trucks), 2)
        names = " | ".join(t.canonical_name for t in blue_trucks)
        self.assertIn("Ford F150", names)
        self.assertIn("Chevy Silverado", names)

    def test_adversarial_gauntlet_preserves_fuel_zone_recall(self) -> None:
        spec = self.scenarios["adversarial_fp"]
        res = self.agent.run_scenario("adversarial_fp", spec.frames)
        # Only the real fuel storage intruder (F#14/15) should alert!
        alert_zones = {a.zone_id for a in res.alerts}
        self.assertEqual(alert_zones, {"fuel_storage"})
        self.assertEqual(len(res.alerts), 1)
        self.assertEqual(res.alerts[0].severity, "HIGH")

    def test_multi_zone_intrusion_escalates_to_critical(self) -> None:
        spec = self.scenarios["night_intrusion"]
        res = self.agent.run_scenario("night_intrusion", spec.frames)
        crit_alerts = [a for a in res.alerts if a.severity == "CRITICAL"]
        self.assertGreaterEqual(len(crit_alerts), 1)
        escalated = [a for a in res.alerts if a.escalated_from is not None]
        self.assertGreaterEqual(len(escalated), 1)
        # Ensure getaway SUV with headlights off is alerted HIGH
        suv_alerts = [a for a in res.alerts if a.rule_id == "R-SEC-AFTERHOURS-VEHICLE"]
        self.assertGreaterEqual(len(suv_alerts), 1)
        self.assertEqual(suv_alerts[0].severity, "HIGH")

    def test_smoke_plume_escalates_to_critical_with_wind_and_battery(self) -> None:
        spec = self.scenarios["safety_emergency"]
        res = self.agent.run_scenario("safety_emergency", spec.frames)
        rules = {a.rule_id for a in res.alerts}
        self.assertIn("R-SAFE-WIND", rules)
        self.assertIn("R-SAFE-HAZARD", rules)
        self.assertIn("R-SAFE-BATTERY", rules)
        crit_smoke = [a for a in res.alerts if a.rule_id == "R-SAFE-HAZARD" and a.severity == "CRITICAL"]
        self.assertGreaterEqual(len(crit_smoke), 1)

    def test_dynamic_frame_injection_updates_index_and_alerts(self) -> None:
        spec = self.scenarios["mixed_24h"]
        self.agent.run_scenario("mixed_24h", spec.frames)
        injected = FrameInput(
            frame_id=99,
            timestamp="00:15:00",
            raw_description="White van idling at fuel storage with headlights off.",
            telemetry=_make_tel("00:15:00", 57900, 37.77542, -122.41818, battery=55.0, lighting="night_ir"),
            scenario_id="mixed_24h",
        )
        analysis = self.agent.process_frame(injected)
        self.assertEqual(analysis.zone_id, "fuel_storage")
        self.assertEqual(analysis.time_policy, "after_hours")
        self.assertGreaterEqual(len(analysis.alerts_triggered), 1)
        self.assertEqual(analysis.alerts_triggered[0].severity, "HIGH")
        hits = self.agent.search(SearchQuery(text="white van fuel"))
        self.assertTrue(any(h.frame.frame_id == 99 for h in hits))

    def test_index_search_by_object_synonym_time_and_zone(self) -> None:
        spec = self.scenarios["mixed_24h"]
        self.agent.run_scenario("mixed_24h", spec.frames)

        # Synonym query: "truck" should find Ford F150 and pickup frames
        hits = self.agent.search(SearchQuery(text="show all truck events"))
        fids = {h.frame.frame_id for h in hits}
        self.assertTrue({3, 4, 5, 10, 11}.issubset(fids))

        # Time window query: midnight window only
        night_hits = self.agent.search(SearchQuery(time_from="00:00", time_to="00:05"))
        self.assertEqual([h.frame.frame_id for h in night_hits], [16, 17, 18, 19])

        # Zone + severity filter
        crit_gate = self.agent.search(SearchQuery(zone_id="main_gate", min_severity="HIGH"))
        self.assertEqual([h.frame.frame_id for h in crit_gate], [16])

    def test_midnight_wrap_time_window_filter(self) -> None:
        spec = self.scenarios["mixed_24h"]
        self.agent.run_scenario("mixed_24h", spec.frames)
        wrap_hits = self.agent.search(SearchQuery(time_from="23:55", time_to="00:02"))
        self.assertEqual([h.frame.frame_id for h in wrap_hits], [15, 16, 17])

    def test_motion_blur_quality_gating_drops_confidence(self) -> None:
        blurry = FrameInput(
            frame_id=50,
            timestamp="02:30:00",
            raw_description="Ambiguous blurry silhouette near north fence.",
            telemetry=_make_tel("02:30:00", 1000, 37.77586, -122.41990, alt=60, speed=15.0, wind=15.0, lighting="night_ir", pitch=-10),
        )
        analysis = self.agent.process_frame(blurry)
        self.assertLess(analysis.quality.combined_quality, 0.40)
        self.assertIn("high_motion_blur", analysis.quality.flags)
        # Only wind safety alert allowed, NO false intrusion alert
        rule_ids = {a.rule_id for a in analysis.alerts_triggered}
        self.assertNotIn("R-SEC-LOITER-NIGHT", rule_ids)
        self.assertNotIn("R-NAIVE-MOTION", rule_ids)

    def test_qa_one_sentence_summary_mentions_repeat_f150(self) -> None:
        spec = self.scenarios["mixed_24h"]
        res = self.agent.run_scenario("mixed_24h", spec.frames)
        self.assertIn("Ford F150", res.summary)
        self.assertIn("2 times", res.summary)
        self.assertEqual(res.summary.count("."), 1)  # strictly one sentence

    def test_qa_followups_grounded_with_citations_and_abstention(self) -> None:
        spec = self.scenarios["mixed_24h"]
        self.agent.run_scenario("mixed_24h", spec.frames)

        ans_obj = self.agent.ask("What objects were in the video?")
        self.assertEqual(ans_obj.confidence, "grounded")
        self.assertIn("Ford F150", ans_obj.answer)
        self.assertGreater(len(ans_obj.citations), 0)

        ans_repeat = self.agent.ask("How many times did the blue Ford F150 enter?")
        self.assertEqual(ans_repeat.confidence, "grounded")
        self.assertIn("2 distinct time(s)", ans_repeat.answer)

        ans_sup = self.agent.ask("What happened that was not alerted?")
        self.assertEqual(ans_sup.confidence, "grounded")
        self.assertIn("suppressed", ans_sup.answer.lower())

        ans_abstain = self.agent.ask("Was there a helicopter landing on the roof?")
        self.assertEqual(ans_abstain.confidence, "abstained")
        self.assertEqual(ans_abstain.citations, [])

    def test_ablation_benchmark_full_agent_outperforms_baseline(self) -> None:
        report = run_full_benchmark()
        naive = report["aggregate"]["naive_single_frame"]
        gated = report["aggregate"]["telemetry_gated"]
        full = report["aggregate"]["full_agent"]

        self.assertGreater(full["f1"], naive["f1"])
        self.assertGreaterEqual(full["f1"], gated["f1"])
        self.assertEqual(full["incident_recall"], 1.0)
        self.assertEqual(full["false_positive_traps_triggered"], 0)
        self.assertEqual(full["reid_error_count"], 0)
        self.assertGreater(naive["false_positive_traps_triggered"], 0)
        self.assertGreater(naive["reid_error_count"], 0)
        self.assertGreater(report["headline"]["alert_reduction_pct"], 40.0)

    def test_empty_input_graceful(self) -> None:
        res = self.agent.run_scenario("empty", [])
        self.assertEqual(res.alerts, [])
        self.assertEqual(res.logs, [])
        self.assertIn("No drone frames", res.summary)

    def test_clear_frame_creates_no_phantom_detections(self) -> None:
        clear = FrameInput(
            frame_id=1,
            timestamp="14:00:00",
            raw_description="Central courtyard all clear; no activity.",
            telemetry=_make_tel("14:00:00", 0, 37.77495, -122.41955),
        )
        analysis = self.agent.process_frame(clear)
        self.assertEqual(analysis.detections, [])
        self.assertEqual(analysis.alerts_triggered, [])

    def test_qa_empty_question_abstains(self) -> None:
        spec = self.scenarios["mixed_24h"]
        self.agent.run_scenario("mixed_24h", spec.frames)
        ans = self.agent.ask("   ")
        self.assertEqual(ans.confidence, "abstained")

    def test_custom_low_battery_disabled_when_docked(self) -> None:
        docked_low = FrameInput(
            frame_id=77,
            timestamp="03:00:00",
            raw_description="Normal dock status while charging.",
            telemetry=_make_tel("03:00:00", 0, 37.77492, -122.41935, alt=0.0, speed=0.0, battery=12.0, lighting="night_ir", dock_state="docked"),
        )
        analysis = self.agent.process_frame(docked_low)
        self.assertEqual(analysis.alerts_triggered, [])

    def test_evaluation_separates_security_from_drone_health(self) -> None:
        mixed_spec = ScenarioSpec(
            scenario_id="mixed_health_sec",
            title="Mixed Security and Health Test",
            subtitle="Verifies health alerts never pollute security FP/TP counts.",
            expected_vehicle_visits={},
            frames=[
                # Benign dog trap + critical low battery on the SAME frame
                FrameInput(
                    1,
                    "09:00:00",
                    "Stray brown dog trotting across courtyard.",
                    _make_tel("09:00:00", 0, 37.77482, -122.41965, battery=16.0),
                    expected_health_groups=("battery_critical",),
                    is_false_positive_trap=True,
                ),
                # Real night intruder + high wind on the SAME frame
                FrameInput(
                    2,
                    "01:30:00",
                    "Person in dark hoodie loitering at main gate.",
                    _make_tel("01:30:00", 60, 37.77442, -122.41995, wind=15.5, battery=55.0, lighting="night_ir"),
                    expected_incident_group="gate_intruder",
                    expected_health_groups=("high_wind",),
                    expected_severity="HIGH",
                ),
            ],
        )
        res = self.agent.run_scenario("mixed_health_sec", mixed_spec.frames)
        metrics = evaluate_run(mixed_spec, res)
        # Frame 1 dog was suppressed -> 0 security FP traps triggered even though R-SAFE-BATTERY fired!
        self.assertEqual(metrics.false_positive_traps_triggered, 0)
        self.assertEqual(metrics.security_alerts_emitted, 1)
        self.assertEqual(metrics.drone_health_alerts_emitted, 2)
        self.assertEqual(metrics.total_alerts_emitted, 3)
        self.assertEqual(metrics.true_positive_frames, 1)
        self.assertEqual(metrics.false_positive_frames, 0)
        self.assertEqual(metrics.health_tp, 2)
        self.assertEqual(metrics.health_fp, 0)
        self.assertEqual(metrics.health_fn, 0)
        self.assertEqual(metrics.critical_safety_detected, 3)
        self.assertEqual(metrics.critical_safety_total, 3)

    def test_evaluation_dedup_evidence_frames_no_double_count(self) -> None:
        spec = self.scenarios["mixed_24h"]
        res = self.agent.run_scenario("mixed_24h", spec.frames)
        m = evaluate_run(spec, res)
        # Security positives: F#10,11 (repeat_f150) + F#16,17,18,19 (midnight_gate_loiter) = 6 frames
        self.assertEqual(m.true_positive_frames, 6)
        self.assertEqual(m.false_positive_frames, 0)
        self.assertEqual(m.missed_positive_frames, 0)
        self.assertEqual(m.security_alerts_emitted, 2)
        # Drone-health positives: F#20,21 (battery_critical) = 2 frames, 1 emitted alert
        self.assertEqual(m.drone_health_alerts_emitted, 1)
        self.assertEqual(m.health_tp, 2)
        self.assertEqual(m.health_fp, 0)
        self.assertEqual(m.total_alerts_emitted, m.security_alerts_emitted + m.drone_health_alerts_emitted)

    def test_missing_telemetry_degrades_gracefully(self) -> None:
        frame = FrameInput(
            frame_id=88,
            timestamp="01:15:00",
            raw_description="Person in dark hoodie loitering at main gate.",
            telemetry=None,
        )
        analysis = self.agent.process_frame(frame)
        self.assertEqual(analysis.zone_id, "main_gate")
        self.assertIn("missing_telemetry", analysis.quality.flags)
        self.assertLess(analysis.quality.combined_quality, 0.6)
        # Drone-health alerts must NOT fire when telemetry is absent
        rule_ids = {a.rule_id for a in analysis.alerts_triggered}
        self.assertNotIn("R-SAFE-BATTERY", rule_ids)
        self.assertNotIn("R-SAFE-WIND", rule_ids)
        # Q&A safety check abstains when all frames lack telemetry
        ans = self.agent.ask("Were there any battery issues?")
        self.assertEqual(ans.confidence, "abstained")

    def test_smoke_plume_tracked_as_single_hazard_episode(self) -> None:
        spec = self.scenarios["safety_emergency"]
        res = self.agent.run_scenario("safety_emergency", spec.frames)
        smoke_tracks = [t for t in res.tracks if "Smoke" in t.canonical_name]
        self.assertEqual(len(smoke_tracks), 1)
        self.assertEqual(smoke_tracks[0].frame_ids, [4, 5, 6])
        self.assertNotIn("observed raised", res.summary)

    def test_unknown_objects_and_missing_qa_evidence_abstain(self) -> None:
        spec = self.scenarios["mixed_24h"]
        self.agent.run_scenario("mixed_24h", spec.frames)
        for q in (
            "Was there a motorcycle near the main gate?",
            "Did an ambulance enter the courtyard?",
            "Where is the submarine docked?",
        ):
            ans = self.agent.ask(q)
            self.assertEqual(ans.confidence, "abstained", f"Expected abstention for: {q}")
            self.assertEqual(ans.citations, [])

    def test_benchmark_security_health_totals_consistent(self) -> None:
        report = run_full_benchmark()
        self.assertEqual(report["benchmark_type"], "synthetic_deterministic")
        for mode, m in report["aggregate"].items():
            self.assertEqual(
                m["total_alerts_emitted"],
                m["security_alerts_emitted"] + m["drone_health_alerts_emitted"],
                f"Bucket sum mismatch for {mode}",
            )
        self.assertEqual(report["aggregate"]["full_agent"]["critical_safety_recall"], 1.0)


if __name__ == "__main__":
    unittest.main(verbosity=2)
