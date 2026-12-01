import * as THREE from 'three';
import type { CityBlueprint } from '../city/cityLayout';
import type { RailwayHandles } from '../city/customGeometry';
import type { ModelAssetCache } from '../city/modelLoader';
import { AccidentManager } from './accidentManager';
import { EmergencyManager } from './emergencyManager';
import { IntersectionController } from './intersectionController';
import { PedestrianManager } from './pedestrianManager';
import { RailwayController } from './railwayController';
import { SeededRandom } from './rng';
import { RoadGraph } from './roadGraph';
import { SCENARIO_SEEDS, getScenarioDefinition } from './scenarioManager';
import { TrafficHeatmap } from './trafficHeatmap';
import { TrafficLightVisuals } from './trafficLightVisuals';
import type {
  IntersectionAgentSnapshot,
  ScenarioId,
  ScenarioSummary,
  SimulationConfig,
  SimulationMetricsSnapshot,
} from './types';
import { VehicleController } from './vehicleController';
import { VehicleSpawner } from './vehicleSpawner';

const FIXED_DT = 0.025; // 40 Hz deterministic physics & agent update step
const MAX_SUBSTEPS = 8;

export class SimulationEngine {
  readonly root = new THREE.Group();
  readonly roadGraph: RoadGraph;
  readonly intersectionController: IntersectionController;
  readonly vehicleController: VehicleController;
  readonly vehicleSpawner: VehicleSpawner;
  readonly pedestrianManager: PedestrianManager;
  readonly railwayController: RailwayController;
  readonly emergencyManager: EmergencyManager;
  readonly accidentManager: AccidentManager;
  readonly trafficLightVisuals: TrafficLightVisuals;
  readonly heatmap: TrafficHeatmap;

  private rng = new SeededRandom(SCENARIO_SEEDS.normal);

  config: SimulationConfig = {
    scenarioId: 'normal',
    density: 0.5,
    maxVehicles: 70,
    speedMultiplier: 1,
    running: true,
    heatmapEnabled: false,
  };

  private simTime = 0;
  private accumulator = 0;
  private completedTrips = 0;
  private lastMetricsEmit = 0;

  // Scenario timeline & summary tracking
  private peakCongestionPct = 0;
  private peakQueueLength = 0;
  private waitSamplesSum = 0;
  private waitSamplesCount = 0;
  private userOverrodeDensity = false;

  private accidentTriggered = false;
  private accidentAutoClearedAt: number | null = null;
  private emergencyDispatched = false;
  private railwayStarted = false;
  private railwayClearedAt: number | null = null;

  private scenarioStageLabel = 'Initializing';
  private scenarioProgressPct = 0;
  private scenarioCompleted = false;
  private scenarioSummary: ScenarioSummary | null = null;

  private onMetrics?: (metrics: SimulationMetricsSnapshot, agents: IntersectionAgentSnapshot[]) => void;

  constructor(
    blueprint: CityBlueprint,
    assetCache: ModelAssetCache,
    railwayHandles: RailwayHandles | null,
    onMetrics?: (metrics: SimulationMetricsSnapshot, agents: IntersectionAgentSnapshot[]) => void
  ) {
    this.root.name = 'mobius-simulation';
    this.onMetrics = onMetrics;

    this.roadGraph = new RoadGraph(blueprint.roadNetwork);
    this.intersectionController = new IntersectionController(
      blueprint.trafficLights,
      this.roadGraph
    );
    this.vehicleController = new VehicleController(assetCache, this.roadGraph);
    this.vehicleSpawner = new VehicleSpawner(this.roadGraph, this.vehicleController);
    this.pedestrianManager = new PedestrianManager(blueprint.roadNetwork);
    this.railwayController = new RailwayController();
    this.railwayController.attachHandles(railwayHandles);
    this.emergencyManager = new EmergencyManager(this.roadGraph);
    this.accidentManager = new AccidentManager(assetCache, this.roadGraph);
    this.trafficLightVisuals = new TrafficLightVisuals(assetCache, blueprint.trafficLights);
    this.heatmap = new TrafficHeatmap(this.roadGraph);

    const randSource = () => this.rng.next();
    this.vehicleController.setRandomSource(randSource);
    this.vehicleSpawner.setRandomSource(randSource);
    this.pedestrianManager.setRandomSource(randSource);

    this.root.add(this.heatmap.group);
    this.root.add(this.trafficLightVisuals.group);
    this.root.add(this.pedestrianManager.group);
    this.root.add(this.vehicleController.group);
    this.root.add(this.emergencyManager.group);
    this.root.add(this.accidentManager.group);

    this.loadScenario('normal');
  }

  setOnMetrics(
    cb: (metrics: SimulationMetricsSnapshot, agents: IntersectionAgentSnapshot[]) => void
  ): void {
    this.onMetrics = cb;
  }

  loadScenario(scenarioId: ScenarioId): void {
    const def = getScenarioDefinition(scenarioId);

    // Reset deterministic RNG so replays produce reproducible traffic setups
    this.rng.setSeed(SCENARIO_SEEDS[scenarioId]);

    // Safely clean up previous scenario state
    this.vehicleController.clearAll();
    this.vehicleSpawner.reset();
    this.accidentManager.deactivateCompletely();
    this.roadGraph.clearAllClosures();
    this.intersectionController.reset();
    this.emergencyManager.setActive(false, this.vehicleController);
    this.railwayController.setScenarioActive(false);
    this.heatmap.reset();

    this.simTime = 0;
    this.accumulator = 0;
    this.completedTrips = 0;
    this.peakCongestionPct = 0;
    this.peakQueueLength = 0;
    this.waitSamplesSum = 0;
    this.waitSamplesCount = 0;
    this.userOverrodeDensity = false;

    this.accidentTriggered = false;
    this.accidentAutoClearedAt = null;
    this.emergencyDispatched = false;
    this.railwayStarted = false;
    this.railwayClearedAt = null;

    this.scenarioCompleted = false;
    this.scenarioSummary = null;
    this.scenarioProgressPct = 0;

    this.config.scenarioId = scenarioId;
    this.config.density = def.defaultDensity;
    this.config.maxVehicles = def.defaultMaxVehicles;

    this.pedestrianManager.configureForScenario(scenarioId === 'school_rush');

    // Immediate scenario start states vs timed event sequences
    if (scenarioId === 'normal') {
      this.scenarioStageLabel = 'Steady Adaptive Urban Flow';
    } else if (scenarioId === 'rush_hour') {
      this.scenarioStageLabel = 'Stage 1/3 · Morning Surge Building';
    } else if (scenarioId === 'emergency') {
      this.scenarioStageLabel = 'Stage 1/3 · Dispatching Ambulance from Hospital';
      this.emergencyManager.setActive(true, this.vehicleController);
      this.emergencyDispatched = true;
    } else if (scenarioId === 'accident') {
      this.scenarioStageLabel = 'Stage 1/4 · Pre-Incident Midtown Flow';
    } else if (scenarioId === 'school_rush') {
      this.scenarioStageLabel = 'Stage 1/3 · Campus Arrival Surge';
    } else if (scenarioId === 'railway_crossing') {
      this.scenarioStageLabel = 'Stage 1/4 · Approaching West Rail Corridor';
      this.railwayController.setScenarioActive(true);
      this.railwayStarted = true;
    }

    const targetCount = Math.round(this.config.density * this.config.maxVehicles);
    this.vehicleSpawner.seedInitialTraffic(scenarioId, targetCount);

    this.trafficLightVisuals.update(this.intersectionController);
    this.heatmap.update(0, this.vehicleController.vehicles, true);
    this.emitMetrics(true);
  }

  resetScenario(): void {
    this.loadScenario(this.config.scenarioId);
  }

  setRunning(running: boolean): void {
    this.config.running = running;
    this.emitMetrics(true);
  }

  setHeatmapEnabled(enabled: boolean): void {
    this.config.heatmapEnabled = enabled;
    this.heatmap.setEnabled(enabled);
    if (enabled) {
      this.heatmap.update(0, this.vehicleController.vehicles, true);
    }
    this.emitMetrics(true);
  }

  setDensity(density: number): void {
    this.userOverrodeDensity = true;
    this.config.density = Math.max(0.1, Math.min(1.0, density));
    this.emitMetrics(true);
  }

  setMaxVehicles(maxVehicles: number): void {
    this.config.maxVehicles = Math.max(10, Math.min(120, Math.round(maxVehicles)));
    this.emitMetrics(true);
  }

  setSpeedMultiplier(speed: number): void {
    this.config.speedMultiplier = Math.max(0.25, Math.min(4.0, speed));
    this.emitMetrics(true);
  }

  redispatchAmbulance(): void {
    if (this.config.scenarioId !== 'emergency') return;
    this.scenarioCompleted = false;
    this.scenarioSummary = null;
    this.emergencyManager.dispatchAmbulance(this.vehicleController);
    this.scenarioStageLabel = 'Stage 2/3 · Active Emergency Corridor';
    this.emitMetrics(true);
  }

  toggleAccidentClear(): void {
    if (this.config.scenarioId !== 'accident') return;
    if (this.accidentManager.active) {
      this.accidentManager.clearIncident();
      this.accidentAutoClearedAt = this.simTime;
      this.scenarioStageLabel = 'Stage 4/4 · Road Reopened · Traffic Recovering';
    } else {
      this.accidentTriggered = true;
      this.accidentAutoClearedAt = null;
      this.scenarioCompleted = false;
      this.scenarioSummary = null;
      this.accidentManager.activate(this.vehicleController, this.simTime);
      this.scenarioStageLabel = 'Stage 2/4 · Collision Closure & Rerouting';
    }
    this.heatmap.update(0, this.vehicleController.vehicles, true);
    this.emitMetrics(true);
  }

  completeCurrentScenarioNow(): void {
    if (this.scenarioCompleted) return;
    this.finalizeScenarioSummary();
    this.emitMetrics(true);
  }

  /**
   * Advances the simulation using a frame-rate-independent fixed-timestep accumulator.
   */
  update(rawDt: number): void {
    if (!this.config.running) return;

    const clampedFrameDt = Math.min(Math.max(rawDt, 0), 0.1);
    this.accumulator += clampedFrameDt * this.config.speedMultiplier;

    let steps = 0;
    while (this.accumulator + 1e-6 >= FIXED_DT && steps < MAX_SUBSTEPS) {
      this.stepSimulation(FIXED_DT);
      this.accumulator = Math.max(0, this.accumulator - FIXED_DT);
      steps++;
    }
    if (steps === MAX_SUBSTEPS && this.accumulator > FIXED_DT) {
      this.accumulator = 0; // Prevent spiral of death on tab backgrounding
    }

    this.trafficLightVisuals.update(this.intersectionController);

    this.lastMetricsEmit += clampedFrameDt;
    if (this.lastMetricsEmit >= 0.2) {
      this.lastMetricsEmit = 0;
      this.emitMetrics(false);
    }
  }

  private stepSimulation(dt: number): void {
    this.simTime += dt;

    // 1. Update scenario event sequence & dynamic demand curve
    this.updateScenarioTimeline();

    const def = getScenarioDefinition(this.config.scenarioId);
    const effectiveDensity = this.config.density;
    const targetCount = Math.round(effectiveDensity * this.config.maxVehicles);

    // 2. Update railway train & crossing gates
    this.railwayController.update(dt);

    // 3. Update accident hazard visuals
    this.accidentManager.update(dt);

    // 4. Update pedestrians & crosswalk requests
    const pedRequests = this.pedestrianManager.update(
      dt,
      this.intersectionController,
      (gx, gz) => this.vehicleController.isRoadCellOccupied(gx, gz)
    );

    // 5. Update emergency preemption requests
    const emergencyRequests = this.emergencyManager.update(
      dt,
      this.vehicleController,
      this.intersectionController
    );

    // 6. Update intelligent traffic-light agents
    this.intersectionController.update(
      dt,
      this.vehicleController.vehicles,
      pedRequests,
      emergencyRequests
    );

    // 7. Update vehicle physics & movement
    const { completedCount } = this.vehicleController.update(
      dt,
      this.intersectionController,
      this.pedestrianManager,
      this.railwayController
    );
    this.completedTrips += completedCount;

    // 8. Sample live metrics for peak/average summary accuracy
    const { metrics } = this.getMetricsSnapshot();
    if (metrics.congestionPct > this.peakCongestionPct) {
      this.peakCongestionPct = metrics.congestionPct;
    }
    if (metrics.avgQueueLength > this.peakQueueLength) {
      this.peakQueueLength = metrics.avgQueueLength;
    }
    if (metrics.activeVehicles > 0) {
      this.waitSamplesSum += metrics.avgWaitTimeSec;
      this.waitSamplesCount++;
    }

    // 9. Controlled vehicle spawning (stops surge once scenario completes if desired, or holds steady)
    const spawnDensityTarget = this.scenarioCompleted
      ? Math.round(def.defaultDensity * 0.5 * this.config.maxVehicles)
      : targetCount;
    this.vehicleSpawner.update(
      dt,
      this.config.scenarioId,
      spawnDensityTarget,
      def.spawnIntervalSec,
      metrics.congestionPct
    );

    // 10. Update live heatmap overlays (throttled internally to 0.25s)
    this.heatmap.update(dt, this.vehicleController.vehicles);
  }

  private updateScenarioTimeline(): void {
    const id = this.config.scenarioId;
    const t = this.simTime;

    if (this.scenarioCompleted) return;

    if (id === 'normal') {
      const target = 45;
      this.scenarioProgressPct = Math.min(100, Math.round((t / target) * 100));
      this.scenarioStageLabel = 'Continuous Adaptive Urban Flow';
      if (t >= target) {
        this.finalizeScenarioSummary();
      }
      return;
    }

    if (id === 'rush_hour') {
      // Dynamic rush hour demand wave: surge -> peak -> recovery
      if (!this.userOverrodeDensity) {
        if (t < 12) {
          this.config.density = Number((0.55 + (t / 12) * 0.4).toFixed(2));
        } else if (t < 34) {
          this.config.density = 0.95;
        } else {
          const cool = Math.min(1, (t - 34) / 16);
          this.config.density = Number((0.95 - cool * 0.48).toFixed(2));
        }
      }

      if (t < 12) {
        this.scenarioStageLabel = 'Stage 1/3 · Peak Demand Building';
      } else if (t < 34) {
        this.scenarioStageLabel = 'Stage 2/3 · Adaptive Green Extensions Active';
      } else {
        this.scenarioStageLabel = 'Stage 3/3 · Demand Easing · Clearing Queues';
      }
      this.scenarioProgressPct = Math.min(100, Math.round((t / 52) * 100));
      if (t >= 52) {
        this.finalizeScenarioSummary();
      }
      return;
    }

    if (id === 'emergency') {
      if (!this.emergencyDispatched) {
        this.emergencyManager.setActive(true, this.vehicleController);
        this.emergencyDispatched = true;
      }
      if (this.emergencyManager.stage === 'destination_reached') {
        this.scenarioStageLabel = 'Stage 3/3 · Destination Reached · Signals Restored';
        this.scenarioProgressPct = 100;
        this.finalizeScenarioSummary();
      } else if (
        this.emergencyManager.stage === 'signal_priority_granted' ||
        this.emergencyManager.stage === 'route_cleared'
      ) {
        this.scenarioStageLabel = 'Stage 2/3 · Green-Wave Signal Preemption Active';
        this.scenarioProgressPct = Math.min(92, Math.round(25 + (t / 16) * 65));
      } else {
        this.scenarioStageLabel = 'Stage 1/3 · Emergency Route Dispatched';
        this.scenarioProgressPct = Math.min(40, Math.round(10 + t * 4));
      }
      return;
    }

    if (id === 'accident') {
      if (!this.accidentTriggered && t >= 4.0) {
        this.accidentTriggered = true;
        this.accidentManager.activate(this.vehicleController, t);
        this.heatmap.update(0, this.vehicleController.vehicles, true);
      }
      if (this.accidentTriggered && this.accidentManager.active && t >= 28.0) {
        this.accidentManager.clearIncident();
        this.accidentAutoClearedAt = t;
        this.heatmap.update(0, this.vehicleController.vehicles, true);
      }

      if (!this.accidentTriggered) {
        this.scenarioStageLabel = 'Stage 1/4 · Normal Midtown Flow';
      } else if (this.accidentManager.active) {
        this.scenarioStageLabel =
          t < 12
            ? 'Stage 2/4 · Collision Closed Midtown · Rerouting'
            : 'Stage 3/4 · Detour Congestion & Adaptive Signals';
      } else {
        this.scenarioStageLabel = 'Stage 4/4 · Road Reopened · Traffic Recovering';
      }

      const endT = this.accidentAutoClearedAt !== null ? this.accidentAutoClearedAt + 8.0 : 36.0;
      this.scenarioProgressPct = Math.min(100, Math.round((t / endT) * 100));
      if (this.accidentAutoClearedAt !== null && t >= this.accidentAutoClearedAt + 8.0) {
        this.finalizeScenarioSummary();
      }
      return;
    }

    if (id === 'school_rush') {
      if (t < 7) {
        this.scenarioStageLabel = 'Stage 1/3 · Campus Buses & Drop-off Surge';
      } else if (t < 30) {
        this.scenarioStageLabel = 'Stage 2/3 · Pedestrian Crossing Phases Active';
      } else {
        this.scenarioStageLabel = 'Stage 3/3 · Crossing Complete · Flow Resuming';
      }
      this.scenarioProgressPct = Math.min(100, Math.round((t / 38) * 100));
      if (t >= 38) {
        this.finalizeScenarioSummary();
      }
      return;
    }

    if (id === 'railway_crossing') {
      if (!this.railwayStarted) {
        this.railwayController.setScenarioActive(true);
        this.railwayStarted = true;
      }

      if (this.railwayController.completedPasses >= 1 && !this.railwayController.isAnyCrossingClosed()) {
        if (this.railwayClearedAt === null) {
          this.railwayClearedAt = t;
        }
        this.scenarioStageLabel = 'Stage 4/4 · Gates Open · Clearing Crossing Queues';
        this.scenarioProgressPct = Math.min(100, Math.round(75 + ((t - this.railwayClearedAt) / 6.0) * 25));
        if (t - this.railwayClearedAt >= 6.0) {
          this.finalizeScenarioSummary();
        }
      } else if (this.railwayController.stage === 'crossing') {
        this.scenarioStageLabel = 'Stage 3/4 · Train Passing · Road Traffic Halted';
        this.scenarioProgressPct = Math.min(72, Math.round(35 + t * 1.6));
      } else if (this.railwayController.stage === 'approaching') {
        this.scenarioStageLabel = 'Stage 2/4 · Warning Lights & Gates Lowering';
        this.scenarioProgressPct = Math.min(45, Math.round(15 + t * 2.0));
      } else {
        this.scenarioStageLabel = 'Stage 1/4 · Monitoring Rail Corridor';
        this.scenarioProgressPct = Math.min(60, Math.round(10 + t * 1.8));
      }
    }
  }

  private finalizeScenarioSummary(): void {
    this.scenarioCompleted = true;
    this.scenarioProgressPct = 100;
    const def = getScenarioDefinition(this.config.scenarioId);
    const snap = this.getMetricsSnapshot().metrics;
    const avgWait =
      this.waitSamplesCount > 0 ? this.waitSamplesSum / this.waitSamplesCount : snap.avgWaitTimeSec;

    let highlightLabel = 'Completed Trips';
    let highlightValue = `${this.completedTrips}`;
    let outcomeText = 'Traffic signals adapted smoothly to real-time queue demand.';

    if (this.config.scenarioId === 'rush_hour') {
      highlightLabel = 'Peak Avg Queue';
      highlightValue = `${this.peakQueueLength.toFixed(1)} veh/int`;
      outcomeText = `Peak congestion reached ${this.peakCongestionPct}% and recovered to ${snap.congestionPct}% via adaptive green extensions.`;
    } else if (this.config.scenarioId === 'emergency') {
      highlightLabel = 'Response Time';
      highlightValue = `${this.emergencyManager.responseTimeSec.toFixed(1)}s`;
      outcomeText = `Ambulance cleared ${this.emergencyManager.preemptedIntersections.size} signalized intersections safely and restored normal signal control.`;
    } else if (this.config.scenarioId === 'accident') {
      highlightLabel = 'Vehicles Rerouted';
      highlightValue = `${this.accidentManager.reroutedVehiclesCount}`;
      outcomeText = `Closed Midtown Blvd (cols 17–20), diverted ${this.accidentManager.reroutedVehiclesCount} vehicles via alternate arterials, and reopened cleanly.`;
    } else if (this.config.scenarioId === 'school_rush') {
      highlightLabel = 'Safe Crossings';
      highlightValue = `${this.pedestrianManager.schoolCompletedCrossings} school / ${this.pedestrianManager.completedCrossings} total`;
      outcomeText = 'Students crossed zebra markings under protected pedestrian phases with zero vehicle conflicts.';
    } else if (this.config.scenarioId === 'railway_crossing') {
      highlightLabel = 'Crossings Secured';
      highlightValue = `${this.railwayController.crossingsSecured.size} crossings`;
      outcomeText = 'Level crossing gates stopped N-S arterial traffic safely for the train and agents cleared residual queues.';
    }

    this.scenarioSummary = {
      scenarioId: this.config.scenarioId,
      scenarioName: def.name,
      durationSec: this.simTime,
      completedTrips: this.completedTrips,
      avgWaitSec: avgWait,
      peakCongestionPct: this.peakCongestionPct,
      finalCongestionPct: snap.congestionPct,
      peakQueueLength: this.peakQueueLength,
      highlightLabel,
      highlightValue,
      outcomeText,
    };
  }

  getMetricsSnapshot(): {
    metrics: SimulationMetricsSnapshot;
    agents: IntersectionAgentSnapshot[];
  } {
    const vehicles = this.vehicleController.vehicles;
    const activeVehicles = vehicles.length;
    let waitingVehicles = 0;
    let totalWait = 0;
    for (const v of vehicles) {
      totalWait += v.waitTime;
      if (v.speed < 0.35) waitingVehicles++;
    }

    const agents = this.intersectionController.getSnapshots();
    let totalQueue = 0;
    let busiestAgent = agents[0];
    let maxQueueSum = -1;
    for (const a of agents) {
      const q = a.nsQueue + a.ewQueue;
      totalQueue += q;
      if (a.emergencyPreempt || q > maxQueueSum) {
        if (a.emergencyPreempt) maxQueueSum = 999;
        else maxQueueSum = q;
        busiestAgent = a;
      }
    }

    const avgWaitTimeSec = activeVehicles > 0 ? totalWait / activeVehicles : 0;
    const avgQueueLength = agents.length > 0 ? totalQueue / agents.length : 0;

    const waitRatio = activeVehicles > 0 ? waitingVehicles / activeVehicles : 0;
    const congestionPct = Math.round(
      Math.min(100, waitRatio * 62 + Math.min(1, avgQueueLength / 4.5) * 38)
    );
    let congestionLevel: SimulationMetricsSnapshot['congestionLevel'] = 'Low';
    if (congestionPct >= 75) congestionLevel = 'Severe';
    else if (congestionPct >= 50) congestionLevel = 'Heavy';
    else if (congestionPct >= 25) congestionLevel = 'Moderate';

    let latestAgentNote = busiestAgent ? `${busiestAgent.id}: ${busiestAgent.reason}` : 'Adaptive control active';
    if (this.config.scenarioId === 'school_rush') {
      const sc = this.pedestrianManager.getSchoolCrossingStatus();
      if (sc.crossing > 0 || sc.waiting > 0) {
        latestAgentNote = `School crossings: ${sc.crossing} crossing, ${sc.waiting} waiting safely`;
      }
    } else if (this.config.scenarioId === 'accident' && this.accidentManager.active) {
      latestAgentNote = `Midtown (17–20, 12) closed · ${this.accidentManager.reroutedVehiclesCount} rerouted`;
    }

    return {
      metrics: {
        scenarioId: this.config.scenarioId,
        running: this.config.running,
        heatmapEnabled: this.config.heatmapEnabled,
        simTime: this.simTime,
        activeVehicles,
        waitingVehicles,
        avgWaitTimeSec,
        avgQueueLength,
        congestionLevel,
        congestionPct,
        activeAgents: agents.length,
        completedTrips: this.completedTrips,
        activePedestrians: this.pedestrianManager.getActivePedestrianCount(),
        emergencyStatus: this.emergencyManager.stage,
        emergencyDetail: this.emergencyManager.detail,
        accidentActive: this.accidentManager.active,
        accidentCleared: this.accidentManager.cleared,
        railwayStage: this.railwayController.stage,
        railwayDetail: this.railwayController.detail,
        latestAgentNote,
        scenarioStageLabel: this.scenarioStageLabel,
        scenarioProgressPct: this.scenarioProgressPct,
        scenarioCompleted: this.scenarioCompleted,
        scenarioSummary: this.scenarioSummary,
      },
      agents,
    };
  }

  private emitMetrics(force: boolean): void {
    if (!this.onMetrics) return;
    if (force) this.lastMetricsEmit = 0;
    const { metrics, agents } = this.getMetricsSnapshot();
    this.onMetrics(metrics, agents);
  }
}
