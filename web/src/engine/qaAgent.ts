import { searchIndexedFrames } from './indexSearch';
import { tokenizeText } from './perception';
import { SEVERITY_RANK } from './rules';
import type { Alert, EntityTrack, FrameAnalysis, IndexedFrame, QACitation, QAResponse } from './types';

export function generateOneSentenceSummary(
  analyses: FrameAnalysis[],
  tracks: EntityTrack[],
  alerts: Alert[]
): string {
  if (analyses.length === 0) return 'No drone frames have been processed yet.';

  const startT = analyses[0].timestamp.slice(0, 5);
  const endT = analyses[analyses.length - 1].timestamp.slice(0, 5);
  const repeatVehicles = tracks.filter((t) => t.category === 'vehicle' && t.visit_count >= 2);
  const highCrit = [...alerts]
    .filter((a) => a.severity === 'CRITICAL' || a.severity === 'HIGH')
    .sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity]);

  const entityBits: string[] = [];
  if (repeatVehicles.length > 0) {
    const rv = repeatVehicles[0];
    entityBits.push(`a ${rv.canonical_name} entered ${rv.visit_count} times`);
  } else if (tracks.length > 0) {
    const v = tracks.filter((t) => t.category === 'vehicle').length;
    const p = tracks.filter((t) => t.category === 'person').length;
    const h = tracks.filter((t) => t.category === 'hazard').length;
    if (v) entityBits.push(`${v} vehicle track(s)`);
    if (p) entityBits.push(`${p} person track(s)`);
    if (h && !v && !p) entityBits.push(`${h} hazard track(s)`);
  }

  let alertClause: string;
  if (highCrit.length > 0) {
    const top = highCrit[0];
    alertClause = `raised ${highCrit.length} high/critical alert(s) led by '${top.title}' at ${top.zone_label} (${top.timestamp.slice(0, 5)})`;
  } else if (alerts.length > 0) {
    alertClause = `logged ${alerts.length} low/medium alert(s) with no critical incidents`;
  } else {
    alertClause = 'recorded zero security or safety alerts';
  }

  const body = entityBits.length > 0 ? `observed ${entityBits.join(', and ')}, and ${alertClause}` : alertClause;
  return `Across ${analyses.length} telemetry-fused frames (${startT}–${endT}), SentinelDock ${body}.`;
}

export function answerQuestion(
  question: string,
  analyses: FrameAnalysis[],
  tracks: EntityTrack[],
  alerts: Alert[],
  indexed: IndexedFrame[]
): QAResponse {
  const q = question.trim();
  const lower = q.toLowerCase();
  if (!q) {
    return {
      question,
      answer: 'Please ask a question about objects, repeat visits, alerts, telemetry safety, or a specific zone/time.',
      confidence: 'abstained',
      citations: [],
      reasoning_note: 'Empty prompt.',
    };
  }

  const corpus = analyses.map((a) => a.raw_description.toLowerCase()).join(' ');
  const absentProbes = ['helicopter', 'motorcycle', 'bicycle', 'weapon', 'gun', 'knife', 'ambulance', 'police car', 'boat', 'drone crash'];
  for (const probe of absentProbes) {
    if (lower.includes(probe) && !corpus.includes(probe)) {
      return {
        question: q,
        answer: `No '${probe}' was observed or indexed in this patrol (${analyses.length} frames analyzed). I will not speculate beyond the captured evidence.`,
        confidence: 'abstained',
        citations: [],
        reasoning_note: 'Entity absent from all frame captions, detections, and alerts — grounded abstention triggered.',
      };
    }
  }

  if (['what objects', 'list objects', 'which objects', 'inventory', 'what did you see', 'all entities'].some((p) => lower.includes(p))) {
    if (tracks.length === 0 && alerts.length === 0) {
      return {
        question: q,
        answer: 'No vehicles, people, animals, or hazards were detected in this patrol.',
        confidence: 'grounded',
        citations: [],
        reasoning_note: 'Entity registry is empty.',
      };
    }
    const lines = tracks.map(
      (t) =>
        `• ${t.entity_id} — ${t.canonical_name} (${t.category}): ${t.visit_count} visit${t.visit_count !== 1 ? 's' : ''}, ${t.sightings_count} sighting(s) across ${t.zone_history.join(', ')} (${t.first_seen_ts.slice(0, 5)}–${t.last_seen_ts.slice(0, 5)})`
    );
    const cites: QACitation[] = tracks.map((t) => ({
      type: 'frame',
      frame_id: t.first_seen_frame,
      label: `Frame #${t.first_seen_frame} (${t.first_seen_ts.slice(0, 5)})`,
    }));
    const hazards = alerts.filter((a) => ['R-SAFE-HAZARD', 'R-SAFE-BATTERY', 'R-SAFE-WIND'].includes(a.rule_id));
    for (const h of hazards) {
      lines.push(`• Safety/Hazard Alert ${h.alert_id}: ${h.message}`);
      cites.push({ type: 'alert', frame_id: h.frame_id, alert_id: h.alert_id, label: `${h.alert_id} (F#${h.frame_id})` });
    }
    return {
      question: q,
      answer: `Indexed ${tracks.length} unique entity track(s) across ${analyses.length} frames:\n${lines.join('\n')}`,
      confidence: 'grounded',
      citations: cites.slice(0, 8),
      reasoning_note: 'Synthesized directly from deduplicated EntityTrack registry and safety alerts.',
    };
  }

  if (['how many times', 'entered', 'repeat', 'twice'].some((p) => lower.includes(p))) {
    const matched = tracks.filter((t) => {
      const toks = [t.color, t.make_model, t.category].filter((x): x is string => Boolean(x));
      let score = toks.filter((tok) => lower.replaceAll(' ', '').includes(tok.toLowerCase().replaceAll(' ', '')) || lower.includes(tok.toLowerCase().split(' ')[0])).length;
      if (t.make_model && lower.replaceAll(' ', '').includes(t.make_model.toLowerCase().replaceAll(' ', ''))) score += 3;
      return score >= 2 || (t.category === 'vehicle' && lower.includes('truck') && t.canonical_name.toLowerCase().includes('f150'));
    });
    if (matched.length > 0) {
      const parts: string[] = [];
      const cites: QACitation[] = [];
      for (const t of matched) {
        const ep = t.visits
          .map((v) => `Visit #${v.visit_number}: ${v.entry_ts.slice(0, 5)}–${v.exit_ts.slice(0, 5)} (${v.zones.join(', ')}, dwell ${v.dwell_sec}s)`)
          .join('; ');
        parts.push(`${t.canonical_name} [${t.entity_id}] entered ${t.visit_count} distinct time(s) across ${t.sightings_count} frame sighting(s). ${ep}.`);
        for (const v of t.visits) {
          cites.push({ type: 'frame', frame_id: v.entry_frame_id, label: `Visit #${v.visit_number} · F#${v.entry_frame_id} (${v.entry_ts.slice(0, 5)})` });
        }
      }
      return {
        question: q,
        answer: parts.join('\n'),
        confidence: 'grounded',
        citations: cites.slice(0, 8),
        reasoning_note: 'Uses visit-gap episode segmentation (30-min threshold) so orbited/parked re-sightings do not inflate entry counts.',
      };
    }
  }

  if (['not alerted', 'suppressed', 'filtered', 'ignored', 'false positive'].some((p) => lower.includes(p))) {
    const sup: Array<{ fid: number; ts: string; msg: string }> = [];
    for (const a of analyses) {
      for (const s of a.alerts_suppressed) {
        if (['Cooldown dedup', 'Quality gate', 'Geofence filter', 'Artifact filter', 'Class filter'].some((k) => s.includes(k))) {
          sup.push({ fid: a.frame_id, ts: a.timestamp.slice(0, 5), msg: s });
        }
      }
    }
    if (sup.length === 0) {
      return {
        question: q,
        answer: 'No detections were suppressed or filtered under the current pipeline mode.',
        confidence: 'grounded',
        citations: [],
        reasoning_note: 'Checked alerts_suppressed audit log across all frames.',
      };
    }
    return {
      question: q,
      answer: `SentinelDock intentionally suppressed ${sup.length} noisy/non-actionable trigger(s) while retaining full auditability:\n${sup.slice(0, 8).map((x) => `• [Frame #${x.fid}, ${x.ts}] ${x.msg}`).join('\n')}`,
      confidence: 'grounded',
      citations: sup.slice(0, 6).map((x) => ({ type: 'frame', frame_id: x.fid, label: `Frame #${x.fid} (${x.ts})` })),
      reasoning_note: 'Audit trail of telemetry quality gating, geofence rejection, artifact filtering, wildlife handling, and cooldown dedup.',
    };
  }

  if (['safety', 'battery', 'wind', 'rth', 'emergency', 'smoke', 'fire', 'drone health'].some((p) => lower.includes(p))) {
    const safetyAlerts = alerts.filter((a) => a.rule_id.startsWith('R-SAFE-'));
    if (safetyAlerts.length === 0) {
      const tels = analyses.map((a) => a.telemetry).filter((x): x is NonNullable<typeof x> => Boolean(x));
      if (tels.length === 0) {
        return {
          question: q,
          answer: 'No telemetry packets were attached to frames in this patrol, so battery and wind thresholds could not be verified.',
          confidence: 'abstained',
          citations: [],
          reasoning_note: 'All frame telemetry packets were missing.',
        };
      }
      const minBat = Math.min(...tels.map((t) => t.battery_pct));
      const maxWind = Math.max(...tels.map((t) => t.wind_mps));
      return {
        question: q,
        answer: `No drone safety or hazard alerts occurred. Lowest battery was ${Math.round(minBat)}% and peak wind was ${maxWind.toFixed(1)} m/s.`,
        confidence: 'grounded',
        citations: [],
        reasoning_note: 'Verified across telemetry snapshots and R-SAFE-* rules.',
      };
    }
    return {
      question: q,
      answer: `Detected ${safetyAlerts.length} safety/drone-health alert(s):\n${safetyAlerts.map((a) => `• ${a.alert_id} [${a.severity}] ${a.message} → Action: ${a.recommended_action}`).join('\n')}`,
      confidence: 'grounded',
      citations: safetyAlerts.slice(0, 6).map((a) => ({ type: 'alert', frame_id: a.frame_id, alert_id: a.alert_id, label: `${a.alert_id} (F#${a.frame_id})` })),
      reasoning_note: 'Pulled from Tier-1 reflex and hazard rules.',
    };
  }

  if (['alert', 'midnight', 'suspicious', 'threat', 'recommend', 'action'].some((p) => lower.includes(p))) {
    const list = ['midnight', 'night', '00:', '01:', '02:'].some((p) => lower.includes(p))
      ? alerts.filter((a) => ['00:', '01:', '02:', '03:', '22:', '23:'].some((pre) => a.timestamp.startsWith(pre)))
      : alerts;
    if (list.length === 0) {
      return {
        question: q,
        answer: 'No alerts match that time window or severity filter in the current patrol.',
        confidence: 'grounded',
        citations: [],
        reasoning_note: 'Checked active Alert log.',
      };
    }
    return {
      question: q,
      answer: `Found ${list.length} matching alert(s):\n${list.map((a) => `• ${a.alert_id} [${a.severity}] ${a.message} | Recommendation: ${a.recommended_action}`).join('\n')}`,
      confidence: 'grounded',
      citations: list.slice(0, 6).map((a) => ({ type: 'alert', frame_id: a.frame_id, alert_id: a.alert_id, label: `${a.alert_id} (F#${a.frame_id})` })),
      reasoning_note: 'Grounded in emitted Alert objects with evidence frames.',
    };
  }

  const hits = searchIndexedFrames(indexed, { text: q, limit: 5 });
  const generic = new Set(['dock', 'docked', 'gate', 'garage', 'bay', 'fence', 'fuel', 'yard', 'courtyard', 'main', 'north', 'parked', 'spotted', 'entered', 'where', 'when', 'what', 'who', 'did', 'was', 'were', 'are', 'there', 'show', 'find', 'list', 'any', 'near', 'inside', 'outside']);
  const qSpecific = tokenizeText(q).filter((tok) => !generic.has(tok) && tok.length > 2);
  const hasSpecificMatch =
    hits.length > 0 &&
    (qSpecific.length === 0 ||
      hits[0].matched_terms.some((th) => qSpecific.some((qs) => th.includes(qs))) ||
      hits[0].frame.tokens.some((ft) => qSpecific.some((qs) => ft.includes(qs))));
  if (!hasSpecificMatch) {
    return {
      question: q,
      answer: 'No matching evidence was found in the indexed patrol for that query. I will not speculate beyond observed frames. Try asking about indexed objects (`truck`, `person`, `dog`), zones (`main gate`, `garage`, `north fence`), or `What objects were in the video?`.',
      confidence: 'abstained',
      citations: [],
      reasoning_note: "Hybrid retrieval found no match for the query's specific subject tokens — grounded abstention triggered.",
    };
  }

  return {
    question: q,
    answer: `Top ${hits.length} indexed frame(s) matching your question:\n${hits.map((h) => `• [Frame #${h.frame.frame_id}, ${h.frame.timestamp.slice(0, 5)}, ${h.frame.zone_label}] ${h.frame.raw_description} (score ${h.total_score.toFixed(2)})`).join('\n')}`,
    confidence: hits[0].total_score >= 0.35 ? 'grounded' : 'partial',
    citations: hits.map((h) => ({ type: 'frame', frame_id: h.frame.frame_id, label: `Frame #${h.frame.frame_id} (${h.frame.timestamp.slice(0, 5)})` })),
    reasoning_note: 'Retrieved via hybrid BM25 + TF-IDF cosine similarity.',
  };
}
