"""Frame-by-frame Hybrid Index: SQLite FTS5 (BM25) + TF-IDF Cosine Vector + Metadata Filters.

Supports queries such as:
- "show all truck events"
- "blue Ford F150"
- "anything suspicious near the main gate after midnight"
- "low battery"
- time range ("00:00" to "00:15"), object category, zone, severity, min quality.
"""

from __future__ import annotations

import math
import re
import sqlite3
from collections import Counter
from dataclasses import dataclass, field
from typing import Any

from .models import FrameAnalysis, IndexedFrame, Severity
from .perception import tokenize_text
from .rules import SEVERITY_RANK

SYNONYMS: dict[str, list[str]] = {
    "truck": ["truck", "pickup", "f150", "silverado", "tacoma"],
    "pickup": ["pickup", "truck", "f150", "silverado", "tacoma"],
    "car": ["car", "sedan", "suv", "vehicle"],
    "vehicle": ["vehicle", "truck", "pickup", "van", "suv", "sedan", "car", "f150", "silverado", "tacoma"],
    "person": ["person", "individual", "suspect", "intruder", "worker", "courier", "guard", "accomplice", "hoodie", "jacket"],
    "people": ["person", "individual", "suspect", "intruder", "worker", "courier", "guard", "accomplice"],
    "intruder": ["intruder", "person", "suspect", "loitering", "climbing", "probing", "forced", "crowbar"],
    "suspicious": ["loitering", "crouching", "probing", "climbing", "tampering", "crowbar", "forced", "after", "midnight", "night", "headlights", "lights"],
    "midnight": ["00", "night", "after_hours", "loitering"],
    "fire": ["fire", "smoke", "plume", "flame", "hazard"],
    "smoke": ["smoke", "plume", "fire", "hazard"],
    "battery": ["battery", "rth", "critical", "power", "low"],
    "wind": ["wind", "gust", "stability"],
    "animal": ["animal", "dog", "raccoon", "wildlife"],
}


@dataclass
class SearchQuery:
    text: str = ""
    category: str | None = None
    zone_id: str | None = None
    min_severity: Severity | None = None
    entity_id: str | None = None
    time_from: str | None = None  # HH:MM or HH:MM:SS
    time_to: str | None = None
    lighting_mode: str | None = None
    limit: int = 50


@dataclass
class SearchHit:
    frame: IndexedFrame
    total_score: float
    bm25_score: float
    vector_score: float
    metadata_boost: float
    matched_terms: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "frame": self.frame.to_dict(),
            "total_score": round(self.total_score, 4),
            "bm25_score": round(self.bm25_score, 4),
            "vector_score": round(self.vector_score, 4),
            "metadata_boost": round(self.metadata_boost, 4),
            "matched_terms": self.matched_terms,
        }


def _time_to_minutes(ts: str | None) -> int | None:
    if not ts:
        return None
    parts = ts.strip().split(":")
    try:
        h = int(parts[0])
        m = int(parts[1]) if len(parts) > 1 else 0
        return h * 60 + m
    except ValueError:
        return None


def _in_time_window(ts: str, t_from: str | None, t_to: str | None) -> bool:
    cur = _time_to_minutes(ts)
    start = _time_to_minutes(t_from)
    end = _time_to_minutes(t_to)
    if cur is None:
        return True
    if start is None and end is None:
        return True
    if start is not None and end is not None:
        if start <= end:
            return start <= cur <= end
        # Wrap across midnight (e.g. 23:00 -> 02:00)
        return cur >= start or cur <= end
    if start is not None:
        return cur >= start
    return cur <= (end if end is not None else 1440)


def _expand_query_tokens(raw_tokens: list[str]) -> list[str]:
    expanded: list[str] = []
    for tok in raw_tokens:
        expanded.append(tok)
        for syn in SYNONYMS.get(tok, []):
            if syn not in expanded:
                expanded.append(syn)
    return expanded


def _strip_query_stopwords(tokens: list[str]) -> list[str]:
    noise = {"show", "all", "me", "find", "list", "get", "events", "event", "frames", "frame", "any", "anything", "near", "where", "when", "what", "happened", "were", "did"}
    filtered = [t for t in tokens if t not in noise]
    return filtered or tokens


class FrameIndex:
    """In-memory SQLite FTS5 + TF-IDF vector hybrid frame-by-frame index."""

    def __init__(self, db_path: str = ":memory:") -> None:
        self.db_path = db_path
        self._conn = sqlite3.connect(db_path)
        self._conn.row_factory = sqlite3.Row
        self._frames: dict[int, IndexedFrame] = {}
        self._doc_freqs: Counter[str] = Counter()
        self._doc_tfs: dict[int, Counter[str]] = {}
        self._init_schema()

    def _init_schema(self) -> None:
        cur = self._conn.cursor()
        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS frames_meta (
                frame_id INTEGER PRIMARY KEY,
                timestamp TEXT,
                elapsed_sec INTEGER,
                zone_id TEXT,
                zone_label TEXT,
                time_policy TEXT,
                lighting_mode TEXT,
                max_severity_rank INTEGER,
                combined_quality REAL
            )
            """
        )
        cur.execute(
            """
            CREATE VIRTUAL TABLE IF NOT EXISTS frames_fts USING fts5(
                frame_id UNINDEXED,
                searchable_text,
                tokenize = 'porter unicode61'
            )
            """
        )
        self._conn.commit()

    def reset(self) -> None:
        cur = self._conn.cursor()
        cur.execute("DELETE FROM frames_meta")
        cur.execute("DELETE FROM frames_fts")
        self._conn.commit()
        self._frames.clear()
        self._doc_freqs.clear()
        self._doc_tfs.clear()

    def add_frame(self, analysis: FrameAnalysis) -> IndexedFrame:
        categories = sorted({d.category for d in analysis.detections})
        object_labels = [d.label for d in analysis.detections]
        colors = sorted({d.color for d in analysis.detections if d.color})
        entity_ids = sorted(set(analysis.linked_entity_ids))
        alert_ids = [a.alert_id for a in analysis.alerts_triggered]
        max_sev: Severity | None = None
        if analysis.alerts_triggered:
            max_sev = max(analysis.alerts_triggered, key=lambda a: SEVERITY_RANK[a.severity]).severity

        summary_bits = [
            f"Frame {analysis.frame_id} ({analysis.timestamp[:5]})",
            f"Zone: {analysis.zone_label} [{analysis.time_policy}]",
            analysis.raw_description,
        ]
        if object_labels:
            summary_bits.append("Objects: " + ", ".join(object_labels))
        if alert_ids:
            summary_bits.append("Alerts: " + ", ".join(a.title for a in analysis.alerts_triggered))
        summary_text = " | ".join(summary_bits)

        lighting = analysis.telemetry.lighting_mode if analysis.telemetry is not None else "dusk"
        searchable = " ".join(
            [
                analysis.raw_description,
                analysis.zone_id.replace("_", " "),
                analysis.zone_label,
                analysis.time_policy.replace("_", " "),
                lighting.replace("_", " "),
                " ".join(categories),
                " ".join(object_labels),
                " ".join(colors),
                " ".join(d.action.replace("_", " ") for d in analysis.detections),
                " ".join(d.distinguisher or "" for d in analysis.detections),
                " ".join(a.title + " " + a.severity + " " + a.rule_id for a in analysis.alerts_triggered),
                " ".join(analysis.logs),
                analysis.timestamp[:2],
            ]
        )
        tokens = tokenize_text(searchable)
        # Augment token bag with normalized category aliases for vector recall
        for cat in categories:
            if cat not in tokens:
                tokens.append(cat)

        rec = IndexedFrame(
            frame_id=analysis.frame_id,
            timestamp=analysis.timestamp,
            elapsed_sec=analysis.elapsed_sec,
            zone_id=analysis.zone_id,
            zone_label=analysis.zone_label,
            time_policy=analysis.time_policy,
            raw_description=analysis.raw_description,
            summary_text=summary_text,
            categories=categories,
            object_labels=object_labels,
            colors=colors,
            entity_ids=entity_ids,
            alert_ids=alert_ids,
            max_severity=max_sev,
            combined_quality=analysis.quality.combined_quality,
            lighting_mode=lighting,  # type: ignore[arg-type]
            battery_pct=analysis.telemetry.battery_pct if analysis.telemetry is not None else -1.0,
            wind_mps=analysis.telemetry.wind_mps if analysis.telemetry is not None else -1.0,
            groundspeed_mps=analysis.telemetry.groundspeed_mps if analysis.telemetry is not None else -1.0,
            altitude_m=analysis.telemetry.altitude_m if analysis.telemetry is not None else -1.0,
            lat=analysis.telemetry.lat if analysis.telemetry is not None else 0.0,
            lon=analysis.telemetry.lon if analysis.telemetry is not None else 0.0,
            tokens=tokens,
        )

        self._frames[rec.frame_id] = rec
        tf = Counter(tokens)
        self._doc_tfs[rec.frame_id] = tf
        for tok in tf:
            self._doc_freqs[tok] += 1

        max_rank = SEVERITY_RANK[max_sev] if max_sev else -1
        cur = self._conn.cursor()
        cur.execute(
            """
            INSERT OR REPLACE INTO frames_meta
            (frame_id, timestamp, elapsed_sec, zone_id, zone_label, time_policy, lighting_mode, max_severity_rank, combined_quality)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                rec.frame_id,
                rec.timestamp,
                rec.elapsed_sec,
                rec.zone_id,
                rec.zone_label,
                rec.time_policy,
                rec.lighting_mode,
                max_rank,
                rec.combined_quality,
            ),
        )
        cur.execute("DELETE FROM frames_fts WHERE frame_id = ?", (rec.frame_id,))
        cur.execute(
            "INSERT INTO frames_fts (frame_id, searchable_text) VALUES (?, ?)",
            (rec.frame_id, searchable),
        )
        self._conn.commit()
        return rec

    def all_frames(self) -> list[IndexedFrame]:
        return [self._frames[k] for k in sorted(self._frames)]

    def _cosine_tfidf(self, query_tokens: list[str], frame_id: int) -> tuple[float, list[str]]:
        if not query_tokens or frame_id not in self._doc_tfs:
            return 0.0, []
        n_docs = max(1, len(self._frames))
        q_tf = Counter(query_tokens)
        d_tf = self._doc_tfs[frame_id]

        dot = 0.0
        q_norm = 0.0
        d_norm = 0.0
        matched: list[str] = []

        for tok, qc in q_tf.items():
            idf = math.log((n_docs + 1.0) / (self._doc_freqs.get(tok, 0) + 1.0)) + 1.0
            qw = qc * idf
            q_norm += qw * qw
            if tok in d_tf:
                dw = d_tf[tok] * idf
                dot += qw * dw
                matched.append(tok)

        for tok, dc in d_tf.items():
            idf = math.log((n_docs + 1.0) / (self._doc_freqs.get(tok, 0) + 1.0)) + 1.0
            dw = dc * idf
            d_norm += dw * dw

        if q_norm == 0.0 or d_norm == 0.0:
            return 0.0, matched
        return dot / (math.sqrt(q_norm) * math.sqrt(d_norm)), matched

    def _fts5_scores(self, query_tokens: list[str]) -> dict[int, float]:
        if not query_tokens:
            return {}
        safe_terms = [re.sub(r"[^a-z0-9]", "", t) for t in query_tokens]
        safe_terms = [t for t in safe_terms if len(t) > 1]
        if not safe_terms:
            return {}
        fts_expr = " OR ".join(f"{t}*" for t in safe_terms[:16])
        cur = self._conn.cursor()
        try:
            rows = cur.execute(
                "SELECT frame_id, bm25(frames_fts) AS rank FROM frames_fts WHERE frames_fts MATCH ? ORDER BY rank",
                (fts_expr,),
            ).fetchall()
        except sqlite3.OperationalError:
            return {}
        scores: dict[int, float] = {}
        for row in rows:
            # SQLite bm25 returns negative numbers (more negative = better match)
            raw_rank = abs(float(row["rank"]))
            scores[int(row["frame_id"])] = raw_rank / (raw_rank + 1.0)
        return scores

    def search(self, query: SearchQuery) -> list[SearchHit]:
        raw_q_tokens = _strip_query_stopwords(tokenize_text(query.text)) if query.text.strip() else []
        expanded_tokens = _expand_query_tokens(raw_q_tokens)
        bm25_map = self._fts5_scores(expanded_tokens) if expanded_tokens else {}

        min_rank = SEVERITY_RANK[query.min_severity] if query.min_severity else None
        hits: list[SearchHit] = []

        for fid, rec in self._frames.items():
            # Structured metadata filters
            if query.category and query.category != "all" and query.category not in rec.categories:
                continue
            if query.zone_id and query.zone_id != "all" and rec.zone_id != query.zone_id:
                continue
            if query.entity_id and query.entity_id != "all" and query.entity_id not in rec.entity_ids:
                continue
            if query.lighting_mode and query.lighting_mode != "all" and rec.lighting_mode != query.lighting_mode:
                continue
            if min_rank is not None:
                rec_rank = SEVERITY_RANK[rec.max_severity] if rec.max_severity else -1
                if rec_rank < min_rank:
                    continue
            if not _in_time_window(rec.timestamp, query.time_from, query.time_to):
                continue

            if not expanded_tokens:
                hits.append(SearchHit(frame=rec, total_score=1.0, bm25_score=0.0, vector_score=0.0, metadata_boost=1.0, matched_terms=[]))
                continue

            bm25 = bm25_map.get(fid, 0.0)
            vec, matched = self._cosine_tfidf(expanded_tokens, fid)
            boost = 0.0
            lower_desc = rec.summary_text.lower()
            if query.text.strip().lower() in lower_desc:
                boost += 0.25
            if "midnight" in raw_q_tokens and (rec.timestamp.startswith("00:") or rec.time_policy == "after_hours"):
                boost += 0.15
            if "suspicious" in raw_q_tokens and rec.max_severity in ("HIGH", "CRITICAL"):
                boost += 0.22
            if rec.alert_ids and any(t in raw_q_tokens for t in ("alert", "suspicious", "danger", "emergency", "threat")):
                boost += 0.12
            if rec.zone_id != "outside_perimeter" and rec.entity_ids:
                boost += 0.14

            # Require actual lexical or vector match when free text is provided
            if bm25 == 0.0 and vec == 0.0 and boost < 0.15:
                continue

            total = 0.45 * bm25 + 0.40 * vec + 0.15 * min(1.0, boost * 2.0)
            hits.append(
                SearchHit(
                    frame=rec,
                    total_score=total,
                    bm25_score=bm25,
                    vector_score=vec,
                    metadata_boost=boost,
                    matched_terms=sorted(set(matched)),
                )
            )

        if expanded_tokens:
            hits.sort(key=lambda h: (h.total_score, -h.frame.frame_id), reverse=True)
        else:
            hits.sort(key=lambda h: h.frame.frame_id)
        return hits[: query.limit]

    def close(self) -> None:
        self._conn.close()
