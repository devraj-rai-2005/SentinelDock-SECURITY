import type { FrameAnalysis } from '../engine/types';

function hashSeed(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * Procedural aerial drone camera feed HUD renderer.
 * Renders realistic day / dusk / night-IR scenes with bounding boxes, zone tags,
 * motion-blur jitter effects, gimbal crosshair, and telemetry OSD — OR displays a
 * real uploaded frame image overlaid with the exact same telemetry HUD.
 */
export function DroneFrameViewport({ analysis }: { analysis: FrameAnalysis }) {
  const t = analysis.telemetry ?? {
    timestamp: analysis.timestamp,
    elapsed_sec: analysis.elapsed_sec,
    lat: 0,
    lon: 0,
    altitude_m: 0,
    yaw_deg: 0,
    gimbal_pitch_deg: -45,
    groundspeed_mps: 0,
    wind_mps: 0,
    battery_pct: 0,
    lighting_mode: 'dusk' as const,
    dock_state: 'patrol' as const,
  };
  const isNight = t.lighting_mode === 'night_ir';
  const isDusk = t.lighting_mode === 'dusk';
  const isBlurry = analysis.quality.flags.includes('high_motion_blur');
  const hasCritical = analysis.alerts_triggered.some((a) => a.severity === 'CRITICAL');
  const hasHigh = analysis.alerts_triggered.some((a) => a.severity === 'HIGH');

  const skyBg = isNight ? '#0a1412' : isDusk ? '#263042' : '#4a5a6a';
  const groundBg = isNight ? '#11221d' : isDusk ? '#30363f' : '#657178';
  const roadColor = isNight ? '#1b312a' : isDusk ? '#3d414a' : '#495057';
  const buildingColor = isNight ? '#1f3a31' : isDusk ? '#4a4e5c' : '#7c8794';
  const strokeHud = isNight ? '#34d399' : '#e2e8f0';
  const hudAccent = hasCritical ? '#ef4444' : hasHigh ? '#fb923c' : isNight ? '#34d399' : '#60a5fa';

  const visibleDets = analysis.detections.filter((d) => d.category !== 'drone_health');

  return (
    <div className="viewport-frame" aria-label={`Aerial drone feed for Frame ${analysis.frame_id} at ${analysis.zone_label}`}>
      {analysis.image_data_url ? (
        <img
          src={analysis.image_data_url}
          alt={analysis.raw_description}
          style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
        />
      ) : null}

      <svg
        viewBox="0 0 640 360"
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          filter: isBlurry ? 'blur(1.4px)' : undefined,
        }}
        role="img"
        aria-label={`Simulated ${t.lighting_mode} aerial view of ${analysis.zone_label}`}
      >
        {!analysis.image_data_url && (
          <>
            <defs>
              <linearGradient id={`groundGrad-${analysis.frame_id}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={skyBg} />
                <stop offset="100%" stopColor={groundBg} />
              </linearGradient>
              <pattern id={`grid-${analysis.frame_id}`} width="40" height="40" patternUnits="userSpaceOnUse">
                <path d="M 40 0 L 0 0 0 40" fill="none" stroke={isNight ? 'rgba(52,211,153,0.10)' : 'rgba(255,255,255,0.08)'} strokeWidth="0.8" />
              </pattern>
            </defs>

            <rect width="640" height="360" fill={`url(#groundGrad-${analysis.frame_id})`} />
            <rect width="640" height="360" fill={`url(#grid-${analysis.frame_id})`} />

            {/* Procedural aerial site layout per zone */}
            {analysis.zone_id === 'main_gate' && (
              <g>
                <rect x="0" y="160" width="640" height="110" fill={roadColor} />
                <line x1="0" y1="215" x2="640" y2="215" stroke={isNight ? '#2dd4bf' : '#cbd5e1'} strokeDasharray="18 14" strokeWidth="2.5" opacity="0.45" />
                <rect x="260" y="100" width="120" height="58" rx="4" fill={buildingColor} stroke={strokeHud} strokeOpacity="0.3" />
                <rect x="120" y="152" width="400" height="6" fill={isNight ? '#4ade80' : '#f59e0b'} opacity="0.6" />
                <text x="275" y="133" fontSize="11" fill={strokeHud} opacity="0.65" fontFamily="JetBrains Mono">GATE HOUSE</text>
              </g>
            )}
            {analysis.zone_id === 'garage' && (
              <g>
                <rect x="90" y="55" width="460" height="145" rx="6" fill={buildingColor} stroke={strokeHud} strokeOpacity="0.3" />
                <rect x="130" y="185" width="80" height="16" fill={roadColor} />
                <rect x="280" y="185" width="80" height="16" fill={roadColor} />
                <rect x="430" y="185" width="80" height="16" fill={roadColor} />
                <rect x="90" y="200" width="460" height="125" fill={roadColor} />
                <text x="260" y="125" fontSize="13" fill={strokeHud} opacity="0.55" fontFamily="JetBrains Mono">NORTH GARAGE</text>
              </g>
            )}
            {analysis.zone_id === 'fuel_storage' && (
              <g>
                <rect x="130" y="75" width="380" height="215" rx="8" fill={roadColor} stroke={isNight ? '#f97316' : '#f59e0b'} strokeDasharray="8 6" strokeOpacity="0.55" />
                <circle cx="240" cy="180" r="46" fill={buildingColor} stroke={strokeHud} strokeOpacity="0.5" />
                <circle cx="390" cy="180" r="46" fill={buildingColor} stroke={strokeHud} strokeOpacity="0.5" />
                <text x="206" y="184" fontSize="10" fill={strokeHud} opacity="0.7" fontFamily="JetBrains Mono">TANK A</text>
                <text x="356" y="184" fontSize="10" fill={strokeHud} opacity="0.7" fontFamily="JetBrains Mono">TANK B</text>
              </g>
            )}
            {analysis.zone_id === 'north_fence' && (
              <g>
                <rect x="0" y="130" width="640" height="10" fill={isNight ? '#34d399' : '#94a3b8'} opacity="0.45" />
                <line x1="0" y1="135" x2="640" y2="135" stroke={strokeHud} strokeDasharray="6 6" strokeWidth="2" opacity="0.7" />
                <rect x="0" y="140" width="640" height="190" fill={roadColor} opacity="0.55" />
                <text x="24" y="122" fontSize="10" fill={strokeHud} opacity="0.6" fontFamily="JetBrains Mono">PERIMETER BOUNDARY — RESTRICTED</text>
              </g>
            )}
            {analysis.zone_id === 'loading_bay' && (
              <g>
                <rect x="40" y="70" width="230" height="220" rx="4" fill={buildingColor} stroke={strokeHud} strokeOpacity="0.3" />
                <rect x="270" y="65" width="320" height="230" fill={roadColor} />
                {[110, 165, 220].map((yy) => (
                  <line key={yy} x1="270" y1={yy} x2="540" y2={yy} stroke={strokeHud} strokeOpacity="0.22" strokeWidth="1.5" strokeDasharray="10 8" />
                ))}
                <text x="95" y="185" fontSize="12" fill={strokeHud} opacity="0.6" fontFamily="JetBrains Mono">WAREHOUSE</text>
              </g>
            )}
            {analysis.zone_id === 'dock_pad' && (
              <g>
                <circle cx="320" cy="185" r="78" fill={roadColor} stroke={strokeHud} strokeWidth="2" strokeOpacity="0.6" />
                <circle cx="320" cy="185" r="56" fill="none" stroke={strokeHud} strokeDasharray="8 6" strokeOpacity="0.45" />
                <text x="320" y="206" textAnchor="middle" fontSize="64" fontWeight="700" fill={strokeHud} opacity="0.4" fontFamily="Space Grotesk">H</text>
              </g>
            )}
            {(analysis.zone_id === 'courtyard' || analysis.zone_id === 'outside_perimeter') && (
              <g>
                <path d="M 0 210 Q 280 180 640 220 L 640 290 L 0 290 Z" fill={roadColor} />
                <rect x="40" y="60" width="170" height="90" rx="4" fill={buildingColor} opacity="0.65" />
                <rect x="430" y="70" width="150" height="75" rx="4" fill={buildingColor} opacity="0.55" />
              </g>
            )}

            {/* Render stylized aerial silhouettes & bounding boxes for detections */}
            {visibleDets.map((det, idx) => {
              const bx = 175 + idx * 145 + Math.round((hashSeed(analysis.frame_id + idx) - 0.5) * 40);
              const by = 148 + Math.round((hashSeed(analysis.frame_id * 3 + idx) - 0.5) * 44);
              const bw = det.category === 'vehicle' ? 116 : det.category === 'hazard' ? 140 : det.category === 'animal' ? 54 : 62;
              const bh = det.category === 'vehicle' ? 68 : det.category === 'hazard' ? 92 : det.category === 'animal' ? 40 : 84;
              const fillHex =
                det.color === 'blue'
                  ? '#2563eb'
                  : det.color === 'red'
                  ? '#dc2626'
                  : det.color === 'white'
                  ? '#e2e8f0'
                  : det.color === 'silver'
                  ? '#94a3b8'
                  : det.color === 'black'
                  ? '#1e293b'
                  : det.color === 'brown'
                  ? '#78350f'
                  : '#64748b';
              const boxColor = det.suppressed_reason
                ? '#94a3b8'
                : det.category === 'hazard'
                ? '#ef4444'
                : det.category === 'person' && !det.is_authorized
                ? '#f97316'
                : det.category === 'vehicle'
                ? '#38bdf8'
                : '#34d399';

              return (
                <g key={det.detection_id}>
                  {/* Stylized shape */}
                  {det.category === 'vehicle' && (
                    <g opacity={isNight ? 0.78 : 0.94}>
                      <rect x={bx + 12} y={by + 14} width={bw - 24} height={bh - 28} rx="8" fill={isNight ? '#34d399' : fillHex} stroke="#0f172a" strokeWidth="1.5" />
                      <rect x={bx + 34} y={by + 19} width={bw - 66} height={bh - 38} rx="4" fill="rgba(15,23,42,0.55)" />
                    </g>
                  )}
                  {det.category === 'person' && (
                    <g opacity={isNight ? 0.88 : 0.95}>
                      <circle cx={bx + bw / 2} cy={by + 28} r="10" fill={isNight ? '#bbf7d0' : '#f1f5f9'} />
                      <ellipse cx={bx + bw / 2} cy={by + 54} rx="16" ry="18" fill={isNight ? '#6ee7b7' : det.is_authorized ? '#eab308' : '#1e293b'} />
                    </g>
                  )}
                  {det.category === 'hazard' && (
                    <g opacity="0.72">
                      <circle cx={bx + 48} cy={by + 52} r="30" fill="#cbd5e1" opacity="0.65" />
                      <circle cx={bx + 76} cy={by + 38} r="34" fill="#94a3b8" opacity="0.58" />
                      <circle cx={bx + 96} cy={by + 58} r="24" fill="#fb923c" opacity="0.5" />
                    </g>
                  )}
                  {det.category === 'animal' && (
                    <ellipse cx={bx + bw / 2} cy={by + bh / 2} rx="16" ry="9" fill={isNight ? '#a7f3d0' : '#92400e'} />
                  )}
                  {det.category === 'artifact' && (
                    <ellipse cx={bx + bw / 2} cy={by + bh / 2} rx="22" ry="28" fill="#cbd5e1" opacity="0.26" />
                  )}

                  {/* Bounding Box + Corner Reticles */}
                  <rect
                    x={bx}
                    y={by}
                    width={bw}
                    height={bh}
                    fill="none"
                    stroke={boxColor}
                    strokeWidth="2"
                    strokeDasharray={det.suppressed_reason ? '6 4' : undefined}
                  />
                  <rect x={bx} y={Math.max(26, by - 19)} width={Math.min(220, Math.max(105, det.label.length * 6.9 + 52))} height="18" rx="3" fill={boxColor} opacity="1" />
                  <text x={bx + 5} y={Math.max(38, by - 7)} fontSize="9.5" fontWeight="700" fill="#0f172a" fontFamily="JetBrains Mono">
                    {det.label} {Math.round(det.fused_conf * 100)}%
                  </text>
                  {det.suppressed_reason && (
                    <text x={bx + 5} y={by + bh + 13} fontSize="8.5" fontWeight="700" fill="#cbd5e1" fontFamily="JetBrains Mono">
                      FILTERED
                    </text>
                  )}
                </g>
              );
            })}
          </>
        )}

        {/* Night IR scanlines */}
        {isNight && (
          <rect width="640" height="360" fill="rgba(16, 185, 129, 0.06)" pointerEvents="none" />
        )}

        {/* OSD Reticle */}
        <g opacity="0.55" stroke={hudAccent} strokeWidth="1.2">
          <line x1="305" y1="180" x2="316" y2="180" />
          <line x1="324" y1="180" x2="335" y2="180" />
          <line x1="320" y1="165" x2="320" y2="176" />
          <line x1="320" y1="184" x2="320" y2="195" />
          {/* Corner brackets */}
          <path d="M16 42 L16 16 L42 16" fill="none" strokeWidth="2" />
          <path d="M624 42 L624 16 L598 16" fill="none" strokeWidth="2" />
          <path d="M16 318 L16 344 L42 344" fill="none" strokeWidth="2" />
          <path d="M624 318 L624 344 L598 344" fill="none" strokeWidth="2" />
        </g>

        {/* Top OSD Bar */}
        <rect x="0" y="0" width="640" height="30" fill="rgba(9, 14, 22, 0.72)" />
        <circle cx="22" cy="15" r="4.5" fill={hasCritical ? '#ef4444' : '#22c55e'} />
        <text x="33" y="19" fontSize="11" fontWeight="700" fill="#f8fafc" fontFamily="JetBrains Mono">
          CAM-01 · {t.lighting_mode.toUpperCase()} · FRAME #{String(analysis.frame_id).padStart(2, '0')}
        </text>
        <text x="624" y="19" textAnchor="end" fontSize="11" fontWeight="600" fill="#e2e8f0" fontFamily="JetBrains Mono">
          {analysis.timestamp} · {analysis.time_policy === 'after_hours' ? 'NIGHT POLICY' : 'DAY POLICY'}
        </text>

        {/* Bottom OSD Bar */}
        <rect x="0" y="330" width="640" height="30" fill="rgba(9, 14, 22, 0.76)" />
        <text x="16" y="349" fontSize="10.2" fill="#e2e8f0" fontFamily="JetBrains Mono">
          ZONE: {analysis.zone_label.toUpperCase()} | GPS {t.lat.toFixed(5)}, {t.lon.toFixed(5)} | ALT {t.altitude_m}m
        </text>
        <text x="624" y="349" textAnchor="end" fontSize="10.2" fontWeight="700" fill={analysis.quality.combined_quality < 0.55 ? '#fb923c' : '#6ee7b7'} fontFamily="JetBrains Mono">
          QUAL {Math.round(analysis.quality.combined_quality * 100)}% | BAT {Math.round(t.battery_pct)}%
        </text>
      </svg>
    </div>
  );
}
