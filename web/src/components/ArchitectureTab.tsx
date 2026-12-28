import { CheckCircle2, Cpu, Layers, Shield } from 'lucide-react';

const RULES = [
  ['R-SAFE-BATTERY', 'Tier-1 Reflex', 'CRITICAL/HIGH', 'Battery <= 20% while airborne (not docked) → raises RTH recommendation & notifies operator (no flight commands executed).'],
  ['R-SAFE-WIND', 'Tier-1 Reflex', 'HIGH/MEDIUM', 'Wind gust >= 14 m/s airborne → raises stability risk advisory & notifies operator (no flight commands executed).'],
  ['R-SAFE-HAZARD', 'Tier-1 → Tier-2', 'HIGH → CRITICAL', 'Smoke/fire/spill in zone; escalates CRITICAL on 2nd frame in critical zone (recommends dispatch).'],
  ['R-SEC-FORCED-ENTRY', 'Tier-1 Reflex', 'CRITICAL', 'Crowbar / tampering / forced entry detected → recommends immediate dispatch & preserves evidence.'],
  ['R-CTX-PROGRESSION', 'Tier-2 Context', 'HIGH → CRITICAL', 'Same entity moves across 2+ or 3+ zones after hours (e.g. fence → gate → garage).'],
  ['R-SEC-LOITER-NIGHT', 'Tier-2 Context', 'HIGH', 'Person loitering/crouching/dwell >= policy limit after hours (22:00–05:59).'],
  ['R-SEC-AFTERHOURS-PERSON', 'Tier-1 Reflex', 'MEDIUM', 'Unauthorized pedestrian in night-restricted zone before loiter threshold.'],
  ['R-SEC-AFTERHOURS-VEHICLE', 'Tier-1 Reflex', 'HIGH/MEDIUM', 'Vehicle inside property after hours (HIGH if idling/waiting/lights off).'],
  ['R-CTX-REPEAT-VEHICLE', 'Tier-2 Context', 'LOW', 'Same vehicle fingerprint returns after >= 30 min gap (Visit #2+).'],
  ['R-FILTER-QUALITY/GEO', 'Gating Layer', 'SUPPRESS', 'Drops outside_perimeter, wildlife, artifacts, and fused_conf < 0.45.'],
  ['R-DEDUP-COOLDOWN', 'Cooldown Layer', 'MERGE', 'Merges duplicate triggers within 300s unless severity strictly escalates.'],
];

export function ArchitectureTab() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Feature Spec */}
      <section className="panel-card">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">
              <Shield size={16} aria-hidden="true" />
              <span>Feature Spec &amp; Three Core Requirements</span>
            </h2>
            <p className="panel-subtitle">Why SentinelDock exists and what differentiates it from a single-frame video wrapper</p>
          </div>
        </div>
        <p style={{ margin: '0 0 12px', fontSize: '0.9rem' }}>
          <strong>Value to the Property Owner:</strong> Turn an autonomous docked drone into a trustworthy 24/7 security analyst that prevents alert fatigue, remembers every vehicle and person across full patrols, catches safety emergencies (smoke, battery, wind), and answers plain-English questions with clickable frame evidence — no scrubbing hours of footage.
        </p>
        <div className="three-col">
          <div style={{ padding: 12, background: 'var(--bg-subtle)', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-subtle)' }}>
            <div style={{ fontWeight: 700, fontSize: '0.86rem', marginBottom: 4 }}>R1 · Telemetry-Fused Perception</div>
            <div className="muted" style={{ fontSize: '0.8rem' }}>
              Align every frame with GPS, altitude, speed, wind, gimbal pitch, battery, and IR mode. Resolve property geofence zones and penalize blurry/high-altitude/night detections.
            </div>
          </div>
          <div style={{ padding: 12, background: 'var(--bg-subtle)', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-subtle)' }}>
            <div style={{ fontWeight: 700, fontSize: '0.86rem', marginBottom: 4 }}>R2 · Dual-Path Context Alerting</div>
            <div className="muted" style={{ fontSize: '0.8rem' }}>
              Pair deterministic Tier-1 reflex safety rules with stateful Tier-2 entity tracking (re-ID, repeat visits, dwell-time loitering, cross-zone escalation &amp; cooldown dedup).
            </div>
          </div>
          <div style={{ padding: 12, background: 'var(--bg-subtle)', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-subtle)' }}>
            <div style={{ fontWeight: 700, fontSize: '0.86rem', marginBottom: 4 }}>R3 · Hybrid Frame Index &amp; Q&amp;A</div>
            <div className="muted" style={{ fontSize: '0.8rem' }}>
              Index every frame for lexical BM25 (SQLite FTS5) + TF-IDF cosine vector + time/zone/severity search, powering a one-sentence summary and citation-grounded Q&amp;A with abstention.
            </div>
          </div>
        </div>
      </section>

      {/* Architecture Diagram */}
      <section className="panel-card">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">
              <Layers size={16} aria-hidden="true" />
              <span>Dual-Path Architecture (Prototype ↔ 500-Dock Production)</span>
            </h2>
          </div>
        </div>
        <div className="arch-diagram-wrap">
          <svg viewBox="0 0 920 265" style={{ width: '100%', minWidth: 680, height: 'auto', display: 'block' }} role="img" aria-label="SentinelDock dual-path data pipeline diagram">
            <defs>
              <marker id="arr" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
                <path d="M0,0 L8,4 L0,8 Z" fill="var(--brand)" />
              </marker>
            </defs>

            {/* Inputs */}
            <rect x="14" y="42" width="136" height="58" rx="8" fill="var(--bg-surface)" stroke="var(--brand)" strokeWidth="1.6" />
            <text x="82" y="67" textAnchor="middle" fontSize="11" fontWeight="700" fill="var(--text-primary)">Video Stream</text>
            <text x="82" y="83" textAnchor="middle" fontSize="9.5" fill="var(--text-muted)">RTSP / VLM / Text</text>

            <rect x="14" y="148" width="136" height="58" rx="8" fill="var(--bg-surface)" stroke="var(--brand)" strokeWidth="1.6" />
            <text x="82" y="173" textAnchor="middle" fontSize="11" fontWeight="700" fill="var(--text-primary)">Telemetry Feed</text>
            <text x="82" y="189" textAnchor="middle" fontSize="9.5" fill="var(--text-muted)">GPS · Alt · Wind · Bat</text>

            {/* Stage 1 */}
            <rect x="186" y="88" width="144" height="72" rx="8" fill="var(--brand-soft)" stroke="var(--brand)" strokeWidth="1.8" />
            <text x="258" y="114" textAnchor="middle" fontSize="11" fontWeight="700" fill="var(--brand)">1. Sync &amp; Fusion</text>
            <text x="258" y="131" textAnchor="middle" fontSize="9.2" fill="var(--text-secondary)">Geofence + Day/Night</text>
            <text x="258" y="145" textAnchor="middle" fontSize="9.2" fill="var(--text-secondary)">Quality Penalty Gate</text>

            {/* Stage 2 */}
            <rect x="366" y="88" width="140" height="72" rx="8" fill="var(--bg-surface)" stroke="var(--border-strong)" strokeWidth="1.6" />
            <text x="436" y="114" textAnchor="middle" fontSize="11" fontWeight="700" fill="var(--text-primary)">2. Perception</text>
            <text x="436" y="131" textAnchor="middle" fontSize="9.2" fill="var(--text-muted)">Pluggable VLM / Parser</text>
            <text x="436" y="145" textAnchor="middle" fontSize="9.2" fill="var(--text-muted)">Optional Gemini Flash</text>

            {/* Split Stage 3/4 */}
            <rect x="544" y="26" width="166" height="74" rx="8" fill="var(--crit-bg)" stroke="#dc2626" strokeWidth="1.6" />
            <text x="627" y="51" textAnchor="middle" fontSize="11" fontWeight="700" fill="var(--crit-fg)">3a. Tier-1 Reflex</text>
            <text x="627" y="67" textAnchor="middle" fontSize="9.2" fill="var(--text-secondary)">Battery · Wind · Smoke</text>
            <text x="627" y="81" textAnchor="middle" fontSize="9.2" fill="var(--text-secondary)">Forced Entry (&lt;250ms SLA)</text>

            <rect x="544" y="148" width="166" height="84" rx="8" fill="var(--ok-bg)" stroke="#059669" strokeWidth="1.6" />
            <text x="627" y="172" textAnchor="middle" fontSize="11" fontWeight="700" fill="var(--ok-fg)">3b. Tier-2 Context</text>
            <text x="627" y="188" textAnchor="middle" fontSize="9.2" fill="var(--text-secondary)">EntityTrack Re-ID &amp; Visits</text>
            <text x="627" y="202" textAnchor="middle" fontSize="9.2" fill="var(--text-secondary)">Dwell Loiter + Zone Chain</text>
            <text x="627" y="216" textAnchor="middle" fontSize="9.2" fill="var(--text-secondary)">Cooldown Dedup &amp; Escalate</text>

            {/* Stage 5 */}
            <rect x="748" y="82" width="156" height="84" rx="8" fill="var(--bg-surface)" stroke="var(--brand)" strokeWidth="1.8" />
            <text x="826" y="106" textAnchor="middle" fontSize="11" fontWeight="700" fill="var(--text-primary)">4. Hybrid Index &amp; UI</text>
            <text x="826" y="123" textAnchor="middle" fontSize="9.2" fill="var(--text-muted)">FTS5 BM25 + Cosine Vec</text>
            <text x="826" y="137" textAnchor="middle" fontSize="9.2" fill="var(--text-muted)">Grounded Q&amp;A + Citations</text>
            <text x="826" y="151" textAnchor="middle" fontSize="9.2" fill="var(--text-muted)">Live Alerts &amp; Audit Log</text>

            {/* Arrows */}
            <path d="M150 71 L184 112" fill="none" stroke="var(--brand)" strokeWidth="1.8" markerEnd="url(#arr)" />
            <path d="M150 177 L184 136" fill="none" stroke="var(--brand)" strokeWidth="1.8" markerEnd="url(#arr)" />
            <path d="M330 124 L364 124" fill="none" stroke="var(--brand)" strokeWidth="1.8" markerEnd="url(#arr)" />
            <path d="M506 112 L542 66" fill="none" stroke="var(--brand)" strokeWidth="1.8" markerEnd="url(#arr)" />
            <path d="M506 136 L542 186" fill="none" stroke="var(--brand)" strokeWidth="1.8" markerEnd="url(#arr)" />
            <path d="M710 66 L746 112" fill="none" stroke="var(--brand)" strokeWidth="1.8" markerEnd="url(#arr)" />
            <path d="M710 186 L746 138" fill="none" stroke="var(--brand)" strokeWidth="1.8" markerEnd="url(#arr)" />

            <text x="460" y="254" textAnchor="middle" fontSize="9.5" fill="var(--text-muted)" fontFamily="JetBrains Mono">
              Production Scale Swap: Kafka (partition=dock_id) · Flink Reflex · Edge YOLO + Keyframe Gate (96% VLM savings) · pgvector + OpenSearch + S3 clips
            </text>
          </svg>
        </div>
      </section>

      {/* Rule Policy Registry */}
      <section className="panel-card">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">
              <Cpu size={16} aria-hidden="true" />
              <span>Alert Rule &amp; Suppression Registry ({RULES.length} Policies)</span>
            </h2>
          </div>
        </div>
        <div tabIndex={0} role="region" aria-label="Rule policy registry table" className="table-wrapper">
          <table className="data-table">
            <thead>
              <tr>
                <th>Rule ID</th>
                <th>Tier</th>
                <th>Severity / Effect</th>
                <th>Condition &amp; Rationale</th>
              </tr>
            </thead>
            <tbody>
              {RULES.map(([id, tier, sev, desc]) => (
                <tr key={id}>
                  <td className="mono" style={{ fontWeight: 700 }}>{id}</td>
                  <td><span className="chip">{tier}</span></td>
                  <td className="mono" style={{ fontWeight: 600 }}>{sev}</td>
                  <td>{desc}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Verification Badges */}
      <section className="panel-card">
        <div className="panel-header">
          <h2 className="panel-title">
            <CheckCircle2 size={16} aria-hidden="true" />
            <span>Prototype Quality &amp; Verification Status</span>
          </h2>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', fontSize: '0.82rem' }}>
          <span className="sev-badge sev-OK">29/29 Python unit tests (automated)</span>
          <span className="sev-badge sev-OK">SQLite FTS5 + TF-IDF Hybrid Index</span>
          <span className="sev-badge sev-OK">4 Synthetic Scenarios (57 frames)</span>
          <span className="sev-badge sev-OK">Advisory-only (no MAVLink execution)</span>
          <span className="sev-badge sev-OK">Static deploy (Vercel/Netlify/GH Pages)</span>
        </div>
      </section>
    </div>
  );
}
