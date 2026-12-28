import type { FrameAnalysis } from '../engine/types';
import { gpsToMapCoords, PROPERTY_ZONES } from '../engine/zones';

interface PropertyMapProps {
  analyses: FrameAnalysis[];
  activeFrameId: number;
  onSelectFrame: (frameId: number) => void;
}

export function PropertyMap({ analyses, activeFrameId, onSelectFrame }: PropertyMapProps) {
  const active = analyses.find((a) => a.frame_id === activeFrameId) ?? analyses[0];
  const trailPoints = analyses.map((a) => {
    const pt = a.telemetry
      ? gpsToMapCoords(a.telemetry.lat, a.telemetry.lon, a.zone_id)
      : gpsToMapCoords(37.77482, -122.41965, a.zone_id);
    return { ...pt, a };
  });

  const activePt = active
    ? active.telemetry
      ? gpsToMapCoords(active.telemetry.lat, active.telemetry.lon, active.zone_id)
      : gpsToMapCoords(37.77482, -122.41965, active.zone_id)
    : { x: 50, y: 50 };
  const yawRad = active?.telemetry ? ((active.telemetry.yaw_deg - 90) * Math.PI) / 180 : 0;
  const coneLen = 14;
  const spread = 0.42;
  const coneP1 = `${activePt.x + Math.cos(yawRad - spread) * coneLen},${activePt.y + Math.sin(yawRad - spread) * coneLen}`;
  const coneP2 = `${activePt.x + Math.cos(yawRad + spread) * coneLen},${activePt.y + Math.sin(yawRad + spread) * coneLen}`;

  return (
    <div style={{ width: '100%' }}>
      <svg
        viewBox="0 0 100 100"
        style={{
          width: '100%',
          aspectRatio: '16 / 10',
          borderRadius: 'var(--radius-sm)',
          background: 'var(--bg-subtle)',
          border: '1px solid var(--border-subtle)',
          display: 'block',
        }}
        role="img"
        aria-label="Property geofence map showing drone flight path and zone alerts"
      >
        {/* Subtle coordinate grid */}
        {[20, 40, 60, 80].map((v) => (
          <g key={v} opacity="0.22">
            <line x1={v} y1="0" x2={v} y2="100" stroke="var(--border-strong)" strokeWidth="0.3" />
            <line x1="0" y1={v} x2="100" y2={v} stroke="var(--border-strong)" strokeWidth="0.3" />
          </g>
        ))}

        {/* Property Geofence Boundary */}
        <polygon
          points="15,10 92,10 94,76 40,92 12,86"
          fill="color-mix(in oklab, var(--brand) 6%, transparent)"
          stroke="var(--brand)"
          strokeWidth="0.7"
          strokeDasharray="2 1.5"
        />
        <text x="16" y="7" fontSize="2.7" fontFamily="JetBrains Mono" fill="var(--text-muted)">
          GEOFENCE PERIMETER (R=165m)
        </text>

        {/* Geofence Zones */}
        {PROPERTY_ZONES.map((z) => {
          const isCurrent = active?.zone_id === z.zone_id;
          const zoneAlerts = analyses.filter((a) => a.zone_id === z.zone_id && a.alerts_triggered.length > 0);
          const hasCrit = zoneAlerts.some((a) => a.alerts_triggered.some((al) => al.severity === 'CRITICAL'));
          const hasHigh = zoneAlerts.some((a) => a.alerts_triggered.some((al) => al.severity === 'HIGH'));
          const stroke = hasCrit ? '#dc2626' : hasHigh ? '#ea580c' : z.security_level === 'critical' ? '#f59e0b' : 'var(--brand)';
          const fill = hasCrit
            ? 'rgba(220,38,38,0.16)'
            : hasHigh
            ? 'rgba(234,88,12,0.14)'
            : isCurrent
            ? 'rgba(37,99,235,0.20)'
            : 'rgba(100,116,139,0.09)';

          return (
            <g key={z.zone_id}>
              <circle
                cx={z.map_x}
                cy={z.map_y}
                r={z.map_r}
                fill={fill}
                stroke={stroke}
                strokeWidth={isCurrent ? 1.05 : 0.55}
              />
              <text
                x={z.zone_id === 'courtyard' ? z.map_x + 11 : z.map_x}
                y={z.zone_id === 'courtyard' ? z.map_y + z.map_r + 2.6 : z.map_y + z.map_r + 3.2}
                textAnchor="middle"
                fontSize="2.7"
                fontWeight={isCurrent ? '700' : '600'}
                fill="var(--text-secondary)"
                fontFamily="Inter"
              >
                {z.label}
              </text>
            </g>
          );
        })}

        {/* Outside road label */}
        <text x="10" y="95.5" textAnchor="middle" fontSize="2.4" fill="var(--text-muted)" fontFamily="JetBrains Mono">
          PUBLIC ROAD
        </text>

        {/* Flight Trail */}
        {trailPoints.length > 1 && (
          <polyline
            fill="none"
            stroke="var(--brand)"
            strokeWidth="0.65"
            strokeOpacity="0.48"
            points={trailPoints.map((p) => `${p.x},${p.y}`).join(' ')}
          />
        )}

        {/* Clickable Frame Waypoint Pins */}
        {trailPoints.map(({ x, y, a }) => {
          const isAlert = a.alerts_triggered.length > 0;
          const isCur = a.frame_id === activeFrameId;
          const fill = a.alerts_triggered.some((al) => al.severity === 'CRITICAL')
            ? '#dc2626'
            : isAlert
            ? '#ea580c'
            : a.zone_id === 'outside_perimeter'
            ? '#94a3b8'
            : 'var(--brand)';
          return (
            <circle
              key={a.frame_id}
              cx={x}
              cy={y}
              r={isCur ? 2.1 : isAlert ? 1.65 : 1.05}
              fill={fill}
              stroke="#fff"
              strokeWidth={isCur ? 0.6 : 0.3}
              style={{ cursor: 'pointer' }}
              onClick={() => onSelectFrame(a.frame_id)}
            >
              <title>{`F#${a.frame_id} (${a.timestamp.slice(0, 5)}) — ${a.zone_label}: ${a.raw_description}`}</title>
            </circle>
          );
        })}

        {/* Active Drone Heading Cone + Marker */}
        {active && (
          <g pointerEvents="none">
            <polygon points={`${activePt.x},${activePt.y} ${coneP1} ${coneP2}`} fill="var(--brand)" opacity="0.24" />
            <circle cx={activePt.x} cy={activePt.y} r="3.4" fill="none" stroke="var(--brand)" strokeWidth="0.65" opacity="0.7" />
            <circle cx={activePt.x} cy={activePt.y} r="1.8" fill="#0f172a" stroke="#fff" strokeWidth="0.55" />
          </g>
        )}
      </svg>

      <div style={{ display: 'flex', gap: 12, marginTop: 8, flexWrap: 'wrap', fontSize: '0.73rem', color: 'var(--text-muted)' }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#dc2626', display: 'inline-block' }} /> Critical Alert
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#ea580c', display: 'inline-block' }} /> High/Med Alert
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          <span style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--brand)', display: 'inline-block' }} /> Drone Path
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#94a3b8', display: 'inline-block' }} /> Outside Geofence
        </span>
      </div>
    </div>
  );
}
