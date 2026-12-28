import type { TelemetryPacket, TimePolicy, ZoneDefinition } from './types';
import rawData from '../data/engineData.json';

const data = rawData as unknown as {
  meta: { origin: { lat: number; lon: number; boundary_radius_m: number } };
  zones: ZoneDefinition[];
};

export const PROPERTY_ORIGIN_LAT = data.meta.origin.lat;
export const PROPERTY_ORIGIN_LON = data.meta.origin.lon;
export const PROPERTY_BOUNDARY_RADIUS_M = data.meta.origin.boundary_radius_m;
export const ALL_ZONES: ZoneDefinition[] = data.zones;
export const PROPERTY_ZONES: ZoneDefinition[] = ALL_ZONES.filter((z) => z.zone_id !== 'outside_perimeter');
export const OUTSIDE_ZONE: ZoneDefinition = ALL_ZONES.find((z) => z.zone_id === 'outside_perimeter')!;

export const ZONE_MAP: Record<string, ZoneDefinition> = Object.fromEntries(
  ALL_ZONES.map((z) => [z.zone_id, z])
);

const ZONE_HINT_KEYWORDS: Record<string, string[]> = {
  main_gate: ['main gate', 'entry gate', 'front gate', 'gate'],
  garage: ['garage', 'north garage', 'fleet bay'],
  loading_bay: ['loading bay', 'delivery dock', 'loading dock', 'bay'],
  north_fence: ['north fence', 'perimeter fence', 'fence line', 'fence'],
  fuel_storage: ['fuel storage', 'fuel tank', 'diesel tank', 'generator'],
  dock_pad: ['dock pad', 'charging dock', 'home pad', 'helipad', 'dock status'],
  courtyard: ['courtyard', 'central yard', 'yard', 'driveway'],
  outside_perimeter: ['public road', 'highway', 'outside perimeter', 'adjacent road', 'outside fence'],
};

const toRad = (deg: number) => (deg * Math.PI) / 180;

export function haversineM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6_371_000;
  const p1 = toRad(lat1);
  const p2 = toRad(lat2);
  const dp = toRad(lat2 - lat1);
  const dl = toRad(lon2 - lon1);
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function resolveTimePolicy(timestamp: string): TimePolicy {
  const hour = Number.parseInt(timestamp.split(':')[0] ?? '', 10);
  if (Number.isNaN(hour)) return 'after_hours';
  return hour >= 22 || hour < 6 ? 'after_hours' : 'daytime';
}

export function extractZoneHint(text: string): string | null {
  const lower = text.toLowerCase();
  const order = [
    'outside_perimeter',
    'fuel_storage',
    'north_fence',
    'loading_bay',
    'main_gate',
    'garage',
    'courtyard',
    'dock_pad',
  ];
  for (const zid of order) {
    for (const kw of ZONE_HINT_KEYWORDS[zid]) {
      if (lower.includes(kw)) return zid;
    }
  }
  return null;
}

export function resolveZone(telemetry: TelemetryPacket | null, rawDescription = ''): [ZoneDefinition, number] {
  const hint = extractZoneHint(rawDescription);
  if (!telemetry) {
    if (hint && ZONE_MAP[hint]) return [ZONE_MAP[hint], -1];
    return [ZONE_MAP.courtyard, -1];
  }
  const distOrigin = Math.round(
    haversineM(telemetry.lat, telemetry.lon, PROPERTY_ORIGIN_LAT, PROPERTY_ORIGIN_LON) * 10
  ) / 10;

  if (hint === 'outside_perimeter' || distOrigin > PROPERTY_BOUNDARY_RADIUS_M) {
    return [OUTSIDE_ZONE, distOrigin];
  }

  const priority = ['fuel_storage', 'dock_pad', 'north_fence', 'main_gate', 'garage', 'loading_bay', 'courtyard'];
  const candidates: Array<{ d: number; z: ZoneDefinition }> = [];
  for (const zid of priority) {
    const z = ZONE_MAP[zid];
    const d = haversineM(telemetry.lat, telemetry.lon, z.center_lat, z.center_lon);
    if (d <= z.radius_m) candidates.push({ d, z });
  }

  if (candidates.length > 0) {
    if (hint) {
      const hit = candidates.find((c) => c.z.zone_id === hint);
      if (hit) return [hit.z, distOrigin];
    }
    const specific = candidates.filter((c) => c.z.zone_id !== 'courtyard');
    const pool = specific.length > 0 ? specific : candidates;
    pool.sort((a, b) => a.d - b.d);
    return [pool[0].z, distOrigin];
  }

  if (hint && ZONE_MAP[hint]) return [ZONE_MAP[hint], distOrigin];

  let nearest = PROPERTY_ZONES[0];
  let best = Number.POSITIVE_INFINITY;
  for (const z of PROPERTY_ZONES) {
    const d = haversineM(telemetry.lat, telemetry.lon, z.center_lat, z.center_lon);
    if (d < best) {
      best = d;
      nearest = z;
    }
  }
  return [nearest, distOrigin];
}

export function gpsToMapCoords(lat: number, lon: number, zoneId: string): { x: number; y: number } {
  if (zoneId === 'outside_perimeter') return { x: 10, y: 90 };
  const z = ZONE_MAP[zoneId];
  if (!z) return { x: 50, y: 50 };
  // Blend zone anchor with fine lat/lon offset for smooth live movement
  const dLat = (lat - z.center_lat) * 28000;
  const dLon = (lon - z.center_lon) * 22000;
  return {
    x: Math.max(6, Math.min(94, z.map_x + dLon)),
    y: Math.max(8, Math.min(92, z.map_y - dLat)),
  };
}
