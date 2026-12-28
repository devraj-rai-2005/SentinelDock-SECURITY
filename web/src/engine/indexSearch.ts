import { tokenizeText } from './perception';
import { SEVERITY_RANK } from './rules';
import type { FrameAnalysis, IndexedFrame, SearchHit, SearchQuery, Severity } from './types';

const SYNONYMS: Record<string, string[]> = {
  truck: ['truck', 'pickup', 'f150', 'silverado', 'tacoma'],
  pickup: ['pickup', 'truck', 'f150', 'silverado', 'tacoma'],
  car: ['car', 'sedan', 'suv', 'vehicle'],
  vehicle: ['vehicle', 'truck', 'pickup', 'van', 'suv', 'sedan', 'car', 'f150', 'silverado', 'tacoma'],
  person: ['person', 'individual', 'suspect', 'intruder', 'worker', 'courier', 'guard', 'accomplice', 'hoodie', 'jacket'],
  people: ['person', 'individual', 'suspect', 'intruder', 'worker', 'courier', 'guard', 'accomplice'],
  intruder: ['intruder', 'person', 'suspect', 'loitering', 'climbing', 'probing', 'forced', 'crowbar'],
  suspicious: ['loitering', 'crouching', 'probing', 'climbing', 'tampering', 'crowbar', 'forced', 'after', 'midnight', 'night', 'headlights', 'lights'],
  midnight: ['00', 'night', 'after_hours', 'loitering'],
  fire: ['fire', 'smoke', 'plume', 'flame', 'hazard'],
  smoke: ['smoke', 'plume', 'fire', 'hazard'],
  battery: ['battery', 'rth', 'critical', 'power', 'low'],
  wind: ['wind', 'gust', 'stability'],
  animal: ['animal', 'dog', 'raccoon', 'wildlife'],
};

const QUERY_NOISE = new Set(['show', 'all', 'me', 'find', 'list', 'get', 'events', 'event', 'frames', 'frame', 'any', 'anything', 'near', 'where', 'when', 'what', 'happened', 'were', 'did']);

function timeToMin(ts?: string): number | null {
  if (!ts) return null;
  const parts = ts.trim().split(':');
  const h = Number.parseInt(parts[0] ?? '', 10);
  const m = parts.length > 1 ? Number.parseInt(parts[1], 10) : 0;
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m;
}

function inTimeWindow(ts: string, from?: string, to?: string): boolean {
  const cur = timeToMin(ts);
  const s = timeToMin(from);
  const e = timeToMin(to);
  if (cur === null || (s === null && e === null)) return true;
  if (s !== null && e !== null) return s <= e ? cur >= s && cur <= e : cur >= s || cur <= e;
  if (s !== null) return cur >= s;
  return cur <= (e ?? 1440);
}

export function buildIndexedFrame(analysis: FrameAnalysis): IndexedFrame {
  const categories = [...new Set(analysis.detections.map((d) => d.category))].sort();
  const objectLabels = analysis.detections.map((d) => d.label);
  const colors = [...new Set(analysis.detections.map((d) => d.color).filter((c): c is string => Boolean(c)))].sort();
  const entityIds = [...new Set(analysis.linked_entity_ids)].sort();
  const alertIds = analysis.alerts_triggered.map((a) => a.alert_id);

  let maxSev: Severity | null = null;
  for (const a of analysis.alerts_triggered) {
    if (!maxSev || SEVERITY_RANK[a.severity] > SEVERITY_RANK[maxSev]) maxSev = a.severity;
  }

  const bits = [
    `Frame ${analysis.frame_id} (${analysis.timestamp.slice(0, 5)})`,
    `Zone: ${analysis.zone_label} [${analysis.time_policy}]`,
    analysis.raw_description,
  ];
  if (objectLabels.length) bits.push(`Objects: ${objectLabels.join(', ')}`);
  if (alertIds.length) bits.push(`Alerts: ${analysis.alerts_triggered.map((a) => a.title).join(', ')}`);

  const lighting = analysis.telemetry?.lighting_mode ?? 'dusk';
  const searchable = [
    analysis.raw_description,
    analysis.zone_id.replaceAll('_', ' '),
    analysis.zone_label,
    analysis.time_policy.replaceAll('_', ' '),
    lighting.replaceAll('_', ' '),
    categories.join(' '),
    objectLabels.join(' '),
    colors.join(' '),
    analysis.detections.map((d) => d.action.replaceAll('_', ' ')).join(' '),
    analysis.detections.map((d) => d.distinguisher ?? '').join(' '),
    analysis.alerts_triggered.map((a) => `${a.title} ${a.severity} ${a.rule_id}`).join(' '),
    analysis.logs.join(' '),
    analysis.timestamp.slice(0, 2),
  ].join(' ');

  const tokens = tokenizeText(searchable);
  for (const c of categories) {
    if (!tokens.includes(c)) tokens.push(c);
  }

  return {
    frame_id: analysis.frame_id,
    timestamp: analysis.timestamp,
    elapsed_sec: analysis.elapsed_sec,
    zone_id: analysis.zone_id,
    zone_label: analysis.zone_label,
    time_policy: analysis.time_policy,
    raw_description: analysis.raw_description,
    summary_text: bits.join(' | '),
    categories,
    object_labels: objectLabels,
    colors,
    entity_ids: entityIds,
    alert_ids: alertIds,
    max_severity: maxSev,
    combined_quality: analysis.quality.combined_quality,
    lighting_mode: lighting,
    battery_pct: analysis.telemetry?.battery_pct ?? -1,
    wind_mps: analysis.telemetry?.wind_mps ?? -1,
    groundspeed_mps: analysis.telemetry?.groundspeed_mps ?? -1,
    altitude_m: analysis.telemetry?.altitude_m ?? -1,
    lat: analysis.telemetry?.lat ?? 0,
    lon: analysis.telemetry?.lon ?? 0,
    tokens,
  };
}

export function searchIndexedFrames(frames: IndexedFrame[], query: SearchQuery): SearchHit[] {
  const rawTokensAll = query.text?.trim() ? tokenizeText(query.text) : [];
  const rawTokens = rawTokensAll.filter((t) => !QUERY_NOISE.has(t));
  const coreTokens = rawTokens.length > 0 ? rawTokens : rawTokensAll;

  const expanded: string[] = [];
  for (const t of coreTokens) {
    if (!expanded.includes(t)) expanded.push(t);
    for (const s of SYNONYMS[t] ?? []) {
      if (!expanded.includes(s)) expanded.push(s);
    }
  }

  // Build corpus TF / DF stats for real BM25 + TF-IDF cosine in browser
  const nDocs = Math.max(1, frames.length);
  const df = new Map<string, number>();
  const docTfs = new Map<number, Map<string, number>>();
  let totalLen = 0;

  for (const f of frames) {
    const tf = new Map<string, number>();
    for (const tok of f.tokens) tf.set(tok, (tf.get(tok) ?? 0) + 1);
    docTfs.set(f.frame_id, tf);
    totalLen += f.tokens.length;
    for (const tok of tf.keys()) df.set(tok, (df.get(tok) ?? 0) + 1);
  }
  const avgLen = totalLen / nDocs || 1;

  const minRank = query.min_severity && query.min_severity !== 'all' ? SEVERITY_RANK[query.min_severity] : null;
  const hits: SearchHit[] = [];

  for (const rec of frames) {
    if (query.category && query.category !== 'all' && !rec.categories.includes(query.category)) continue;
    if (query.zone_id && query.zone_id !== 'all' && rec.zone_id !== query.zone_id) continue;
    if (query.entity_id && query.entity_id !== 'all' && !rec.entity_ids.includes(query.entity_id)) continue;
    if (query.lighting_mode && query.lighting_mode !== 'all' && rec.lighting_mode !== query.lighting_mode) continue;
    if (minRank !== null) {
      const r = rec.max_severity ? SEVERITY_RANK[rec.max_severity] : -1;
      if (r < minRank) continue;
    }
    if (!inTimeWindow(rec.timestamp, query.time_from, query.time_to)) continue;

    if (expanded.length === 0) {
      hits.push({ frame: rec, total_score: 1, bm25_score: 0, vector_score: 0, metadata_boost: 1, matched_terms: [] });
      continue;
    }

    const dTf = docTfs.get(rec.frame_id)!;
    const dl = rec.tokens.length;
    // BM25 (k1=1.2, b=0.75) normalized to 0..1
    let bm25Raw = 0;
    const k1 = 1.2;
    const b = 0.75;
    for (const term of expanded) {
      const freq = dTf.get(term) ?? 0;
      if (!freq) continue;
      const docF = df.get(term) ?? 0;
      const idf = Math.log(1 + (nDocs - docF + 0.5) / (docF + 0.5));
      bm25Raw += idf * ((freq * (k1 + 1)) / (freq + k1 * (1 - b + b * (dl / avgLen))));
    }
    const bm25 = bm25Raw / (bm25Raw + 2.2);

    // TF-IDF cosine vector similarity
    const qTf = new Map<string, number>();
    for (const tok of expanded) qTf.set(tok, (qTf.get(tok) ?? 0) + 1);
    let dot = 0;
    let qNorm = 0;
    let dNorm = 0;
    const matched: string[] = [];

    for (const [tok, qc] of qTf.entries()) {
      const idf = Math.log((nDocs + 1) / ((df.get(tok) ?? 0) + 1)) + 1;
      const qw = qc * idf;
      qNorm += qw * qw;
      const dc = dTf.get(tok);
      if (dc) {
        const dw = dc * idf;
        dot += qw * dw;
        matched.push(tok);
      }
    }
    for (const [tok, dc] of dTf.entries()) {
      const idf = Math.log((nDocs + 1) / ((df.get(tok) ?? 0) + 1)) + 1;
      const dw = dc * idf;
      dNorm += dw * dw;
    }
    const vec = qNorm > 0 && dNorm > 0 ? dot / (Math.sqrt(qNorm) * Math.sqrt(dNorm)) : 0;

    let boost = 0;
    const lowerQ = query.text?.trim().toLowerCase() ?? '';
    if (lowerQ && rec.summary_text.toLowerCase().includes(lowerQ)) boost += 0.25;
    if (coreTokens.includes('midnight') && (rec.timestamp.startsWith('00:') || rec.time_policy === 'after_hours')) boost += 0.15;
    if (coreTokens.includes('suspicious') && (rec.max_severity === 'HIGH' || rec.max_severity === 'CRITICAL')) boost += 0.22;
    if (rec.alert_ids.length > 0 && coreTokens.some((t) => ['alert', 'suspicious', 'danger', 'emergency', 'threat'].includes(t))) boost += 0.12;
    if (rec.zone_id !== 'outside_perimeter' && rec.entity_ids.length > 0) boost += 0.14;

    if (bm25 === 0 && vec === 0 && boost < 0.15) continue;

    const total = 0.45 * bm25 + 0.4 * vec + 0.15 * Math.min(1, boost * 2);
    hits.push({
      frame: rec,
      total_score: Math.round(total * 10000) / 10000,
      bm25_score: Math.round(bm25 * 10000) / 10000,
      vector_score: Math.round(vec * 10000) / 10000,
      metadata_boost: Math.round(boost * 10000) / 10000,
      matched_terms: [...new Set(matched)].sort(),
    });
  }

  if (expanded.length > 0) {
    hits.sort((a, b) => b.total_score - a.total_score || a.frame.frame_id - b.frame.frame_id);
  } else {
    hits.sort((a, b) => a.frame.frame_id - b.frame.frame_id);
  }
  return hits.slice(0, query.limit ?? 50);
}
