"""Pluggable VLM perception adapter interface (supports optional Gemini Vision API)."""

from __future__ import annotations

import base64
import json
import os
import urllib.request
from typing import Protocol


class VisionCaptioner(Protocol):
    """Contract for plugging any real VLM (Gemini, GPT-4o, Qwen-VL, BLIP-2) into SentinelDock."""

    def caption_frame(self, image_bytes: bytes, mime_type: str, telemetry_hint: str) -> dict[str, object]:
        ...


class GeminiFlashCaptioner:
    """Zero-dependency REST adapter calling Gemini Vision when GEMINI_API_KEY is configured."""

    def __init__(self, api_key: str | None = None, model: str = "gemini-2.5-flash") -> None:
        self.api_key = api_key or os.environ.get("GEMINI_API_KEY", "")
        self.model = model

    def caption_frame(self, image_bytes: bytes, mime_type: str, telemetry_hint: str) -> dict[str, object]:
        if not self.api_key:
            raise RuntimeError("GEMINI_API_KEY not set; using simulated perception adapter.")

        b64 = base64.b64encode(image_bytes).decode("ascii")
        prompt = (
            "You are an aerial drone security vision sensor. Describe this single frame concisely "
            "(one factual sentence naming colors, vehicle make/model if visible, people clothing/actions, "
            "hazards like smoke/fire, and avoid guessing beyond pixels). "
            f"Flight context: {telemetry_hint}. "
            'Return strict JSON: {"description": "...", "confidence": 0.0-1.0}.'
        )
        payload = {
            "contents": [
                {
                    "parts": [
                        {"text": prompt},
                        {"inline_data": {"mime_type": mime_type, "data": b64}},
                    ]
                }
            ],
            "generationConfig": {"responseMimeType": "application/json", "temperature": 0.1},
        }
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{self.model}:generateContent?key={self.api_key}"
        req = urllib.request.Request(
            url,
            data=json.dumps(payload).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=20) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        text = data["candidates"][0]["content"]["parts"][0]["text"]
        return json.loads(text)
