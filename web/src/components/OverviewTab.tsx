import {
  Activity,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  EyeOff,
  Pause,
  Play,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { AblationMode, RunResult } from '../engine/types';
import { DroneFrameViewport } from './DroneFrameViewport';
import { PropertyMap } from './PropertyMap';
import { SeverityBadge } from './SeverityBadge';

interface OverviewTabProps {
  result: RunResult;
  mode: AblationMode;
  activeFrameId: number;
  onSelectFrame: (frameId: number) => void;
  onJumpToTab: (tab: string) => void;
}

export function OverviewTab({ result, mode, activeFrameId, onSelectFrame, onJumpToTab }: OverviewTabProps) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [speedMs, setSpeedMs] = useState(1400);
  const [showSuppressed, setShowSuppressed] = useState(false);

  const analyses = result.analyses;
  const activeIdx = Math.max(
    0,
    analyses.findIndex((a) => a.frame_id === activeFrameId)
  );
  const active = analyses[activeIdx] ?? analyses[0];

  useEffect(() => {
    if (!isPlaying || analyses.length <= 1) return;
    const timer = window.setInterval(() => {
      const next = (activeIdx + 1) % analyses.length;
      onSelectFrame(analyses[next].frame_id);
    }, speedMs);
    return () => window.clearInterval(timer);
  }, [isPlaying, activeIdx, analyses, speedMs, onSelectFrame]);

  if (!active) {
    return (
      <div className="panel-card">
        <p className="muted">No frames available in this scenario.</p>
      </div>
    );
  }

  const totalSuppressed = analyses.reduce((acc, a) => acc + a.alerts_suppressed.length, 0);
  const highCritCount = result.alerts.filter((a) => a.severity === 'CRITICAL' || a.severity === 'HIGH').length;
  const repeatVehicles = result.tracks.filter((t) => t.category === 'vehicle' && t.visit_count >= 2);
  const t = active.telemetry;

  return (
    <div>
      {/* One-Sentence AI Summary Banner (Brownie Point) */}
      <div className="summary-banner" role="status" aria-live="polite">
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="summary-label">
            <Sparkles size={13} aria-hidden="true" />
            <span>One-Sentence AI Patrol Summary</span>
          </div>
          <p className="summary-text">{result.summary}</p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', maxWidth: '100%' }}>
          <button type="button" className="icon-btn" onClick={() => onJumpToTab('qa')}>
            Ask Follow-up Q&amp;A
          </button>
          <button type="button" className="icon-btn primary" onClick={() => onJumpToTab('inject')}>
            + Inject Live Frame
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">
            <span>Indexed Frames</span>
            <Activity size={14} aria-hidden="true" />
          </div>
          <div className="kpi-value tabular">{analyses.length}</div>
          <div className="kpi-meta">
            {analyses[0].timestamp.slice(0, 5)} → {analyses[analyses.length - 1].timestamp.slice(0, 5)}
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">
            <span>Alerts Emitted</span>
            <AlertTriangle size={14} aria-hidden="true" />
          </div>
          <div className="kpi-value tabular">{result.alerts.length}</div>
          <div className="kpi-meta">
            {highCritCount} high/critical · mode:{' '}
            <span className="mono">{mode === 'full_agent' ? 'Full' : mode === 'telemetry_gated' ? 'Gated' : 'Naive'}</span>
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">
            <span>Noisy Triggers Filtered</span>
            <EyeOff size={14} aria-hidden="true" />
          </div>
          <div className="kpi-value tabular">{totalSuppressed}</div>
          <div className="kpi-meta">Quality gate, geofence &amp; cooldown</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">
            <span>Unique Entity Tracks</span>
            <Users size={14} aria-hidden="true" />
          </div>
          <div className="kpi-value tabular">{result.tracks.length}</div>
          <div className="kpi-meta">
            {repeatVehicles.length > 0
              ? `${repeatVehicles[0].canonical_name}: ${repeatVehicles[0].visit_count} visits`
              : `${result.logs.length} total event logs`}
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">
            <span>Frame Quality</span>
            <ShieldCheck size={14} aria-hidden="true" />
          </div>
          <div className="kpi-value tabular">{Math.round(active.quality.combined_quality * 100)}%</div>
          <div className="kpi-meta">
            {active.quality.flags.length > 0 ? active.quality.flags[0].replaceAll('_', ' ') : 'Optimal conditions'}
          </div>
        </div>
      </div>

      {/* Main Split: Live Drone Feed + Interactive Geofence Map */}
      <div className="ops-grid">
        <section className="panel-card" aria-label="Drone video frame viewport and telemetry">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">
                Aerial Feed · Frame #{String(active.frame_id).padStart(2, '0')}
                {active.is_false_positive_trap && <span className="chip">FP Trap</span>}
              </h2>
              <p className="panel-subtitle">
                {active.zone_label} ({active.zone_security_level}) · {active.distance_from_property_m}m from origin
              </p>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <SeverityBadge
                severity={
                  active.alerts_triggered.length > 0
                    ? active.alerts_triggered.reduce((acc, cur) =>
                        ['INFO', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].indexOf(cur.severity) >
                        ['INFO', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].indexOf(acc.severity)
                          ? cur
                          : acc
                      ).severity
                    : 'OK'
                }
                labelOverride={active.alerts_triggered.length > 0 ? `${active.alerts_triggered.length} ALERT` : 'CLEAR'}
              />
            </div>
          </div>

          <DroneFrameViewport analysis={active} />

          <div className="viewport-caption">
            <div style={{ fontWeight: 600, marginBottom: 4 }}>{active.raw_description}</div>
            {active.note && <div className="muted" style={{ fontSize: '0.78rem' }}>Note: {active.note}</div>}
          </div>

          {/* Playback & Timeline Scrubber */}
          <div className="playback-bar">
            <button
              type="button"
              className="icon-btn"
              onClick={() => onSelectFrame(analyses[(activeIdx - 1 + analyses.length) % analyses.length].frame_id)}
              aria-label="Previous frame"
            >
              <ChevronLeft size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="icon-btn primary"
              onClick={() => setIsPlaying((p) => !p)}
              aria-label={isPlaying ? 'Pause patrol playback' : 'Play patrol playback'}
            >
              {isPlaying ? <Pause size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
              <span>{isPlaying ? 'Pause' : 'Play'}</span>
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={() => onSelectFrame(analyses[(activeIdx + 1) % analyses.length].frame_id)}
              aria-label="Next frame"
            >
              <ChevronRight size={16} aria-hidden="true" />
            </button>
            <select
              className="control-select"
              value={speedMs}
              onChange={(e) => setSpeedMs(Number(e.target.value))}
              aria-label="Playback speed"
            >
              <option value={1800}>0.75x</option>
              <option value={1400}>1x</option>
              <option value={750}>2x</option>
              <option value={380}>4x</option>
            </select>

            <div className="scrubber-track" role="group" aria-label="Patrol timeline scrubber">
              {analyses.map((a) => {
                const topAlert = a.alerts_triggered.reduce<string | null>((acc, al) => {
                  const ranks = ['INFO', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];
                  if (!acc || ranks.indexOf(al.severity) > ranks.indexOf(acc)) return al.severity;
                  return acc;
                }, null);
                const cls = topAlert
                  ? `has-alert-${topAlert}`
                  : a.detections.length > 0
                  ? 'has-entity'
                  : '';
                return (
                  <button
                    key={a.frame_id}
                    type="button"
                    className={`scrub-tick ${cls} ${a.frame_id === active.frame_id ? 'active' : ''}`}
                    onClick={() => {
                      setIsPlaying(false);
                      onSelectFrame(a.frame_id);
                    }}
                    title={`F#${a.frame_id} (${a.timestamp.slice(0, 5)}) — ${a.zone_label}`}
                    aria-label={`Jump to frame ${a.frame_id} at ${a.timestamp.slice(0, 5)}`}
                  />
                );
              })}
            </div>
          </div>

          {/* Synchronized Telemetry Readout */}
          <div className="telemetry-strip">
            <div className="tel-cell">
              <div className="tel-k">Clock</div>
              <div className="tel-v">{active.timestamp}</div>
            </div>
            <div className="tel-cell">
              <div className="tel-k">Altitude</div>
              <div className="tel-v">{t ? `${t.altitude_m} m` : 'N/A'}</div>
            </div>
            <div className="tel-cell">
              <div className="tel-k">Speed</div>
              <div className={`tel-v ${t && t.groundspeed_mps > 11 ? 'warn' : ''}`}>{t ? `${t.groundspeed_mps.toFixed(1)} m/s` : 'N/A'}</div>
            </div>
            <div className="tel-cell">
              <div className="tel-k">Wind</div>
              <div className={`tel-v ${t && t.wind_mps >= 14 ? 'warn' : ''}`}>{t ? `${t.wind_mps.toFixed(1)} m/s` : 'N/A'}</div>
            </div>
            <div className="tel-cell">
              <div className="tel-k">Battery</div>
              <div className={`tel-v ${t && t.battery_pct <= 20 ? 'warn' : ''}`}>{t ? `${Math.round(t.battery_pct)}%` : 'N/A'}</div>
            </div>
            <div className="tel-cell">
              <div className="tel-k">Gimbal</div>
              <div className="tel-v">{t ? `${t.gimbal_pitch_deg}°` : 'N/A'}</div>
            </div>
            <div className="tel-cell">
              <div className="tel-k">Dock State</div>
              <div className="tel-v">{t ? t.dock_state.toUpperCase() : 'MISSING'}</div>
            </div>
          </div>
        </section>

        <section className="panel-card" aria-label="Property geofence map">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">Geofence Map &amp; Flight Trail</h2>
              <p className="panel-subtitle">Click any waypoint dot to inspect frame telemetry &amp; detections</p>
            </div>
            <span className="chip mono">{t ? t.lighting_mode.toUpperCase() : 'NO TEL'}</span>
          </div>
          <PropertyMap analyses={analyses} activeFrameId={active.frame_id} onSelectFrame={onSelectFrame} />

          {/* Quality Decomposition for Active Frame */}
          <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--border-subtle)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem', fontWeight: 600, marginBottom: 6 }}>
              <span>Telemetry Quality Fusion Factors</span>
              <span className="mono">{Math.round(active.quality.combined_quality * 100)}% combined</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0,1fr))', gap: '6px 14px', fontSize: '0.75rem' }}>
              {[
                ['Motion Blur', active.quality.motion_blur_factor],
                ['Altitude Res', active.quality.altitude_factor],
                ['Wind Stability', active.quality.wind_factor],
                ['Lighting / IR', active.quality.lighting_factor],
                ['Gimbal Angle', active.quality.gimbal_factor],
                ['Base Sensor', active.quality.base_score],
              ].map(([lbl, val]) => {
                const v = Number(val);
                return (
                  <div key={String(lbl)}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 2 }}>
                      <span className="muted">{lbl}</span>
                      <span className="mono">{Math.round(v * 100)}%</span>
                    </div>
                    <div className="bar-track">
                      <div
                        className={`bar-fill ${v < 0.65 ? 'red' : v < 0.85 ? 'orange' : 'green'}`}
                        style={{ width: `${Math.round(v * 100)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </div>

      {/* Bottom Split: Active Alerts + Event / Suppressed Audit Logs */}
      <div className="two-col">
        <section className="panel-card" aria-label="Security and safety alerts">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">Security &amp; Safety Alerts ({result.alerts.length})</h2>
              <p className="panel-subtitle">Tier-1 fast reflex + Tier-2 contextual escalations</p>
            </div>
          </div>
          {result.alerts.length === 0 ? (
            <p className="muted" style={{ fontSize: '0.85rem' }}>
              Zero alerts raised in this patrol.
            </p>
          ) : (
            <div className="feed-list">
              {result.alerts.map((al) => (
                <article
                  key={al.alert_id}
                  className={`alert-item sev-border-${al.severity}`}
                  onClick={() => onSelectFrame(al.frame_id)}
                >
                  <div className="alert-item-top">
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                      <SeverityBadge severity={al.severity} />
                      <span className="mono" style={{ fontSize: '0.73rem', fontWeight: 600 }}>
                        {al.alert_id}
                      </span>
                      <span className="chip">{al.tier}</span>
                      {al.escalated_from && <span className="chip">↑ from {al.escalated_from}</span>}
                    </div>
                    <span className="mono muted" style={{ fontSize: '0.73rem' }}>
                      F#{al.frame_id} · {al.timestamp.slice(0, 5)}
                    </span>
                  </div>
                  <div className="alert-item-title">{al.title}</div>
                  <p className="alert-item-msg">{al.message}</p>
                  <div className="alert-action-box">
                    <strong>Recommended action:</strong> {al.recommended_action}
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 7, fontSize: '0.72rem' }}>
                    <span className="muted">Evidence:</span>
                    {al.evidence_frame_ids.map((fid) => (
                      <button
                        key={fid}
                        type="button"
                        className="cite-btn"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectFrame(fid);
                        }}
                      >
                        F#{fid}
                      </button>
                    ))}
                    {al.suppressed_duplicates > 0 && (
                      <span className="chip">{al.suppressed_duplicates} dup merged</span>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        <section className="panel-card" aria-label="Event log and suppression audit">
          <div className="panel-header">
            <div>
              <h2 className="panel-title">
                {showSuppressed ? `Suppressed / Filtered Audit (${totalSuppressed})` : `Contextual Event Logs (${result.logs.length})`}
              </h2>
              <p className="panel-subtitle">
                {showSuppressed
                  ? 'Every detection gated, geofenced, or deduplicated stays auditable'
                  : 'Structured logs fused with zone, timestamp & repeat-visit context'}
              </p>
            </div>
            <button type="button" className="icon-btn" onClick={() => setShowSuppressed((s) => !s)}>
              {showSuppressed ? 'Show Event Logs' : `Audit Filtered (${totalSuppressed})`}
            </button>
          </div>
          <div className="feed-list">
            {!showSuppressed ? (
              analyses
                .filter((a) => a.logs.length > 0)
                .map((a) =>
                  a.logs.map((line, i) => (
                    <div
                      key={`${a.frame_id}-${i}`}
                      onClick={() => onSelectFrame(a.frame_id)}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'flex-start',
                        gap: 10,
                        padding: '8px 10px',
                        borderRadius: 'var(--radius-sm)',
                        border: `1px solid ${a.frame_id === active.frame_id ? 'var(--brand)' : 'var(--border-subtle)'}`,
                        background: a.frame_id === active.frame_id ? 'var(--brand-soft)' : 'var(--bg-subtle)',
                        cursor: 'pointer',
                        fontSize: '0.83rem',
                      }}
                    >
                      <span>{line}</span>
                      <span className="mono muted" style={{ fontSize: '0.72rem', whiteSpace: 'nowrap' }}>
                        F#{a.frame_id}
                      </span>
                    </div>
                  ))
                )
            ) : totalSuppressed === 0 ? (
              <p className="muted" style={{ fontSize: '0.84rem' }}>
                No detections suppressed under the active mode ({mode}). Switch to Full Agent to see telemetry gating and dedup in action.
              </p>
            ) : (
              analyses
                .filter((a) => a.alerts_suppressed.length > 0)
                .map((a) =>
                  a.alerts_suppressed.map((msg, i) => (
                    <div
                      key={`sup-${a.frame_id}-${i}`}
                      onClick={() => onSelectFrame(a.frame_id)}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        gap: 10,
                        padding: '8px 10px',
                        borderRadius: 'var(--radius-sm)',
                        border: '1px solid var(--border-subtle)',
                        background: 'var(--bg-subtle)',
                        cursor: 'pointer',
                        fontSize: '0.81rem',
                      }}
                    >
                      <span>{msg}</span>
                      <span className="mono muted" style={{ fontSize: '0.72rem', whiteSpace: 'nowrap' }}>
                        F#{a.frame_id} · {a.timestamp.slice(0, 5)}
                      </span>
                    </div>
                  ))
                )
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
