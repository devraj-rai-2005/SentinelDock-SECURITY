import { Search, SlidersHorizontal, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { searchIndexedFrames } from '../engine/indexSearch';
import type { RunResult, Severity } from '../engine/types';
import { ALL_ZONES } from '../engine/zones';
import { SeverityBadge } from './SeverityBadge';

interface IndexSearchTabProps {
  result: RunResult;
  onOpenFrame: (frameId: number) => void;
}

const QUICK_QUERIES = [
  'show all truck events',
  'blue Ford F150',
  'suspicious midnight gate',
  'smoke fuel',
  'low battery',
  'dog courtyard',
];

export function IndexSearchTab({ result, onOpenFrame }: IndexSearchTabProps) {
  const [queryText, setQueryText] = useState('show all truck events');
  const [category, setCategory] = useState('all');
  const [zoneId, setZoneId] = useState('all');
  const [minSev, setMinSev] = useState<Severity | 'all'>('all');
  const [lighting, setLighting] = useState('all');
  const [timeFrom, setTimeFrom] = useState('');
  const [timeTo, setTimeTo] = useState('');

  const hits = useMemo(
    () =>
      searchIndexedFrames(result.indexed, {
        text: queryText,
        category,
        zone_id: zoneId,
        min_severity: minSev,
        lighting_mode: lighting,
        time_from: timeFrom || undefined,
        time_to: timeTo || undefined,
      }),
    [result.indexed, queryText, category, zoneId, minSev, lighting, timeFrom, timeTo]
  );

  const resetFilters = () => {
    setQueryText('');
    setCategory('all');
    setZoneId('all');
    setMinSev('all');
    setLighting('all');
    setTimeFrom('');
    setTimeTo('');
  };

  return (
    <div className="panel-card">
      <div className="panel-header">
        <div>
          <h2 className="panel-title">
            <Search size={16} aria-hidden="true" />
            <span>Frame-by-Frame Hybrid Index</span>
          </h2>
          <p className="panel-subtitle">
            Lexical BM25 (45%) + TF-IDF Cosine Vector (40%) + Metadata/Policy Boost (15%) · Python core uses SQLite FTS5
          </p>
        </div>
        <span className="chip mono">{hits.length} / {result.indexed.length} frames</span>
      </div>

      {/* Search bar + presets */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
        <input
          type="search"
          className="input-text"
          style={{ flex: 1, minWidth: 240 }}
          value={queryText}
          onChange={(e) => setQueryText(e.target.value)}
          placeholder='Search by object, event, zone, or natural language (e.g., "show all truck events")'
          aria-label="Hybrid frame search query"
        />
        <button type="button" className="icon-btn" onClick={resetFilters}>
          <X size={14} aria-hidden="true" />
          <span>Reset</span>
        </button>
      </div>

      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 14, alignItems: 'center' }}>
        <span className="muted" style={{ fontSize: '0.74rem' }}>Try:</span>
        {QUICK_QUERIES.map((q) => (
          <button
            key={q}
            type="button"
            className={`chip btn ${queryText === q ? 'active' : ''}`}
            onClick={() => setQueryText(q)}
          >
            {q}
          </button>
        ))}
      </div>

      {/* Structured Filters */}
      <div
        className="form-grid"
        style={{ padding: 12, background: 'var(--bg-subtle)', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border-subtle)', marginBottom: 16 }}
      >
        <div>
          <label className="field-label" htmlFor="idx-cat">
            <SlidersHorizontal size={11} style={{ marginRight: 4 }} aria-hidden="true" />
            Object Category
          </label>
          <select id="idx-cat" className="input-select" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="all">All categories</option>
            <option value="vehicle">Vehicle</option>
            <option value="person">Person</option>
            <option value="hazard">Hazard</option>
            <option value="drone_health">Drone Health</option>
            <option value="animal">Animal</option>
            <option value="artifact">Artifact</option>
          </select>
        </div>
        <div>
          <label className="field-label" htmlFor="idx-zone">Geofence Zone</label>
          <select id="idx-zone" className="input-select" value={zoneId} onChange={(e) => setZoneId(e.target.value)}>
            <option value="all">All zones</option>
            {ALL_ZONES.map((z) => (
              <option key={z.zone_id} value={z.zone_id}>
                {z.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="field-label" htmlFor="idx-sev">Min Alert Severity</label>
          <select id="idx-sev" className="input-select" value={minSev} onChange={(e) => setMinSev(e.target.value as Severity | 'all')}>
            <option value="all">Any frame</option>
            <option value="LOW">LOW+</option>
            <option value="MEDIUM">MEDIUM+</option>
            <option value="HIGH">HIGH+</option>
            <option value="CRITICAL">CRITICAL only</option>
          </select>
        </div>
        <div>
          <label className="field-label" htmlFor="idx-light">Lighting Mode</label>
          <select id="idx-light" className="input-select" value={lighting} onChange={(e) => setLighting(e.target.value)}>
            <option value="all">All lighting</option>
            <option value="day">Day</option>
            <option value="dusk">Dusk</option>
            <option value="night_ir">Night IR</option>
          </select>
        </div>
        <div>
          <label className="field-label" htmlFor="idx-from">Time From (HH:MM)</label>
          <input id="idx-from" type="text" className="input-text mono" placeholder="00:00" value={timeFrom} onChange={(e) => setTimeFrom(e.target.value)} />
        </div>
        <div>
          <label className="field-label" htmlFor="idx-to">Time To (HH:MM)</label>
          <input id="idx-to" type="text" className="input-text mono" placeholder="23:59" value={timeTo} onChange={(e) => setTimeTo(e.target.value)} />
        </div>
      </div>

      {/* Results Table (sticky headers per Modern Web Guidance) */}
      <div tabIndex={0} role="region" aria-label="Indexed frame search results" className="table-wrapper">
        <table className="data-table">
          <thead>
            <tr>
              <th>Frame</th>
              <th>Clock</th>
              <th>Zone &amp; Policy</th>
              <th>Frame Description &amp; Objects</th>
              <th>Status</th>
              <th>Hybrid Score Breakdown</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {hits.length === 0 ? (
              <tr>
                <td colSpan={7} className="muted" style={{ textAlign: 'center', padding: 24 }}>
                  No indexed frames match those filters. Try clearing the search box or switching categories.
                </td>
              </tr>
            ) : (
              hits.map((h) => (
                <tr key={h.frame.frame_id}>
                  <td className="mono" style={{ fontWeight: 700 }}>
                    #{String(h.frame.frame_id).padStart(2, '0')}
                  </td>
                  <td className="mono">{h.frame.timestamp.slice(0, 5)}</td>
                  <td>
                    <div style={{ fontWeight: 600 }}>{h.frame.zone_label}</div>
                    <div className="muted mono" style={{ fontSize: '0.7rem' }}>
                      {h.frame.time_policy} · {h.frame.lighting_mode}
                    </div>
                  </td>
                  <td>
                    <div style={{ marginBottom: 4 }}>{h.frame.raw_description}</div>
                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                      {h.frame.object_labels.map((lbl, idx) => (
                        <span key={idx} className="chip" style={{ fontSize: '0.68rem', padding: '1px 6px' }}>
                          {lbl}
                        </span>
                      ))}
                      {h.matched_terms.length > 0 && (
                        <span className="muted mono" style={{ fontSize: '0.68rem' }}>
                          hits: [{h.matched_terms.join(', ')}]
                        </span>
                      )}
                    </div>
                  </td>
                  <td>
                    {h.frame.max_severity ? (
                      <SeverityBadge severity={h.frame.max_severity} />
                    ) : (
                      <SeverityBadge severity="OK" labelOverride="LOGGED" />
                    )}
                  </td>
                  <td style={{ minWidth: 165 }}>
                    <div className="mono" style={{ fontWeight: 700, fontSize: '0.78rem', marginBottom: 3 }}>
                      Score: {h.total_score.toFixed(2)}
                    </div>
                    <div style={{ fontSize: '0.69rem' }} className="muted mono">
                      BM25 {h.bm25_score.toFixed(2)} · Vec {h.vector_score.toFixed(2)} · Boost {h.metadata_boost.toFixed(2)}
                    </div>
                    <div className="bar-track" style={{ marginTop: 3 }}>
                      <div className="bar-fill" style={{ width: `${Math.min(100, Math.round(h.total_score * 100))}%` }} />
                    </div>
                  </td>
                  <td>
                    <button type="button" className="cite-btn" onClick={() => onOpenFrame(h.frame.frame_id)}>
                      Inspect
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
