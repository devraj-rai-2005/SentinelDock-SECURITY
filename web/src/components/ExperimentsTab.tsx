import { Calculator, FlaskConical, TrendingDown } from 'lucide-react';
import { useState } from 'react';
import rawData from '../data/engineData.json';
import { runAgentPipeline } from '../engine/pipeline';
import type { AblationMode, EngineDataBundle, FrameInput } from '../engine/types';
import { SeverityBadge } from './SeverityBadge';

const bundle = rawData as unknown as EngineDataBundle;

const MODE_LABELS: Record<AblationMode, { name: string; color: string; desc: string }> = {
  naive_single_frame: {
    name: 'Baseline A: Naive Single-Frame',
    color: '#94a3b8',
    desc: 'Fires alerts on every moving object/frame with zero telemetry gating, geofencing, re-ID, or cooldown.',
  },
  telemetry_gated: {
    name: 'Variant B: + Telemetry & Policy Gating',
    color: '#f59e0b',
    desc: 'Adds motion-blur/altitude/wind/IR confidence gating, outside-perimeter filter & day/night policy. No entity state.',
  },
  full_agent: {
    name: 'Proposed C: Full SentinelDock Agent',
    color: '#0052cc',
    desc: 'Adds stateful EntityTrack re-ID, visit-gap segmentation, cooldown dedup & multi-zone progression escalation.',
  },
};

interface ExperimentsTabProps {
  activeScenarioId: string;
  activeFrames: FrameInput[];
  onSwitchMode: (mode: AblationMode) => void;
}

export function ExperimentsTab({ activeScenarioId, activeFrames, onSwitchMode }: ExperimentsTabProps) {
  const agg = bundle.benchmark.aggregate;
  const headline = bundle.benchmark.headline;
  const modes: AblationMode[] = ['naive_single_frame', 'telemetry_gated', 'full_agent'];

  // Live side-by-side frame diff on active scenario
  const diffNaive = runAgentPipeline(activeScenarioId, activeFrames, 'naive_single_frame');
  const diffFull = runAgentPipeline(activeScenarioId, activeFrames, 'full_agent');
  const changedFrames = activeFrames
    .map((f) => {
      const a = diffNaive.analyses.find((x) => x.frame_id === f.frame_id)!;
      const b = diffFull.analyses.find((x) => x.frame_id === f.frame_id)!;
      return { f, naiveAlerts: a.alerts_triggered, fullAlerts: b.alerts_triggered, fullSup: b.alerts_suppressed };
    })
    .filter((row) => row.naiveAlerts.length !== row.fullAlerts.length || row.fullSup.length > 0);

  // Interactive Fleet Scale & Cost Simulator (1 -> 500 docks)
  const [docks, setDocks] = useState(25);
  const [fps, setFps] = useState(10);
  const [patrolHours, setPatrolHours] = useState(8);
  const [filterPct, setFilterPct] = useState(96);
  const costPerVlmCall = 0.00045; // illustrative Gemini Flash image-token blended estimate
  const kbPerFrame = 85;

  const rawFramesPerDay = docks * fps * 3600 * patrolHours;
  const vlmCallsGated = Math.round(rawFramesPerDay * ((100 - filterPct) / 100));
  const naiveDailyUsd = rawFramesPerDay * costPerVlmCall;
  const gatedDailyUsd = vlmCallsGated * costPerVlmCall + docks * 1.4; // + edge compute amortization
  const savingsPct = naiveDailyUsd > 0 ? ((naiveDailyUsd - gatedDailyUsd) / naiveDailyUsd) * 100 : 0;
  const naiveStorageTbMonth = (rawFramesPerDay * kbPerFrame * 30) / (1024 * 1024 * 1024);
  const gatedStorageTbMonth = ((vlmCallsGated * kbPerFrame + rawFramesPerDay * 0.004 * kbPerFrame) * 30) / (1024 * 1024 * 1024);

  const fmtUsd = (n: number) =>
    n >= 1_000_000
      ? `$${(n / 1_000_000).toFixed(2)}M`
      : n >= 1000
      ? `$${(n / 1000).toFixed(1)}K`
      : `$${n.toFixed(0)}`;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Headline Ablation Summary */}
      <section className="panel-card">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">
              <FlaskConical size={16} aria-hidden="true" />
              <span>Synthetic Benchmark Results (4 Deterministic Scenarios, 57 Frames, 10 FP Traps)</span>
            </h2>
            <p className="panel-subtitle">
              Computed by <span className="mono">src/drone_agent/evaluation.py</span> separating security/perception alerts from drone-health telemetry rules.
            </p>
          </div>
          <span className="sev-badge sev-OK">
            <TrendingDown size={12} aria-hidden="true" />
            <span>{headline.alert_reduction_pct}% Alert Reduction</span>
          </span>
        </div>

        <div className="kpi-grid">
          <div className="kpi-card">
            <div className="kpi-label">Alert Fatigue Cut</div>
            <div className="kpi-value tabular">{headline.alert_reduction_pct}%</div>
            <div className="kpi-meta">{agg.naive_single_frame.total_alerts_emitted} total → {agg.full_agent.total_alerts_emitted} ({headline.security_alert_reduction_pct}% sec)</div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">Security F1 Gain</div>
            <div className="kpi-value tabular">+{headline.f1_gain.toFixed(3)}</div>
            <div className="kpi-meta">{agg.naive_single_frame.f1.toFixed(3)} (A) → {agg.full_agent.f1.toFixed(3)} (C)*</div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">FP Traps Eliminated</div>
            <div className="kpi-value tabular">{headline.fp_traps_eliminated} / {agg.naive_single_frame.false_positive_traps_total}</div>
            <div className="kpi-meta">Blur, shadows, wildlife &amp; highway</div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">Re-ID Visit Error</div>
            <div className="kpi-value tabular">{agg.naive_single_frame.reid_error_count} → {agg.full_agent.reid_error_count}</div>
            <div className="kpi-meta">Twin trucks + parked orbit + repeat F150</div>
          </div>
        </div>

        {/* Comparison Table + SVG Chart */}
        <div className="two-col" style={{ marginTop: 10 }}>
          <div tabIndex={0} role="region" aria-label="Ablation benchmark metrics table" className="table-wrapper">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Architecture</th>
                  <th>Alerts (Sec / Health)</th>
                  <th>Sec P</th>
                  <th>Sec R</th>
                  <th>Sec F1</th>
                  <th>Health F1</th>
                  <th>FP Traps</th>
                  <th>Re-ID Err</th>
                  <th>Try</th>
                </tr>
              </thead>
              <tbody>
                {modes.map((m) => {
                  const row = agg[m];
                  return (
                    <tr key={m}>
                      <td>
                        <div style={{ fontWeight: 700 }}>{MODE_LABELS[m].name}</div>
                        <div className="muted" style={{ fontSize: '0.73rem' }}>{MODE_LABELS[m].desc}</div>
                      </td>
                      <td className="mono">{row.total_alerts_emitted} ({row.security_alerts_emitted}/{row.drone_health_alerts_emitted})</td>
                      <td className="mono">{row.precision.toFixed(3)}</td>
                      <td className="mono">{row.recall.toFixed(3)}</td>
                      <td className="mono" style={{ fontWeight: 700 }}>{row.f1.toFixed(3)}</td>
                      <td className="mono">{row.health_f1.toFixed(3)}</td>
                      <td className="mono">{row.false_positive_traps_triggered}/{row.false_positive_traps_total}</td>
                      <td className="mono">{row.reid_error_count}</td>
                      <td>
                        <button type="button" className="cite-btn" onClick={() => onSwitchMode(m)}>
                          Run
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div style={{ background: 'var(--bg-subtle)', border: '1px solid var(--border-subtle)', borderRadius: 'var(--radius-sm)', padding: 14 }}>
            <div style={{ fontWeight: 700, fontSize: '0.84rem', marginBottom: 8 }}>Security / Perception Precision, Recall &amp; F1 (Excl. Drone Health)</div>
            <svg viewBox="0 0 420 205" style={{ width: '100%', height: 'auto', display: 'block' }} role="img" aria-label="Bar chart comparing Naive, Telemetry-Gated, and Full Agent architectures">
              {[0, 0.25, 0.5, 0.75, 1.0].map((v) => {
                const y = 160 - v * 125;
                return (
                  <g key={v}>
                    <line x1="40" y1={y} x2="400" y2={y} stroke="var(--border-subtle)" strokeWidth="1" />
                    <text x="34" y={y + 4} textAnchor="end" fontSize="10" fill="var(--text-muted)" fontFamily="JetBrains Mono">
                      {v.toFixed(2)}
                    </text>
                  </g>
                );
              })}

              {modes.map((m, mi) => {
                const r = agg[m];
                const gx = 68 + mi * 115;
                const bars = [
                  { lbl: 'P', val: r.precision, color: '#2563eb' },
                  { lbl: 'R', val: r.recall, color: '#059669' },
                  { lbl: 'F1', val: r.f1, color: '#ea580c' },
                ];
                return (
                  <g key={m}>
                    {bars.map((b, bi) => {
                      const bh = b.val * 125;
                      return (
                        <g key={b.lbl}>
                          <rect x={gx + bi * 24} y={160 - bh} width="19" height={bh} rx="3" fill={b.color} />
                          <text x={gx + bi * 24 + 9.5} y={155 - bh} textAnchor="middle" fontSize="8.5" fontWeight="700" fill="var(--text-secondary)" fontFamily="JetBrains Mono">
                            {Math.round(b.val * 100)}
                          </text>
                        </g>
                      );
                    })}
                    <text x={gx + 34} y={178} textAnchor="middle" fontSize="10" fontWeight="700" fill="var(--text-primary)" fontFamily="Inter">
                      {m === 'naive_single_frame' ? 'Naive (A)' : m === 'telemetry_gated' ? 'Gated (B)' : 'Full (C)'}
                    </text>
                    <text x={gx + 34} y={191} textAnchor="middle" fontSize="9" fill="var(--text-muted)" fontFamily="JetBrains Mono">
                      {r.total_alerts_emitted} alerts
                    </text>
                  </g>
                );
              })}
            </svg>
            <div style={{ display: 'flex', gap: 14, justifyContent: 'center', fontSize: '0.73rem', marginTop: 4 }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <span style={{ width: 9, height: 9, borderRadius: 2, background: '#2563eb', display: 'inline-block' }} /> Precision
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <span style={{ width: 9, height: 9, borderRadius: 2, background: '#059669', display: 'inline-block' }} /> Recall
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <span style={{ width: 9, height: 9, borderRadius: 2, background: '#ea580c', display: 'inline-block' }} /> F1 Score
              </span>
            </div>
          </div>
        </div>

        <p className="muted" style={{ fontSize: '0.76rem', margin: '10px 0 0' }}>
          *Synthetic benchmark disclosure: F1=1.000 reflects deterministic rules on 4 curated synthetic scenarios (57 frames, 10 false-positive traps) — it is <strong>not</strong> real-world computer vision accuracy. Security/perception alerts are evaluated separately from deterministic drone-health telemetry rules (<span className="mono">R-SAFE-BATTERY</span>, <span className="mono">R-SAFE-WIND</span>). Real-world video evaluation (e.g., VisDrone / VIRAT) remains future work.
        </p>
      </section>

      {/* Live Per-Frame Diff Inspector */}
      <section className="panel-card">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">Live Per-Frame Diff on Active Scenario ({changedFrames.length} frames changed)</h2>
            <p className="panel-subtitle">Exact difference between Naive Single-Frame (A) and Full SentinelDock Agent (C)</p>
          </div>
        </div>
        <div tabIndex={0} role="region" aria-label="Per-frame ablation diff table" className="table-wrapper">
          <table className="data-table">
            <thead>
              <tr>
                <th>Frame</th>
                <th>Description</th>
                <th>Baseline A Alerts</th>
                <th>Full Agent C Alerts</th>
                <th>Why It Changed</th>
              </tr>
            </thead>
            <tbody>
              {changedFrames.map(({ f, naiveAlerts, fullAlerts, fullSup }) => (
                <tr key={f.frame_id}>
                  <td className="mono" style={{ fontWeight: 700 }}>
                    #{String(f.frame_id).padStart(2, '0')} · {f.timestamp.slice(0, 5)}
                  </td>
                  <td>{f.raw_description}</td>
                  <td>
                    {naiveAlerts.length === 0 ? (
                      <span className="muted">None</span>
                    ) : (
                      naiveAlerts.map((a) => (
                        <div key={a.alert_id} style={{ marginBottom: 3 }}>
                          <SeverityBadge severity={a.severity} labelOverride={a.rule_id} />
                        </div>
                      ))
                    )}
                  </td>
                  <td>
                    {fullAlerts.length === 0 ? (
                      <SeverityBadge severity="OK" labelOverride="SUPPRESSED" />
                    ) : (
                      fullAlerts.map((a) => (
                        <div key={a.alert_id} style={{ marginBottom: 3 }}>
                          <SeverityBadge severity={a.severity} labelOverride={`${a.rule_id}${a.escalated_from ? ' ↑' : ''}`} />
                        </div>
                      ))
                    )}
                  </td>
                  <td style={{ fontSize: '0.78rem' }}>
                    {fullSup.length > 0
                      ? fullSup.join(' · ')
                      : fullAlerts[0]?.escalated_from
                      ? `Severity escalated from ${fullAlerts[0].escalated_from}`
                      : fullAlerts[0]?.rationale ?? 'Repeat-visit context unlocked'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Interactive Scale & Cost Calculator */}
      <section className="panel-card">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">
              <Calculator size={16} aria-hidden="true" />
              <span>Fleet Scale &amp; VLM Cost Simulator (1 → 500 Docks)</span>
            </h2>
            <p className="panel-subtitle">
              Why tiered edge filtering + motion/telemetry gating is mandatory before cloud VLM reasoning at FlytBase scale
            </p>
          </div>
          <span className="sev-badge sev-OK">{savingsPct.toFixed(1)}% Cost Saved</span>
        </div>

        <div className="form-grid" style={{ marginBottom: 16 }}>
          <div>
            <label className="field-label" htmlFor="sc-docks">Docked Drones: <span className="mono">{docks}</span></label>
            <input id="sc-docks" type="range" min={1} max={500} value={docks} onChange={(e) => setDocks(Number(e.target.value))} style={{ width: '100%' }} />
          </div>
          <div>
            <label className="field-label" htmlFor="sc-fps">Camera FPS: <span className="mono">{fps}</span></label>
            <input id="sc-fps" type="range" min={1} max={30} value={fps} onChange={(e) => setFps(Number(e.target.value))} style={{ width: '100%' }} />
          </div>
          <div>
            <label className="field-label" htmlFor="sc-hrs">Patrol Hours / Day: <span className="mono">{patrolHours}h</span></label>
            <input id="sc-hrs" type="range" min={1} max={24} value={patrolHours} onChange={(e) => setPatrolHours(Number(e.target.value))} style={{ width: '100%' }} />
          </div>
          <div>
            <label className="field-label" htmlFor="sc-filt">Edge Keyframe Filter Rate: <span className="mono">{filterPct}%</span></label>
            <input id="sc-filt" type="range" min={50} max={99} value={filterPct} onChange={(e) => setFilterPct(Number(e.target.value))} style={{ width: '100%' }} />
          </div>
        </div>

        <div className="kpi-grid" style={{ marginBottom: 0 }}>
          <div className="kpi-card">
            <div className="kpi-label">Raw Frames / Day</div>
            <div className="kpi-value tabular">{(rawFramesPerDay / 1_000_000).toFixed(2)}M</div>
            <div className="kpi-meta">{docks} dock(s) × {fps} FPS × {patrolHours}h</div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">Naive Cloud VLM / Mo</div>
            <div className="kpi-value tabular" style={{ color: 'var(--crit-fg)' }}>{fmtUsd(naiveDailyUsd * 30)}</div>
            <div className="kpi-meta">{fmtUsd(naiveDailyUsd)}/day · queue collapses on bursts</div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">Tiered SentinelDock / Mo</div>
            <div className="kpi-value tabular" style={{ color: 'var(--ok-fg)' }}>{fmtUsd(gatedDailyUsd * 30)}</div>
            <div className="kpi-meta">{vlmCallsGated.toLocaleString()} VLM calls/day + edge box</div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">Monthly Video Storage</div>
            <div className="kpi-value tabular">{gatedStorageTbMonth.toFixed(2)} TB</div>
            <div className="kpi-meta">vs. {naiveStorageTbMonth.toFixed(1)} TB raw all-frames</div>
          </div>
        </div>
      </section>
    </div>
  );
}
