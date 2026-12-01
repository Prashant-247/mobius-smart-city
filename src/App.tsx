import { useCallback, useEffect, useRef, useState } from 'react';
import { MobiusScene, type LightingMode } from './city/MobiusScene';
import type { CameraPreset, DistrictId } from './city/types';
import { CityHud } from './components/CityHud';
import { MobiusCanvas } from './components/MobiusCanvas';
import { getScenarioDefinition } from './simulation/scenarioManager';
import type {
  IntersectionAgentSnapshot,
  ScenarioId,
  SimulationMetricsSnapshot,
} from './simulation/types';

export function App() {
  const sceneRef = useRef<MobiusScene | null>(null);
  const [presets, setPresets] = useState<CameraPreset[]>([]);
  const [activePreset, setActivePreset] = useState<DistrictId>('overview');
  const [lightingMode, setLightingMode] = useState<LightingMode>('day');
  const [hudHidden, setHudHidden] = useState(false);
  const [loadProgress, setLoadProgress] = useState({ loaded: 0, total: 1 });
  const [ready, setReady] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [metrics, setMetrics] = useState<SimulationMetricsSnapshot | null>(null);
  const [agents, setAgents] = useState<IntersectionAgentSnapshot[]>([]);
  const [density, setDensity] = useState(0.5);
  const [maxVehicles, setMaxVehicles] = useState(70);
  const [speedMultiplier, setSpeedMultiplier] = useState(1);
  const [heatmapEnabled, setHeatmapEnabled] = useState(false);

  const handleSceneReady = useCallback((scene: MobiusScene) => {
    sceneRef.current = scene;
    setPresets(scene.blueprint.cameraPresets);

    const sim = scene.getSimulation();
    if (sim) {
      sim.setOnMetrics((m, ag) => {
        setMetrics(m);
        setAgents(ag);
        setDensity(sim.config.density);
      });
      const initial = sim.getMetricsSnapshot();
      setMetrics(initial.metrics);
      setAgents(initial.agents);
      setDensity(sim.config.density);
      setMaxVehicles(sim.config.maxVehicles);
      setSpeedMultiplier(sim.config.speedMultiplier);
      setHeatmapEnabled(sim.config.heatmapEnabled);
    }

    setReady(true);
  }, []);

  const handleLoadProgress = useCallback((loaded: number, total: number) => {
    setLoadProgress({ loaded, total });
  }, []);

  const handleSelectPreset = useCallback((preset: CameraPreset) => {
    setActivePreset(preset.id);
    sceneRef.current?.flyToPreset(preset);
  }, []);

  const handleResetCamera = useCallback(() => {
    const overview = presets[0];
    if (overview) {
      setActivePreset('overview');
      sceneRef.current?.flyToPreset(overview);
    }
  }, [presets]);

  const handleSelectScenario = useCallback((id: ScenarioId) => {
    const sim = sceneRef.current?.getSimulation();
    if (!sim) return;
    sim.loadScenario(id);
    setDensity(sim.config.density);
    setMaxVehicles(sim.config.maxVehicles);

    const def = getScenarioDefinition(id);
    if (def.cameraPresetId) {
      const targetPreset = def.cameraPresetId as DistrictId;
      setActivePreset(targetPreset);
      sceneRef.current?.flyToDistrict(targetPreset);
    }
  }, []);

  const handleToggleRunning = useCallback(() => {
    const sim = sceneRef.current?.getSimulation();
    if (!sim) return;
    sim.setRunning(!sim.config.running);
  }, []);

  const handleResetScenario = useCallback(() => {
    const sim = sceneRef.current?.getSimulation();
    if (!sim) return;
    sim.resetScenario();
    setDensity(sim.config.density);
    setMaxVehicles(sim.config.maxVehicles);
  }, []);

  const handleChangeDensity = useCallback((d: number) => {
    setDensity(d);
    sceneRef.current?.getSimulation()?.setDensity(d);
  }, []);

  const handleChangeMaxVehicles = useCallback((maxV: number) => {
    setMaxVehicles(maxV);
    sceneRef.current?.getSimulation()?.setMaxVehicles(maxV);
  }, []);

  const handleChangeSpeed = useCallback((spd: number) => {
    setSpeedMultiplier(spd);
    sceneRef.current?.getSimulation()?.setSpeedMultiplier(spd);
  }, []);

  const handleRedispatchAmbulance = useCallback(() => {
    sceneRef.current?.getSimulation()?.redispatchAmbulance();
  }, []);

  const handleToggleAccidentClear = useCallback(() => {
    sceneRef.current?.getSimulation()?.toggleAccidentClear();
  }, []);

  const handleToggleHeatmap = useCallback(() => {
    const sim = sceneRef.current?.getSimulation();
    if (!sim) return;
    const next = !sim.config.heatmapEnabled;
    sim.setHeatmapEnabled(next);
    setHeatmapEnabled(next);
  }, []);

  const handleCompleteScenarioNow = useCallback(() => {
    sceneRef.current?.getSimulation()?.completeCurrentScenarioNow();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === 'h') {
        setHudHidden((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const pct = Math.round((loadProgress.loaded / Math.max(loadProgress.total, 1)) * 100);

  return (
    <main className="mobius-viewport">
      <MobiusCanvas
        lightingMode={lightingMode}
        onSceneReady={handleSceneReady}
        onLoadProgress={handleLoadProgress}
        onLoadError={setErrorMsg}
      />

      {ready && presets.length > 0 && (
        <CityHud
          presets={presets}
          activePreset={activePreset}
          lightingMode={lightingMode}
          hudHidden={hudHidden}
          metrics={metrics}
          agents={agents}
          density={density}
          maxVehicles={maxVehicles}
          speedMultiplier={speedMultiplier}
          heatmapEnabled={heatmapEnabled}
          onSelectPreset={handleSelectPreset}
          onChangeLighting={setLightingMode}
          onResetCamera={handleResetCamera}
          onToggleHud={() => setHudHidden((prev) => !prev)}
          onSelectScenario={handleSelectScenario}
          onToggleRunning={handleToggleRunning}
          onResetScenario={handleResetScenario}
          onToggleHeatmap={handleToggleHeatmap}
          onChangeDensity={handleChangeDensity}
          onChangeMaxVehicles={handleChangeMaxVehicles}
          onChangeSpeed={handleChangeSpeed}
          onRedispatchAmbulance={handleRedispatchAmbulance}
          onToggleAccidentClear={handleToggleAccidentClear}
          onCompleteScenarioNow={handleCompleteScenarioNow}
        />
      )}

      <div className={`mobius-loader ${ready && !errorMsg ? 'hidden' : ''}`}>
        <div className="mobius-logo-mark" style={{ width: 46, height: 46, fontSize: 21 }}>
          M
        </div>
        <div style={{ textAlign: 'center' }}>
          <div style={{ fontSize: 16, fontWeight: 700, letterSpacing: '0.16em' }}>MOBIUS</div>
          <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 4 }}>
            {errorMsg ? errorMsg : `Loading 3D urban assets (${loadProgress.loaded}/${loadProgress.total})`}
          </div>
        </div>
        {!errorMsg && (
          <div className="mobius-progress-track">
            <div className="mobius-progress-bar" style={{ width: `${pct}%` }} />
          </div>
        )}
      </div>
    </main>
  );
}

export default App;
