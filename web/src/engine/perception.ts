import type { Detection, FrameInput, QualityBreakdown, TelemetryPacket } from './types';

const COLORS = ['blue', 'red', 'white', 'black', 'silver', 'dark', 'gray', 'grey', 'brown', 'yellow', 'green', 'orange'];

const VEHICLE_MAKES: Array<[string, string]> = [
  ['ford f-150', 'Ford F150'],
  ['ford f150', 'Ford F150'],
  ['f-150', 'Ford F150'],
  ['f150', 'Ford F150'],
  ['chevy silverado', 'Chevy Silverado'],
  ['silverado', 'Chevy Silverado'],
  ['toyota tacoma', 'Toyota Tacoma'],
  ['tacoma', 'Toyota Tacoma'],
  ['delivery van', 'Delivery Van'],
  ['cargo van', 'Cargo Van'],
  ['sprinter van', 'Sprinter Van'],
  ['suv', 'SUV'],
  ['pickup truck', 'Pickup Truck'],
  ['pickup', 'Pickup'],
  ['sedan', 'Sedan'],
  ['truck', 'Truck'],
  ['van', 'Van'],
  ['car', 'Car'],
];

const DISTINGUISHERS = [
  'ladder rack',
  'tarp',
  'roof rack',
  'commercial logo',
  'parcel logo',
  'high-vis vest',
  'dark hoodie',
  'black jacket',
  'backpack',
  'crowbar',
  'flashlight',
  'headlights off',
  'hazard lights',
  'lights off',
];

const ANIMAL_KEYWORDS = ['dog', 'raccoon', 'cat', 'deer', 'fox', 'bird', 'wildlife', 'stray'];
const HAZARD_KEYWORDS = ['smoke', 'plume', 'fire', 'flame', 'sparks', 'spill', 'leak'];
const ARTIFACT_KEYWORDS = ['shadow', 'tarp flapping', 'waving tarp', 'reflection', 'glare', 'ambiguous', 'blurry silhouette', 'motion artifact', 'ghost'];
const CLEAR_KEYWORDS = ['all clear', 'no activity', 'empty', 'quiet', 'unoccupied', 'nothing unusual', 'routine sweep clear', 'normal dock status'];
const PERSON_KEYWORDS = ['person', 'individual', 'suspect', 'intruder', 'worker', 'courier', 'guard', 'man', 'woman', 'figure', 'accomplice'];

const ACTIONS: Array<[string, string]> = [
  ['climbing', 'climbing'],
  ['climb', 'climbing'],
  ['forcing', 'forced_entry'],
  ['prying', 'forced_entry'],
  ['crowbar', 'forced_entry'],
  ['tampering', 'tampering'],
  ['testing latch', 'tampering'],
  ['testing door', 'tampering'],
  ['crouching', 'crouching'],
  ['loitering', 'loitering'],
  ['lingering', 'loitering'],
  ['pacing', 'loitering'],
  ['standing', 'lingering'],
  ['waiting', 'waiting'],
  ['fleeing', 'fleeing'],
  ['running', 'fleeing'],
  ['probing', 'probing'],
  ['unloading', 'delivering'],
  ['delivering', 'delivering'],
  ['dropping parcel', 'delivering'],
  ['entering', 'entering'],
  ['entered', 'entering'],
  ['arriving', 'entering'],
  ['exiting', 'exiting'],
  ['leaving', 'exiting'],
  ['departing', 'exiting'],
  ['passing', 'passing'],
  ['parked', 'parked'],
  ['stationary', 'parked'],
  ['idling', 'idling'],
  ['trotting', 'moving'],
  ['walking', 'moving'],
  ['approaching', 'approaching'],
  ['moving', 'moving'],
  ['spotted', 'spotted'],
  ['rising', 'rising'],
  ['smoldering', 'smoldering'],
];

const STOP = new Set(['the', 'a', 'an', 'at', 'in', 'on', 'of', 'to', 'for', 'with', 'and', 'is', 'are', 'was', 'from', 'by', 'as', 'it']);

const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const hasWord = (text: string, kw: string) => new RegExp(`\\b${escRe(kw)}\\b`, 'i').test(text);
const round3 = (n: number) => Math.round(n * 1000) / 1000;

export function tokenizeText(text: string): string[] {
  const cleaned = text.toLowerCase().replaceAll('f-150', 'f150');
  const tokens = cleaned.match(/[a-z0-9]+/g) ?? [];
  return tokens.filter((t) => !STOP.has(t) && t.length > 1);
}

export function computeQualityBreakdown(telemetry: TelemetryPacket | null, baseConf?: number | null): QualityBreakdown {
  const base = baseConf ?? 0.96;
  if (!telemetry) {
    return {
      base_score: round3(base),
      motion_blur_factor: 0.75,
      altitude_factor: 0.75,
      wind_factor: 0.85,
      lighting_factor: 0.85,
      gimbal_factor: 0.85,
      combined_quality: round3(Math.max(0.15, Math.min(1, base * 0.55))),
      flags: ['missing_telemetry'],
    };
  }
  const flags: string[] = [];

  let motion = 1.0;
  if (telemetry.groundspeed_mps > 11.0) {
    motion = 0.56;
    flags.push('high_motion_blur');
  } else if (telemetry.groundspeed_mps > 8.0) {
    motion = 0.78;
    flags.push('moderate_motion_blur');
  } else if (telemetry.groundspeed_mps > 4.0) {
    motion = 0.92;
  }

  let alt = 1.0;
  if (telemetry.altitude_m > 75.0) {
    alt = 0.62;
    flags.push('excessive_altitude');
  } else if (telemetry.altitude_m > 50.0) {
    alt = 0.76;
    flags.push('high_altitude_small_target');
  } else if (telemetry.altitude_m > 30.0) {
    alt = 0.9;
  }

  let wind = 1.0;
  if (telemetry.wind_mps > 14.0) {
    wind = 0.72;
    flags.push('severe_wind_gust');
  } else if (telemetry.wind_mps > 12.0) {
    wind = 0.84;
    flags.push('elevated_wind_jitter');
  } else if (telemetry.wind_mps > 8.0) {
    wind = 0.93;
  }

  let light = 1.0;
  if (telemetry.lighting_mode === 'dusk') {
    light = 0.9;
    flags.push('dusk_low_contrast');
  } else if (telemetry.lighting_mode === 'night_ir') {
    light = 0.86;
    flags.push('night_ir_mode');
  }

  let gimbal = 1.0;
  if (telemetry.gimbal_pitch_deg >= -85 && telemetry.gimbal_pitch_deg <= -20) {
    gimbal = 1.0;
  } else if (telemetry.gimbal_pitch_deg >= -90 && telemetry.gimbal_pitch_deg < -85) {
    gimbal = 0.95;
  } else {
    gimbal = 0.8;
    flags.push('oblique_horizon_angle');
  }

  const combined = Math.max(0.15, Math.min(1.0, base * motion * alt * wind * light * gimbal));
  return {
    base_score: round3(base),
    motion_blur_factor: round3(motion),
    altitude_factor: round3(alt),
    wind_factor: round3(wind),
    lighting_factor: round3(light),
    gimbal_factor: round3(gimbal),
    combined_quality: round3(combined),
    flags,
  };
}

function findColorNear(lower: string, terms: string[]): string | null {
  for (const term of terms) {
    const idx = lower.indexOf(term);
    if (idx === -1) continue;
    const win = lower.slice(Math.max(0, idx - 26), idx + term.length + 20);
    for (const c of COLORS) {
      if (hasWord(win, c)) return c === 'grey' ? 'gray' : c;
    }
  }
  return null;
}

function findAction(lower: string): string {
  for (const [kw, norm] of ACTIONS) {
    if (hasWord(lower, kw)) return norm;
  }
  return 'observed';
}

function parseConfHint(lower: string, fallback: number): number {
  const m = lower.match(/conf(?:idence)?[:=\s]+(0?\.\d+|1\.0)/);
  if (m) return Math.max(0.1, Math.min(1.0, Number.parseFloat(m[1])));
  if (['ambiguous', 'blurry', 'faint shadow', 'ghost', 'unconfirmed', 'possibly'].some((k) => lower.includes(k))) return 0.48;
  if (lower.includes('faint')) return 0.62;
  return fallback;
}

export function parseFrameDetections(
  frame: FrameInput,
  zoneId: string,
  quality: QualityBreakdown,
  useTelemetryGating: boolean
): Detection[] {
  const lower = frame.raw_description.toLowerCase();
  const detections: Detection[] = [];
  let detIdx = 0;
  const nextId = () => `F${frame.frame_id}-D${++detIdx}`;
  const makeConf = (raw: number, isArtifact = false) => {
    if (!useTelemetryGating) return round3(raw);
    const mult = quality.combined_quality * (isArtifact ? 0.85 : 1);
    return round3(Math.max(0.05, Math.min(0.99, raw * mult)));
  };

  const isClear = CLEAR_KEYWORDS.some((k) => lower.includes(k));
  const hasHazard = HAZARD_KEYWORDS.some((k) => hasWord(lower, k));
  const hasAnimal = ANIMAL_KEYWORDS.some((k) => hasWord(lower, k));
  const isArtifact = ARTIFACT_KEYWORDS.some((k) => lower.includes(k));
  const action = findAction(lower);
  const dist = DISTINGUISHERS.find((p) => lower.includes(p)) ?? null;
  const baseRaw = frame.vlm_confidence ?? parseConfHint(lower, 0.92);

  if (hasHazard) {
    let label = lower.includes('smoke') || lower.includes('plume') ? 'Smoke Plume' : 'Fire Hazard';
    if (lower.includes('spill') || lower.includes('leak')) label = 'Chemical / Fuel Spill';
    const raw = lower.includes('confirmed') || lower.includes('thick') || lower.includes('bright')
      ? Math.max(0.76, baseRaw)
      : Math.max(0.68, baseRaw);
    const fused = makeConf(raw);
    detections.push({
      detection_id: nextId(),
      frame_id: frame.frame_id,
      category: 'hazard',
      label,
      color: null,
      make_model: label,
      distinguisher: lower.includes('thick') || lower.includes('dense') ? 'dense' : lower.includes('faint') ? 'faint' : null,
      action: lower.includes('smoke') || lower.includes('plume') ? 'rising' : 'active',
      attributes: tokenizeText(`${label} ${action}`),
      raw_conf: round3(raw),
      fused_conf: fused,
      zone_id: zoneId,
      is_authorized: false,
      is_uncertain_artifact: false,
      suppressed_reason: null,
      entity_id: null,
      event_log_text: '',
    });
  }

  if (isArtifact) {
    const raw = Math.min(baseRaw, 0.56);
    const fused = makeConf(raw, true);
    let label = 'Ambiguous Silhouette';
    if (lower.includes('shadow')) label = 'Moving Shadow';
    else if (lower.includes('tarp')) label = 'Waving Tarp';
    else if (lower.includes('reflection') || lower.includes('glare')) label = 'Glare / Reflection';
    detections.push({
      detection_id: nextId(),
      frame_id: frame.frame_id,
      category: 'artifact',
      label,
      color: findColorNear(lower, ['shadow', 'silhouette', 'figure', 'tarp']),
      make_model: label,
      distinguisher: null,
      action: 'artifact_motion',
      attributes: tokenizeText(`${label} ${frame.raw_description}`),
      raw_conf: round3(raw),
      fused_conf: fused,
      zone_id: zoneId,
      is_authorized: false,
      is_uncertain_artifact: true,
      suppressed_reason: useTelemetryGating && fused < 0.52 ? `Low fused confidence (${fused.toFixed(2)}) / visual artifact cue` : null,
      entity_id: null,
      event_log_text: '',
    });
  }

  const vMatch = VEHICLE_MAKES.find(([kw]) => hasWord(lower, kw));
  if (vMatch) {
    const [kw, canonical] = vMatch;
    let vColor = findColorNear(lower, [kw, 'truck', 'van', 'suv', 'pickup', 'sedan', 'car']);
    if (vColor === 'dark' && lower.includes('dark hoodie')) vColor = null;
    const isAuth =
      lower.includes('authorized') ||
      lower.includes('company fleet') ||
      lower.includes('scheduled delivery') ||
      (lower.includes('delivery van') && lower.includes('parcel'));
    const vDist =
      dist && ['ladder rack', 'tarp', 'roof rack', 'commercial logo', 'parcel logo', 'headlights off', 'hazard lights', 'lights off'].includes(dist)
        ? dist
        : null;
    const raw = isArtifact ? Math.min(baseRaw, 0.72) : baseRaw;
    const fused = makeConf(raw);
    const label = [vColor ? vColor[0].toUpperCase() + vColor.slice(1) : null, canonical].filter(Boolean).join(' ');
    detections.push({
      detection_id: nextId(),
      frame_id: frame.frame_id,
      category: 'vehicle',
      label,
      color: vColor,
      make_model: canonical,
      distinguisher: vDist,
      action,
      attributes: [...new Set(tokenizeText(`${label} ${vDist ?? ''} ${action} vehicle`))],
      raw_conf: round3(raw),
      fused_conf: fused,
      zone_id: zoneId,
      is_authorized: isAuth,
      is_uncertain_artifact: false,
      suppressed_reason: null,
      entity_id: null,
      event_log_text: '',
    });
  }

  const pMatch = !isArtifact ? PERSON_KEYWORDS.find((pk) => hasWord(lower, pk)) : undefined;
  if (pMatch) {
    let pRole = 'Person';
    if (pMatch === 'worker') pRole = 'Maintenance Worker';
    else if (pMatch === 'courier') pRole = 'Delivery Courier';
    else if (pMatch === 'guard') pRole = 'Security Guard';
    else if (pMatch === 'accomplice') pRole = 'Accomplice';
    const pDist = dist && ['high-vis vest', 'dark hoodie', 'black jacket', 'backpack', 'crowbar', 'flashlight'].includes(dist) ? dist : null;
    const pColor = findColorNear(lower, [pMatch, 'hoodie', 'jacket', 'vest']);
    const isAuth =
      lower.includes('authorized') ||
      lower.includes('high-vis vest') ||
      lower.includes('maintenance worker') ||
      lower.includes('delivery courier') ||
      lower.includes('security guard');
    const raw = baseRaw;
    const fused = makeConf(raw);
    let label = pRole;
    if (pDist && !['crowbar', 'flashlight'].includes(pDist)) label = `${pRole} (${pDist})`;
    else if (pColor && pRole === 'Person') label = `Person (${pColor})`;
    const pAction = lower.includes('crowbar') ? 'forced_entry' : action;
    detections.push({
      detection_id: nextId(),
      frame_id: frame.frame_id,
      category: 'person',
      label,
      color: pColor,
      make_model: pRole,
      distinguisher: pDist,
      action: pAction,
      attributes: [...new Set(tokenizeText(`${label} ${pDist ?? ''} ${pAction} person`))],
      raw_conf: round3(raw),
      fused_conf: fused,
      zone_id: zoneId,
      is_authorized: isAuth,
      is_uncertain_artifact: false,
      suppressed_reason: null,
      entity_id: null,
      event_log_text: '',
    });
  }

  if (hasAnimal) {
    const aName = ANIMAL_KEYWORDS.find((a) => hasWord(lower, a)) ?? 'animal';
    const aColor = findColorNear(lower, [aName]);
    const label = `${aColor ? aColor[0].toUpperCase() + aColor.slice(1) + ' ' : ''}${aName[0].toUpperCase() + aName.slice(1)}`;
    const raw = Math.min(0.92, baseRaw);
    detections.push({
      detection_id: nextId(),
      frame_id: frame.frame_id,
      category: 'animal',
      label,
      color: aColor,
      make_model: aName[0].toUpperCase() + aName.slice(1),
      distinguisher: 'wildlife',
      action,
      attributes: tokenizeText(`${label} animal wildlife ${action}`),
      raw_conf: round3(raw),
      fused_conf: makeConf(raw),
      zone_id: zoneId,
      is_authorized: true,
      is_uncertain_artifact: false,
      suppressed_reason: null,
      entity_id: null,
      event_log_text: '',
    });
  }

  const t = frame.telemetry;
  if (t && t.battery_pct <= 20 && t.dock_state !== 'docked') {
    detections.push({
      detection_id: nextId(),
      frame_id: frame.frame_id,
      category: 'drone_health',
      label: `Low Battery (${Math.round(t.battery_pct)}%)`,
      color: null,
      make_model: 'Battery Telemetry',
      distinguisher: t.battery_pct <= 18 ? 'critical' : 'warning',
      action: 'rth_recommended',
      attributes: ['drone', 'battery', 'low', 'telemetry', 'rth', 'safety'],
      raw_conf: 1,
      fused_conf: 1,
      zone_id: zoneId,
      is_authorized: false,
      is_uncertain_artifact: false,
      suppressed_reason: null,
      entity_id: null,
      event_log_text: '',
    });
  }
  if (t && t.wind_mps >= 14 && t.dock_state !== 'docked') {
    detections.push({
      detection_id: nextId(),
      frame_id: frame.frame_id,
      category: 'drone_health',
      label: `High Wind Gust (${t.wind_mps.toFixed(1)} m/s)`,
      color: null,
      make_model: 'Wind Telemetry',
      distinguisher: 'gust',
      action: 'stability_warning',
      attributes: ['drone', 'wind', 'gust', 'telemetry', 'safety', 'stability'],
      raw_conf: 1,
      fused_conf: 1,
      zone_id: zoneId,
      is_authorized: false,
      is_uncertain_artifact: false,
      suppressed_reason: null,
      entity_id: null,
      event_log_text: '',
    });
  }

  if (isClear && detections.length === 0) return [];
  return detections;
}
