import { ArrowRight, Car, Dog, UserCheck, Users } from 'lucide-react';
import type { AblationMode, RunResult } from '../engine/types';

interface EntitiesTabProps {
  result: RunResult;
  mode: AblationMode;
  onOpenFrame: (frameId: number) => void;
}

export function EntitiesTab({ result, mode, onOpenFrame }: EntitiesTabProps) {
  return (
    <div className="panel-card">
      <div className="panel-header">
        <div>
          <h2 className="panel-title">
            <Users size={16} aria-hidden="true" />
            <span>Cross-Frame Entity Tracks &amp; Episodic Memory ({result.tracks.length})</span>
          </h2>
          <p className="panel-subtitle">
            {mode === 'full_agent'
              ? 'Visit-gap segmentation (30 min) merges parked/orbited re-sightings, counts genuine re-entries, and separates twin vehicles by distinguishers.'
              : 'Re-ID tracking is OFF in this mode — every sighting spawns a separate track, causing inflated vehicle visit counts.'}
          </p>
        </div>
        <span className={`chip ${mode === 'full_agent' ? 'active' : ''}`}>
          Mode: {mode}
        </span>
      </div>

      {result.tracks.length === 0 ? (
        <p className="muted">No persistent entity tracks recorded in this scenario.</p>
      ) : (
        <div className="two-col">
          {result.tracks.map((t) => {
            const Icon = t.category === 'vehicle' ? Car : t.category === 'animal' ? Dog : UserCheck;
            return (
              <article
                key={t.entity_id}
                style={{
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 'var(--radius-md)',
                  padding: 14,
                  background: 'var(--bg-subtle)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <div
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: 8,
                        background: 'var(--brand-soft)',
                        color: 'var(--brand)',
                        display: 'grid',
                        placeItems: 'center',
                      }}
                    >
                      <Icon size={18} aria-hidden="true" />
                    </div>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: '0.94rem' }}>{t.canonical_name}</div>
                      <div className="mono muted" style={{ fontSize: '0.72rem' }}>
                        {t.entity_id} · {t.category} · fp: {t.fingerprint}
                      </div>
                    </div>
                  </div>
                  <span className={`sev-badge ${t.threat_score >= 80 ? 'sev-CRITICAL' : t.threat_score >= 60 ? 'sev-HIGH' : 'sev-OK'}`}>
                    Threat {t.threat_score}
                  </span>
                </div>

                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 10, fontSize: '0.78rem' }}>
                  <span className="chip">
                    <strong>{t.visit_count}</strong>&nbsp;visit{t.visit_count !== 1 ? 's' : ''}
                  </span>
                  <span className="chip">
                    <strong>{t.sightings_count}</strong>&nbsp;sighting{t.sightings_count !== 1 ? 's' : ''}
                  </span>
                  <span className="chip mono">
                    {t.first_seen_ts.slice(0, 5)}–{t.last_seen_ts.slice(0, 5)}
                  </span>
                </div>

                {/* Zone progression trail */}
                <div style={{ marginTop: 10, display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap', fontSize: '0.74rem' }}>
                  <span className="muted">Zones:</span>
                  {t.zone_history.map((z, i) => (
                    <span key={i} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <span className="mono" style={{ fontWeight: 600 }}>
                        {z}
                      </span>
                      {i < t.zone_history.length - 1 && <ArrowRight size={11} className="muted" aria-hidden="true" />}
                    </span>
                  ))}
                </div>

                {/* Visit episodes */}
                <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {t.visits.map((v) => (
                    <div
                      key={v.visit_number}
                      style={{
                        background: 'var(--bg-surface)',
                        border: '1px solid var(--border-subtle)',
                        borderRadius: 'var(--radius-sm)',
                        padding: '7px 10px',
                        fontSize: '0.78rem',
                        display: 'flex',
                        justifyContent: 'space-between',
                        gap: 8,
                        flexWrap: 'wrap',
                        alignItems: 'center',
                      }}
                    >
                      <div>
                        <strong>Visit #{v.visit_number}</strong> ·{' '}
                        <span className="mono">
                          {v.entry_ts.slice(0, 5)}–{v.exit_ts.slice(0, 5)}
                        </span>{' '}
                        · dwell {v.dwell_sec}s · [{v.zones.join(', ')}]
                      </div>
                      <button type="button" className="cite-btn" onClick={() => onOpenFrame(v.entry_frame_id)}>
                        F#{v.entry_frame_id}
                      </button>
                    </div>
                  ))}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
