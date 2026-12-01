import {
  Activity,
  AlertTriangle,
  Ambulance,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  Flame,
  GraduationCap,
  Pause,
  Play,
  RotateCcw,
  TrainFront,
} from 'lucide-react';
import { useState } from 'react';
import { SCENARIOS } from '../simulation/scenarioManager';
import type {
  IntersectionAgentSnapshot,
  ScenarioId,
  SimulationMetricsSnapshot,
} from '../simulation/types';

interface SimulationPanelProps {
  metrics: SimulationMetricsSnapshot;
  agents: IntersectionAgentSnapshot[];
  density: number;
  maxVehicles: number;
  speedMultiplier: number;
  heatmapEnabled: boolean;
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

const SPEED_OPTIONS = [0.5, 1, 2, 3];

function formatEmergencyStage(stage: SimulationMetricsSnapshot['emergencyStatus']): string {
  switch (stage) {
    case 'emergency_active':
      return 'Emergency Active';
    case 'approaching_intersection':
      return 'Approaching Intersection';
    case 'signal_priority_granted':
      return 'Signal Priority Granted';
    case 'route_cleared':
      return 'Route Cleared';
    case 'destination_reached':
      return 'Destination Reached';
    default:
      return 'Inactive';
  }
}

export function SimulationPanel({
  metrics,
  agents,
  density,
  maxVehicles,
  speedMultiplier,
  heatmapEnabled,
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
}: SimulationPanelProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [showAgents, setShowAgents] = useState(false);

  const activeScenario = SCENARIOS.find((s) => s.id === metrics.scenarioId) ?? SCENARIOS[0];
  const targetCount = Math.round(density * maxVehicles);

  return (
    <aside className="mobius-sim-panel" aria-label="Traffic Simulation Controls">
      <div className="mobius-sim-header">
        <div className="mobius-sim-header-left">
          <span className={`mobius-status-dot ${metrics.running ? 'live' : 'paused'}`} />
          <span className="mobius-sim-title">Traffic AI Simulation</span>
        </div>
        <div className="mobius-sim-header-actions">
          <button
            className="mobius-mini-btn"
            onClick={onToggleRunning}
            title={metrics.running ? 'Pause simulation' : 'Resume simulation'}
          >
            {metrics.running ? <Pause size={12} /> : <Play size={12} />}
            <span>{metrics.running ? 'Pause' : metrics.simTime > 0.1 ? 'Resume' : 'Start'}</span>
          </button>
          <button
            className="mobius-mini-btn"
            onClick={onResetScenario}
            title="Replay / reset current scenario"
          >
            <RotateCcw size={12} />
          </button>
          <button
            className={`mobius-mini-btn ${heatmapEnabled ? 'active' : ''}`}
            onClick={onToggleHeatmap}
            title="Toggle Live Traffic Congestion Heatmap"
          >
            <Flame size={12} />
          </button>
          <button
            className="mobius-mini-btn"
            onClick={() => setCollapsed((c) => !c)}
            title={collapsed ? 'Expand panel' : 'Collapse panel'}
          >
            {collapsed ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
          </button>
        </div>
      </div>

      {/* Live Metrics Strip (Always visible even when controls are collapsed) */}
      <div className="mobius-metrics-grid">
        <div className="mobius-metric-cell">
          <span className="mobius-metric-label">Vehicles</span>
          <span className="mobius-metric-val">
            {metrics.activeVehicles}
            <small>/{targetCount}</small>
          </span>
        </div>
        <div className="mobius-metric-cell">
          <span className="mobius-metric-label">Avg Wait</span>
          <span className="mobius-metric-val">{metrics.avgWaitTimeSec.toFixed(1)}s</span>
        </div>
        <div className="mobius-metric-cell">
          <span className="mobius-metric-label">Avg Queue</span>
          <span className="mobius-metric-val">{metrics.avgQueueLength.toFixed(1)}</span>
        </div>
        <div className="mobius-metric-cell">
          <span className="mobius-metric-label">Congestion</span>
          <span className={`mobius-metric-val cong-${metrics.congestionLevel.toLowerCase()}`}>
            {metrics.congestionLevel}
          </span>
        </div>
        <div className="mobius-metric-cell">
          <span className="mobius-metric-label">AI Agents</span>
          <span className="mobius-metric-val">{metrics.activeAgents}</span>
        </div>
        <div className="mobius-metric-cell">
          <span className="mobius-metric-label">Arrived</span>
          <span className="mobius-metric-val">{metrics.completedTrips}</span>
        </div>
      </div>

      {!collapsed && (
        <div className="mobius-sim-body">
          {/* Scenario Selector */}
          <div className="mobius-section">
            <div className="mobius-section-label">Traffic Scenarios</div>
            <div className="mobius-scenario-grid">
              {SCENARIOS.map((sc) => (
                <button
                  key={sc.id}
                  className={`mobius-scenario-btn ${metrics.scenarioId === sc.id ? 'active' : ''}`}
                  onClick={() => onSelectScenario(sc.id)}
                  title={sc.description}
                >
                  {sc.shortName}
                </button>
              ))}
            </div>
            <p className="mobius-scenario-desc">{activeScenario.description}</p>

            {/* Scenario Event Timeline Progress */}
            <div className="mobius-stage-box">
              <div className="mobius-stage-head">
                <span className="mobius-stage-label">{metrics.scenarioStageLabel}</span>
                <span className="mobius-stage-pct">{metrics.scenarioProgressPct}%</span>
              </div>
              <div className="mobius-stage-track">
                <div
                  className="mobius-stage-fill"
                  style={{ width: `${metrics.scenarioProgressPct}%` }}
                />
              </div>
            </div>
          </div>

          {/* Live Heatmap Toggle & Compact Legend */}
          <div className="mobius-heatmap-card">
            <div className="mobius-heatmap-top">
              <span className="mobius-section-label" style={{ marginBottom: 0 }}>
                Traffic Heatmap
              </span>
              <button
                className={`mobius-mini-btn ${heatmapEnabled ? 'active' : ''}`}
                onClick={onToggleHeatmap}
              >
                <Flame size={11} />
                <span>{heatmapEnabled ? 'On' : 'Off'}</span>
              </button>
            </div>
            {heatmapEnabled && (
              <div className="mobius-heatmap-legend" aria-label="Traffic heatmap legend">
                <span className="hm-item"><i className="hm-swatch free" />Free</span>
                <span className="hm-item"><i className="hm-swatch mod" />Moderate</span>
                <span className="hm-item"><i className="hm-swatch heavy" />Heavy</span>
                <span className="hm-item"><i className="hm-swatch severe" />Severe</span>
                <span className="hm-item"><i className="hm-swatch closed" />Closed</span>
              </div>
            )}
          </div>

          {/* Density, Vehicle Count & Speed Controls */}
          <div className="mobius-section">
            <div className="mobius-slider-row">
              <div className="mobius-slider-head">
                <span>Traffic Density</span>
                <span>{Math.round(density * 100)}%</span>
              </div>
              <input
                type="range"
                min={10}
                max={100}
                step={5}
                value={Math.round(density * 100)}
                onChange={(e) => onChangeDensity(Number(e.target.value) / 100)}
                className="mobius-range"
              />
            </div>

            <div className="mobius-slider-row">
              <div className="mobius-slider-head">
                <span>Max Vehicles</span>
                <span>{maxVehicles}</span>
              </div>
              <input
                type="range"
                min={10}
                max={120}
                step={2}
                value={maxVehicles}
                onChange={(e) => onChangeMaxVehicles(Number(e.target.value))}
                className="mobius-range"
              />
            </div>

            <div className="mobius-speed-row">
              <span className="mobius-section-label" style={{ marginBottom: 0 }}>
                Sim Speed
              </span>
              <div className="mobius-speed-pills">
                {SPEED_OPTIONS.map((spd) => (
                  <button
                    key={spd}
                    className={`mobius-speed-btn ${speedMultiplier === spd ? 'active' : ''}`}
                    onClick={() => onChangeSpeed(spd)}
                  >
                    {spd}×
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Contextual Event Status Banner */}
          {metrics.scenarioId === 'emergency' && (
            <div className="mobius-event-box emergency">
              <div className="mobius-event-head">
                <Ambulance size={14} />
                <span>{formatEmergencyStage(metrics.emergencyStatus)}</span>
              </div>
              <p className="mobius-event-detail">{metrics.emergencyDetail}</p>
              <button className="mobius-action-btn" onClick={onRedispatchAmbulance}>
                Re-dispatch Ambulance
              </button>
            </div>
          )}

          {metrics.scenarioId === 'accident' && (
            <div className="mobius-event-box accident">
              <div className="mobius-event-head">
                <AlertTriangle size={14} />
                <span>
                  {metrics.accidentActive
                    ? 'Midtown Closure Active'
                    : 'Road Reopened'}
                </span>
              </div>
              <p className="mobius-event-detail">
                {metrics.accidentActive
                  ? 'Midtown Blvd (cols 17–20) closed · Traffic rerouting around incident'
                  : 'Incident cleared · Normal Midtown routing restored'}
              </p>
              <button className="mobius-action-btn" onClick={onToggleAccidentClear}>
                {metrics.accidentActive ? 'Clear Accident & Reopen Road' : 'Simulate Accident Again'}
              </button>
            </div>
          )}

          {metrics.scenarioId === 'school_rush' && (
            <div className="mobius-event-box school">
              <div className="mobius-event-head">
                <GraduationCap size={14} />
                <span>Campus Crossings Active ({metrics.activePedestrians} peds)</span>
              </div>
              <p className="mobius-event-detail">{metrics.latestAgentNote}</p>
            </div>
          )}

          {metrics.scenarioId === 'railway_crossing' && (
            <div className="mobius-event-box railway">
              <div className="mobius-event-head">
                <TrainFront size={14} />
                <span>Railway: {metrics.railwayStage.toUpperCase()}</span>
              </div>
              <p className="mobius-event-detail">{metrics.railwayDetail}</p>
            </div>
          )}

          {(metrics.scenarioId === 'normal' || metrics.scenarioId === 'rush_hour') && (
            <div className="mobius-event-box info">
              <div className="mobius-event-head">
                <Activity size={13} />
                <span>Agent Decision</span>
              </div>
              <p className="mobius-event-detail">{metrics.latestAgentNote}</p>
              {metrics.scenarioId === 'normal' && !metrics.scenarioCompleted && (
                <button className="mobius-action-btn" onClick={onCompleteScenarioNow}>
                  View Traffic Summary
                </button>
              )}
            </div>
          )}

          {/* Scenario Completion Summary Card */}
          {metrics.scenarioCompleted && metrics.scenarioSummary && (
            <div className="mobius-summary-card">
              <div className="mobius-summary-head">
                <CheckCircle2 size={14} />
                <span>Scenario Summary</span>
                <small>{metrics.scenarioSummary.durationSec.toFixed(0)}s</small>
              </div>
              <p className="mobius-summary-outcome">{metrics.scenarioSummary.outcomeText}</p>
              <div className="mobius-summary-stats">
                <div>
                  <span>{metrics.scenarioSummary.highlightLabel}</span>
                  <strong>{metrics.scenarioSummary.highlightValue}</strong>
                </div>
                <div>
                  <span>Trips Done</span>
                  <strong>{metrics.scenarioSummary.completedTrips}</strong>
                </div>
                <div>
                  <span>Avg Wait</span>
                  <strong>{metrics.scenarioSummary.avgWaitSec.toFixed(1)}s</strong>
                </div>
                <div>
                  <span>Peak Cong.</span>
                  <strong>{metrics.scenarioSummary.peakCongestionPct}%</strong>
                </div>
              </div>
              <button className="mobius-action-btn" onClick={onResetScenario}>
                Replay Scenario
              </button>
            </div>
          )}

          {/* Optional Compact AI Agent Inspector Toggle */}
          <button
            className="mobius-agent-toggle"
            onClick={() => setShowAgents((s) => !s)}
          >
            <Cpu size={12} />
            <span>{showAgents ? 'Hide' : 'Inspect'} Signal Agents ({agents.length})</span>
            {showAgents ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
          </button>

          {showAgents && (
            <div className="mobius-agent-list">
              {agents.slice(0, 8).map((a) => (
                <div key={a.id} className="mobius-agent-row">
                  <div className="mobius-agent-row-top">
                    <span className="mobius-agent-id">{a.id}</span>
                    <span className="mobius-agent-badges">
                      <span className={`sig-pill ${a.nsColor.toLowerCase()}`}>NS</span>
                      <span className={`sig-pill ${a.ewColor.toLowerCase()}`}>EW</span>
                      {a.pedWalk && <span className="sig-pill walk">PED</span>}
                    </span>
                  </div>
                  <div className="mobius-agent-reason">{a.reason}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
