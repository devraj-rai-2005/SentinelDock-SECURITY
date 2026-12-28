/**
 * Optional client-side Gemini Vision adapter.
 * API keys are kept strictly in React memory for the session (never persisted to localStorage or sent to any backend).
 */
export async function captionFrameWithGemini(
  apiKey: string,
  dataUrl: string,
  telemetryHint: string,
  model = 'gemini-2.5-flash'
): Promise<{ description: string; confidence: number }> {
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) throw new Error('Invalid image data URL.');
  const [, mimeType, b64] = match;

  const prompt =
    'You are an aerial drone security vision sensor. Describe this single frame concisely in one factual sentence ' +
    '(naming colors, vehicle make/model if visible, people clothing/actions, hazards like smoke/fire, and avoid guessing beyond pixels). ' +
    `Flight context: ${telemetryHint}. ` +
    'Respond with strict JSON: {"description": "...", "confidence": 0.0-1.0}.';

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey.trim())}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            parts: [{ text: prompt }, { inline_data: { mime_type: mimeType, data: b64 } }],
          },
        ],
        generationConfig: { responseMimeType: 'application/json', temperature: 0.1 },
      }),
    }
  );

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Gemini API HTTP ${res.status}: ${errText.slice(0, 180)}`);
  }

  const json = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const text = json.candidates?.[0]?.content?.parts?.[0]?.text ?? '{}';
  const parsed = JSON.parse(text) as { description?: string; confidence?: number };
  return {
    description: parsed.description ?? 'Unclassified scene observed.',
    confidence: typeof parsed.confidence === 'number' ? Math.max(0.1, Math.min(1, parsed.confidence)) : 0.85,
  };
}

/**
 * Extracts evenly spaced JPEG data-URL frames from a user-selected local video file via HTML5 Canvas.
 */
export async function extractFramesFromVideoFile(
  file: File,
  maxFrames = 6
): Promise<Array<{ index: number; sec: number; dataUrl: string }>> {
  const url = URL.createObjectURL(file);
  try {
    const video = document.createElement('video');
    video.src = url;
    video.muted = true;
    video.playsInline = true;
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error('Could not decode video file. Try MP4/WebM.'));
    });

    const duration = Math.max(0.5, video.duration || 1);
    const count = Math.max(1, Math.min(maxFrames, Math.ceil(duration)));
    const canvas = document.createElement('canvas');
    const targetW = 640;
    const scale = targetW / (video.videoWidth || 640);
    canvas.width = targetW;
    canvas.height = Math.round((video.videoHeight || 360) * scale);
    const ctx = canvas.getContext('2d')!;

    const out: Array<{ index: number; sec: number; dataUrl: string }> = [];
    for (let i = 0; i < count; i++) {
      const sec = count === 1 ? 0 : (i / (count - 1)) * Math.max(0, duration - 0.1);
      video.currentTime = sec;
      await new Promise<void>((resolve) => {
        video.onseeked = () => resolve();
      });
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      out.push({
        index: i + 1,
        sec: Math.round(sec),
        dataUrl: canvas.toDataURL('image/jpeg', 0.82),
      });
    }
    return out;
  } finally {
    URL.revokeObjectURL(url);
  }
}
