import { Film, KeyRound, PlusCircle, Sparkles, Upload } from 'lucide-react';
import { useState } from 'react';
import { captionFrameWithGemini, extractFramesFromVideoFile } from '../engine/geminiLive';
import type { DockState, FrameInput, LightingMode } from '../engine/types';
import { PROPERTY_ZONES, ZONE_MAP } from '../engine/zones';

interface LiveInjectTabProps {
  nextFrameId: number;
  lastElapsedSec: number;
  scenarioId: string;
  onInjectFrames: (frames: FrameInput[], jumpToLast?: boolean) => void;
}

const PRESETS = [
  {
    label: 'Midnight Gate Loiter',
    desc: 'Person in dark hoodie loitering at main gate.',
    zone: 'main_gate',
    ts: '00:22:00',
    lighting: 'night_ir' as LightingMode,
    speed: 1.5,
    wind: 4.5,
    bat: 52,
    alt: 22,
  },
  {
    label: 'Motion-Blur Ghost (FP Trap)',
    desc: 'Ambiguous blurry silhouette near north fence.',
    zone: 'north_fence',
    ts: '23:10:00',
    lighting: 'night_ir' as LightingMode,
    speed: 14.5,
    wind: 11.2,
    bat: 64,
    alt: 58,
  },
  {
    label: 'Smoke Near Fuel Tanks',
    desc: 'Confirmed thick smoke plume rising near fuel storage.',
    zone: 'fuel_storage',
    ts: '15:40:00',
    lighting: 'day' as LightingMode,
    speed: 2.0,
    wind: 8.5,
    bat: 71,
    alt: 25,
  },
  {
    label: 'Blue F150 Re-Entry',
    desc: 'Blue Ford F150 entering at main gate.',
    zone: 'main_gate',
    ts: '14:30:00',
    lighting: 'day' as LightingMode,
    speed: 2.0,
    wind: 4.0,
    bat: 75,
    alt: 23,
  },
  {
    label: 'Low Battery Emergency',
    desc: 'Central courtyard unoccupied; routine patrol check.',
    zone: 'courtyard',
    ts: '01:05:00',
    lighting: 'night_ir' as LightingMode,
    speed: 3.0,
    wind: 6.0,
    bat: 16,
    alt: 28,
  },
];

export function LiveInjectTab({ nextFrameId, lastElapsedSec, scenarioId, onInjectFrames }: LiveInjectTabProps) {
  const [desc, setDesc] = useState('White van idling at fuel storage with headlights off.');
  const [zoneId, setZoneId] = useState('fuel_storage');
  const [timestamp, setTimestamp] = useState('00:18:00');
  const [lighting, setLighting] = useState<LightingMode>('night_ir');
  const [dockState, setDockState] = useState<DockState>('patrol');
  const [altitude, setAltitude] = useState(24);
  const [speed, setSpeed] = useState(2.2);
  const [wind, setWind] = useState(4.5);
  const [battery, setBattery] = useState(62);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Real Video / Image upload + optional BYO Gemini key (session memory only)
  const [apiKey, setApiKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [videoStatus, setVideoStatus] = useState<string | null>(null);
  const [extracted, setExtracted] = useState<Array<{ index: number; sec: number; dataUrl: string; caption: string; conf: number }>>([]);

  const handleInject = (e: React.FormEvent) => {
    e.preventDefault();
    if (!desc.trim()) return;
    const z = ZONE_MAP[zoneId] ?? PROPERTY_ZONES[0];
    const frame: FrameInput = {
      frame_id: nextFrameId,
      timestamp: timestamp.length === 5 ? `${timestamp}:00` : timestamp,
      raw_description: desc.trim(),
      scenario_id: scenarioId,
      note: 'Injected live via dashboard',
      telemetry: {
        timestamp: timestamp.length === 5 ? `${timestamp}:00` : timestamp,
        elapsed_sec: lastElapsedSec + 2400, // default gap enables quick repeat-visit testing
        lat: z.center_lat,
        lon: z.center_lon,
        altitude_m: altitude,
        yaw_deg: 110,
        gimbal_pitch_deg: altitude > 50 ? -15 : -45,
        groundspeed_mps: speed,
        wind_mps: wind,
        battery_pct: battery,
        lighting_mode: lighting,
        dock_state: dockState,
      },
    };
    onInjectFrames([frame], true);
    setStatusMsg(`Injected Frame #${nextFrameId} (${z.label}, ${timestamp.slice(0, 5)}). Switched to Operations view.`);
  };

  const handleFileChange = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setVideoStatus('Processing media locally in browser...');
    try {
      let items: Array<{ index: number; sec: number; dataUrl: string; caption: string; conf: number }> = [];
      if (file.type.startsWith('video/')) {
        const frames = await extractFramesFromVideoFile(file, 4);
        items = frames.map((f) => ({
          ...f,
          caption: `Uploaded video frame ${f.index} at +${f.sec}s near ${ZONE_MAP[zoneId]?.label ?? 'main gate'}.`,
          conf: 0.9,
        }));
      } else if (file.type.startsWith('image/')) {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const r = new FileReader();
          r.onload = () => resolve(String(r.result));
          r.onerror = () => reject(new Error('Failed to read image.'));
          r.readAsDataURL(file);
        });
        items = [
          {
            index: 1,
            sec: 0,
            dataUrl,
            caption: `Uploaded aerial image near ${ZONE_MAP[zoneId]?.label ?? 'main gate'}.`,
            conf: 0.9,
          },
        ];
      } else {
        throw new Error('Please upload an MP4/WebM video or PNG/JPG image.');
      }

      if (apiKey.trim()) {
        setVideoStatus(`Extracted ${items.length} frame(s). Calling Gemini Vision API...`);
        for (const item of items) {
          const hint = `zone=${ZONE_MAP[zoneId]?.label}, alt=${altitude}m, lighting=${lighting}`;
          const res = await captionFrameWithGemini(apiKey, item.dataUrl, hint);
          item.caption = res.description;
          item.conf = res.confidence;
        }
        setVideoStatus(`Captioned ${items.length} frame(s) with Gemini Vision. Review below and ingest into SentinelDock.`);
      } else {
        setVideoStatus(`Extracted ${items.length} frame(s) locally (no API key provided). Edit captions below or add a Gemini key for auto-captioning.`);
      }
      setExtracted(items);
    } catch (err) {
      setVideoStatus(err instanceof Error ? err.message : 'Media processing failed.');
    } finally {
      setBusy(false);
    }
  };

  const ingestExtracted = () => {
    if (extracted.length === 0) return;
    const z = ZONE_MAP[zoneId] ?? PROPERTY_ZONES[0];
    const frames: FrameInput[] = extracted.map((item, i) => ({
      frame_id: nextFrameId + i,
      timestamp: `14:${String(Math.min(59, i * 2)).padStart(2, '0')}:00`,
      raw_description: item.caption,
      scenario_id: scenarioId,
      vlm_confidence: item.conf,
      image_data_url: item.dataUrl,
      note: apiKey.trim() ? 'Live Gemini VLM captioned frame' : 'Uploaded local video/image frame',
      telemetry: {
        timestamp: `14:${String(Math.min(59, i * 2)).padStart(2, '0')}:00`,
        elapsed_sec: lastElapsedSec + 180 + i * 60,
        lat: z.center_lat,
        lon: z.center_lon,
        altitude_m: altitude,
        yaw_deg: 90,
        gimbal_pitch_deg: -45,
        groundspeed_mps: speed,
        wind_mps: wind,
        battery_pct: Math.max(15, battery - i),
        lighting_mode: lighting,
        dock_state: dockState,
      },
    }));
    onInjectFrames(frames, true);
    setExtracted([]);
  };

  return (
    <div className="two-col">
      {/* Left: Dynamic Event & Telemetry Injector */}
      <section className="panel-card" aria-label="Dynamic frame injector">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">
              <PlusCircle size={16} aria-hidden="true" />
              <span>Live Frame &amp; Telemetry Injector</span>
            </h2>
            <p className="panel-subtitle">
              Push dynamic events directly into the running agent pipeline to test rules, gating, and re-ID live
            </p>
          </div>
          <span className="chip mono">Next: F#{nextFrameId}</span>
        </div>

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 14 }}>
          {PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              className="chip btn"
              onClick={() => {
                setDesc(p.desc);
                setZoneId(p.zone);
                setTimestamp(p.ts);
                setLighting(p.lighting);
                setSpeed(p.speed);
                setWind(p.wind);
                setBattery(p.bat);
                setAltitude(p.alt);
              }}
            >
              {p.label}
            </button>
          ))}
        </div>

        <form onSubmit={handleInject} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div>
            <label className="field-label" htmlFor="inj-desc">Frame Description (Simulated or VLM Caption)</label>
            <textarea
              id="inj-desc"
              className="input-area"
              rows={2}
              value={desc}
              onChange={(e) => setDesc(e.target.value)}
              required
            />
          </div>

          <div className="form-grid">
            <div>
              <label className="field-label" htmlFor="inj-zone">GPS Zone Preset</label>
              <select id="inj-zone" className="input-select" value={zoneId} onChange={(e) => setZoneId(e.target.value)}>
                {PROPERTY_ZONES.map((z) => (
                  <option key={z.zone_id} value={z.zone_id}>
                    {z.label} ({z.security_level})
                  </option>
                ))}
                <option value="outside_perimeter">Outside Perimeter (Public Road)</option>
              </select>
            </div>
            <div>
              <label className="field-label" htmlFor="inj-time">Local Clock (HH:MM:SS)</label>
              <input id="inj-time" className="input-text mono" value={timestamp} onChange={(e) => setTimestamp(e.target.value)} />
            </div>
            <div>
              <label className="field-label" htmlFor="inj-light">Lighting Mode</label>
              <select id="inj-light" className="input-select" value={lighting} onChange={(e) => setLighting(e.target.value as LightingMode)}>
                <option value="day">Day</option>
                <option value="dusk">Dusk</option>
                <option value="night_ir">Night IR</option>
              </select>
            </div>
            <div>
              <label className="field-label" htmlFor="inj-dock">Dock State</label>
              <select id="inj-dock" className="input-select" value={dockState} onChange={(e) => setDockState(e.target.value as DockState)}>
                <option value="patrol">Patrol</option>
                <option value="takeoff">Takeoff</option>
                <option value="rth">RTH</option>
                <option value="docked">Docked</option>
              </select>
            </div>
          </div>

          <div className="form-grid">
            <div>
              <label className="field-label" htmlFor="inj-alt">Altitude: <span className="mono">{altitude} m</span></label>
              <input id="inj-alt" type="range" min={0} max={90} value={altitude} onChange={(e) => setAltitude(Number(e.target.value))} style={{ width: '100%' }} />
            </div>
            <div>
              <label className="field-label" htmlFor="inj-spd">Groundspeed: <span className="mono">{speed.toFixed(1)} m/s</span></label>
              <input id="inj-spd" type="range" min={0} max={18} step={0.5} value={speed} onChange={(e) => setSpeed(Number(e.target.value))} style={{ width: '100%' }} />
            </div>
            <div>
              <label className="field-label" htmlFor="inj-wnd">Wind: <span className="mono">{wind.toFixed(1)} m/s</span></label>
              <input id="inj-wnd" type="range" min={0} max={20} step={0.5} value={wind} onChange={(e) => setWind(Number(e.target.value))} style={{ width: '100%' }} />
            </div>
            <div>
              <label className="field-label" htmlFor="inj-bat">Battery: <span className="mono">{battery}%</span></label>
              <input id="inj-bat" type="range" min={5} max={100} value={battery} onChange={(e) => setBattery(Number(e.target.value))} style={{ width: '100%' }} />
            </div>
          </div>

          <button type="submit" className="icon-btn primary" style={{ alignSelf: 'flex-start', padding: '0 18px', height: 38 }}>
            <PlusCircle size={15} aria-hidden="true" />
            <span>Analyze, Index &amp; Inject Frame #{nextFrameId}</span>
          </button>
          {statusMsg && <div className="muted" style={{ fontSize: '0.8rem' }}>{statusMsg}</div>}
        </form>
      </section>

      {/* Right: Real Video / Image Frame Extractor + Optional Gemini Vision */}
      <section className="panel-card" aria-label="Real video upload and Gemini Vision analyzer">
        <div className="panel-header">
          <div>
            <h2 className="panel-title">
              <Film size={16} aria-hidden="true" />
              <span>Real Video / Image Ingestion (Optional VLM)</span>
            </h2>
            <p className="panel-subtitle">
              Extracts real keyframes in-browser via HTML5 Canvas. Optionally connects directly to Gemini Flash Vision (BYO key).
            </p>
          </div>
        </div>

        <div style={{ marginBottom: 12 }}>
          <label className="field-label" htmlFor="gemini-key">
            <KeyRound size={12} style={{ marginRight: 4 }} aria-hidden="true" />
            Optional Gemini API Key (memory-only, never stored or proxied)
          </label>
          <input
            id="gemini-key"
            type="password"
            className="input-text mono"
            placeholder="AIza... (leave empty for local manual-caption mode)"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            autoComplete="off"
          />
        </div>

        <label
          htmlFor="media-upload"
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
            padding: '24px 16px',
            borderRadius: 'var(--radius-md)',
            border: '2px dashed var(--border-strong)',
            background: 'var(--bg-subtle)',
            cursor: busy ? 'wait' : 'pointer',
            textAlign: 'center',
            fontSize: '0.85rem',
          }}
        >
          <Upload size={22} aria-hidden="true" />
          <strong>{busy ? 'Processing...' : 'Select an aerial MP4/WebM video or PNG/JPG image'}</strong>
          <span className="muted" style={{ fontSize: '0.77rem' }}>
            Frames stay local unless you provide a Gemini key above
          </span>
          <input
            id="media-upload"
            type="file"
            accept="video/*,image/*"
            disabled={busy}
            className="sr-only"
            onChange={(e) => void handleFileChange(e.target.files?.[0])}
          />
        </label>

        {videoStatus && (
          <div style={{ marginTop: 10, padding: '8px 10px', borderRadius: 'var(--radius-sm)', background: 'var(--brand-soft)', fontSize: '0.8rem' }}>
            {videoStatus}
          </div>
        )}

        {extracted.length > 0 && (
          <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
            {extracted.map((item, idx) => (
              <div
                key={item.index}
                style={{
                  display: 'grid',
                  gridTemplateColumns: '112px 1fr',
                  gap: 10,
                  padding: 8,
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-subtle)',
                  background: 'var(--bg-subtle)',
                }}
              >
                <img
                  src={item.dataUrl}
                  alt={`Extracted frame ${item.index}`}
                  style={{ width: 112, height: 64, objectFit: 'cover', borderRadius: 6 }}
                />
                <div>
                  <div className="mono muted" style={{ fontSize: '0.7rem', marginBottom: 4 }}>
                    Frame {item.index} · +{item.sec}s · conf {Math.round(item.conf * 100)}%
                  </div>
                  <input
                    type="text"
                    className="input-text"
                    style={{ fontSize: '0.8rem', padding: '6px 8px' }}
                    value={item.caption}
                    onChange={(e) => {
                      const next = [...extracted];
                      next[idx] = { ...item, caption: e.target.value };
                      setExtracted(next);
                    }}
                  />
                </div>
              </div>
            ))}
            <button type="button" className="icon-btn primary" style={{ alignSelf: 'flex-start' }} onClick={ingestExtracted}>
              <Sparkles size={14} aria-hidden="true" />
              <span>Ingest {extracted.length} Frame(s) into Pipeline</span>
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
