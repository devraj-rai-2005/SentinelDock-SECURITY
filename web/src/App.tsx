import {
  Activity,
  FlaskConical,
  Layers,
  MessageSquare,
  Moon,
  PlusCircle,
  Radio,
  Search,
  Sun,
  Users,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import rawData from './data/engineData.json';
import { runAgentPipeline } from './engine/pipeline';
import type { AblationMode, EngineDataBundle, FrameInput } from './engine/types';
import { AnalystQATab } from './components/AnalystQATab';
import { ArchitectureTab } from './components/ArchitectureTab';
import { EntitiesTab } from './components/EntitiesTab';
import { ExperimentsTab } from './components/ExperimentsTab';
import { IndexSearchTab } from './components/IndexSearchTab';
import { LiveInjectTab } from './components/LiveInjectTab';
import { OverviewTab } from './components/OverviewTab';

const bundle = rawData as unknown as EngineDataBundle;

type TabId = 'overview' | 'index' | 'qa' | 'entities' | 'inject' | 'experiments' | 'arch';

const TABS: Array<{ id: TabId; label: string; icon: typeof Activity }> = [
  { id: 'overview', label: 'Operations', icon: Activity },
  { id: 'index', label: 'Frame Index', icon: Search },
  { id: 'qa', label: 'Analyst Q&A', icon: MessageSquare },
  { id: 'entities', label: 'Entities', icon: Users },
  { id: 'inject', label: 'Live Inject & Video', icon: PlusCircle },
  { id: 'experiments', label: 'Experiments & Scale', icon: FlaskConical },
  { id: 'arch', label: 'Spec & Architecture', icon: Layers },
];

export function App() {
  const [scenarioId, setScenarioId] = useState<string>(bundle.scenarios[0].scenario_id);
  const [mode, setMode] = useState<AblationMode>('full_agent');
  const [activeTab, setActiveTab] = useState<TabId>('overview');
  const [customFramesByScenario, setCustomFramesByScenario] = useState<Record<string, FrameInput[]>>({});
  const [activeFrameId, setActiveFrameId] = useState<number>(16);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof document === 'undefined') return 'light';
    return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
  });

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    const meta = document.querySelector('meta[name="color-scheme"]');
    if (meta) meta.setAttribute('content', theme);
    try {
      localStorage.setItem('sd-theme', theme);
    } catch {
      // ignore blocked storage
    }
  }, [theme]);

  const scenario = useMemo(
    () => bundle.scenarios.find((s) => s.scenario_id === scenarioId) ?? bundle.scenarios[0],
    [scenarioId]
  );

  const combinedFrames = useMemo(
    () => [...scenario.frames, ...(customFramesByScenario[scenario.scenario_id] ?? [])],
    [scenario, customFramesByScenario]
  );

  const result = useMemo(
    () => runAgentPipeline(scenario.scenario_id, combinedFrames, mode),
    [scenario.scenario_id, combinedFrames, mode]
  );

  useEffect(() => {
    if (!combinedFrames.some((f) => f.frame_id === activeFrameId) && combinedFrames.length > 0) {
      setActiveFrameId(combinedFrames[0].frame_id);
    }
  }, [combinedFrames, activeFrameId]);

  const handleScenarioChange = (sid: string) => {
    setScenarioId(sid);
    const target = bundle.scenarios.find((s) => s.scenario_id === sid);
    if (sid === 'mixed_24h') setActiveFrameId(16);
    else if (sid === 'adversarial_fp') setActiveFrameId(14);
    else if (sid === 'night_intrusion') setActiveFrameId(7);
    else if (sid === 'safety_emergency') setActiveFrameId(5);
    else setActiveFrameId(target?.frames[0]?.frame_id ?? 1);
  };

  const handleOpenFrame = (fid: number) => {
    setActiveFrameId(fid);
    setActiveTab('overview');
  };

  const handleInjectFrames = (newFrames: FrameInput[], jumpToLast = false) => {
    setCustomFramesByScenario((prev) => ({
      ...prev,
      [scenario.scenario_id]: [...(prev[scenario.scenario_id] ?? []), ...newFrames],
    }));
    if (jumpToLast && newFrames.length > 0) {
      setActiveFrameId(newFrames[newFrames.length - 1].frame_id);
      setActiveTab('overview');
    }
  };

  const nextFrameId = combinedFrames.length > 0 ? Math.max(...combinedFrames.map((f) => f.frame_id)) + 1 : 1;
  const lastElapsedSec = combinedFrames.length > 0 ? (combinedFrames[combinedFrames.length - 1].telemetry?.elapsed_sec ?? combinedFrames.length * 60) : 0;
  const highAlerts = result.alerts.filter((a) => a.severity === 'CRITICAL' || a.severity === 'HIGH').length;

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand-group">
            <div className="brand-mark" aria-hidden="true">
              <Radio size={20} />
            </div>
            <div>
              <div className="brand-title">
                <span>SentinelDock</span>
                <span className="brand-tag">PROTOTYPE v1.0</span>
              </div>
              <div className="brand-sub">Autonomous Docked-Drone Security Analyst Agent · DEVRAJ × FlytBase</div>
            </div>
          </div>

          <div className="topbar-controls">
            <div className="control-select">
              <label htmlFor="scenario-select">Patrol</label>
              <select
                id="scenario-select"
                value={scenarioId}
                onChange={(e) => handleScenarioChange(e.target.value)}
              >
                {bundle.scenarios.map((s) => (
                  <option key={s.scenario_id} value={s.scenario_id}>
                    {s.title}
                  </option>
                ))}
              </select>
            </div>

            <div className="control-select">
              <label htmlFor="mode-select">Engine</label>
              <select
                id="mode-select"
                value={mode}
                onChange={(e) => setMode(e.target.value as AblationMode)}
              >
                <option value="full_agent">Full Agent (C)</option>
                <option value="telemetry_gated">Telemetry-Gated (B)</option>
                <option value="naive_single_frame">Naive Single-Frame (A)</option>
              </select>
            </div>

            <button
              type="button"
              className="icon-btn"
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            >
              {theme === 'dark' ? <Sun size={15} aria-hidden="true" /> : <Moon size={15} aria-hidden="true" />}
              <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
            </button>
          </div>
        </div>

        <div className="tabbar-wrap">
          <div className="tablist" role="tablist" aria-label="SentinelDock workspace sections">
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  id={`tab-${tab.id}`}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  className="tab-btn"
                  onClick={() => setActiveTab(tab.id)}
                >
                  <Icon size={15} aria-hidden="true" />
                  <span>{tab.label}</span>
                  {tab.id === 'overview' && highAlerts > 0 && (
                    <span className="tab-count alert">{highAlerts}</span>
                  )}
                  {tab.id === 'index' && <span className="tab-count">{result.indexed.length}</span>}
                  {tab.id === 'entities' && <span className="tab-count">{result.tracks.length}</span>}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      <main className="main-content">
        <div role="tabpanel" aria-labelledby={`tab-${activeTab}`} tabIndex={0}>
          {activeTab === 'overview' && (
            <OverviewTab
              result={result}
              mode={mode}
              activeFrameId={activeFrameId}
              onSelectFrame={setActiveFrameId}
              onJumpToTab={(t) => setActiveTab(t as TabId)}
            />
          )}
          {activeTab === 'index' && <IndexSearchTab result={result} onOpenFrame={handleOpenFrame} />}
          {activeTab === 'qa' && <AnalystQATab key={`${scenarioId}-${mode}`} result={result} onOpenFrame={handleOpenFrame} />}
          {activeTab === 'entities' && <EntitiesTab result={result} mode={mode} onOpenFrame={handleOpenFrame} />}
          {activeTab === 'inject' && (
            <LiveInjectTab
              nextFrameId={nextFrameId}
              lastElapsedSec={lastElapsedSec}
              scenarioId={scenario.scenario_id}
              onInjectFrames={handleInjectFrames}
            />
          )}
          {activeTab === 'experiments' && (
            <ExperimentsTab
              activeScenarioId={scenario.scenario_id}
              activeFrames={combinedFrames}
              onSwitchMode={(m) => {
                setMode(m);
                setActiveTab('overview');
              }}
            />
          )}
          {activeTab === 'arch' && <ArchitectureTab />}
        </div>
      </main>

      <footer className="footer-bar">
        <div className="footer-inner">
          <span>
            <strong>SentinelDock</strong> — FlytBase Hiring Assignment Prototype (Agentic AI Engineer) · Dual-path telemetry-fused analyst
          </span>
          <span className="mono">
            Scenario: {scenario.scenario_id} · Engine: {mode} · Frames: {combinedFrames.length}
          </span>
        </div>
      </footer>
    </div>
  );
}

export default App;
