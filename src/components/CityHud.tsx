import { Compass, Eye, EyeOff, Moon, RotateCcw, Sun, Sunset } from 'lucide-react';
import type { LightingMode } from '../city/MobiusScene';
import type { CameraPreset, DistrictId } from '../city/types';
import type {
  IntersectionAgentSnapshot,
  ScenarioId,
  SimulationMetricsSnapshot,
} from '../simulation/types';
import { SimulationPanel } from './SimulationPanel';

interface CityHudProps {
  presets: CameraPreset[];
  activePreset: DistrictId;
  lightingMode: LightingMode;
  hudHidden: boolean;
  metrics: SimulationMetricsSnapshot | null;
  agents: IntersectionAgentSnapshot[];
  density: number;
  maxVehicles: number;
  speedMultiplier: number;
  heatmapEnabled: boolean;
  onSelectPreset: (preset: CameraPreset) => void;
  onChangeLighting: (mode: LightingMode) => void;
  onResetCamera: () => void;
  onToggleHud: () => void;
  onSelectScenario: (id: ScenarioId) => void;
  onToggleRunning: () => void;
  onResetScenario: () => void;
  onToggleHeatmap: () => void;
  onChangeDensity: (density: number) => void;
  onChangeMaxVehicles: (maxVehicles: number) => void;
  onChangeSpeed: (speed: number) => void;
  onRedispatchAmbulance: () => void;
  onToggleAccidentClear: () => void;
  onCompleteScenarioNow: () => void;
}

export function CityHud({
  presets,
  activePreset,
  lightingMode,
  hudHidden,
  metrics,
  agents,
  density,
  maxVehicles,
  speedMultiplier,
  heatmapEnabled,
  onSelectPreset,
  onChangeLighting,
  onResetCamera,
  onToggleHud,
  onSelectScenario,
  onToggleRunning,
  onResetScenario,
  onToggleHeatmap,
  onChangeDensity,
  onChangeMaxVehicles,
  onChangeSpeed,
  onRedispatchAmbulance,
  onToggleAccidentClear,
  onCompleteScenarioNow,
}: CityHudProps) {
  if (hudHidden) {
    return (
      <div className="mobius-restore-ui">
        <button className="mobius-btn mobius-btn-icon" onClick={onToggleHud} title="Show interface (H)">
          <Eye size={15} />
          <span>Show UI</span>
        </button>
      </div>
    );
  }

  const current = presets.find((p) => p.id === activePreset) ?? presets[0];

  return (
    <div className="mobius-hud">
      <div className="mobius-hud-top">
        <div className="mobius-brand">
          <div className="mobius-logo-mark">M</div>
          <div className="mobius-title-group">
            <h1>MOBIUS</h1>
            <p>Smart City Urban Environment · {current?.subtitle}</p>
          </div>
        </div>

        <div className="mobius-controls-top">
          <div className="mobius-pill-group" role="group" aria-label="Lighting preset">
            <button
              className={`mobius-btn ${lightingMode === 'day' ? 'active' : ''}`}
              onClick={() => onChangeLighting('day')}
              title="Daylight"
            >
              <Sun size={14} />
              <span>Day</span>
            </button>
            <button
              className={`mobius-btn ${lightingMode === 'golden' ? 'active' : ''}`}
              onClick={() => onChangeLighting('golden')}
              title="Golden Hour"
            >
              <Sunset size={14} />
              <span>Golden</span>
            </button>
            <button
              className={`mobius-btn ${lightingMode === 'dusk' ? 'active' : ''}`}
              onClick={() => onChangeLighting('dusk')}
              title="Twilight"
            >
              <Moon size={14} />
              <span>Dusk</span>
            </button>
          </div>

          <button className="mobius-btn mobius-btn-icon" onClick={onResetCamera} title="Reset Aerial View">
            <RotateCcw size={14} />
            <span>Reset View</span>
          </button>

          <button className="mobius-btn mobius-btn-icon" onClick={onToggleHud} title="Hide UI (H)">
            <EyeOff size={14} />
          </button>
        </div>
      </div>

      <div className="mobius-hud-middle">
        {metrics && (
          <SimulationPanel
            metrics={metrics}
            agents={agents}
            density={density}
            maxVehicles={maxVehicles}
            speedMultiplier={speedMultiplier}
            heatmapEnabled={heatmapEnabled}
            onSelectScenario={onSelectScenario}
            onToggleRunning={onToggleRunning}
            onResetScenario={onResetScenario}
            onToggleHeatmap={onToggleHeatmap}
            onChangeDensity={onChangeDensity}
            onChangeMaxVehicles={onChangeMaxVehicles}
            onChangeSpeed={onChangeSpeed}
            onRedispatchAmbulance={onRedispatchAmbulance}
            onToggleAccidentClear={onToggleAccidentClear}
            onCompleteScenarioNow={onCompleteScenarioNow}
          />
        )}
      </div>

      <div className="mobius-hud-bottom">
        <nav className="mobius-dock" aria-label="City districts">
          {presets.map((preset) => (
            <button
              key={preset.id}
              className={`mobius-btn ${activePreset === preset.id ? 'active' : ''}`}
              onClick={() => onSelectPreset(preset)}
            >
              {preset.id === 'overview' && <Compass size={13} />}
              <span>{preset.label}</span>
            </button>
          ))}
        </nav>
      </div>
    </div>
  );
}
