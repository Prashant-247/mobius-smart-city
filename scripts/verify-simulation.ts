import { createRequire } from 'node:module';
import path from 'node:path';
import { buildSync } from 'esbuild';
import * as THREE from 'three';

const require = createRequire(import.meta.url);
const root = process.cwd();

const bundle = buildSync({
  entryPoints: [path.join(root, 'src/simulation/simulationEngine.ts'), path.join(root, 'src/city/cityLayout.ts')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  outdir: path.join(root, '.tmp-verify'),
  write: false,
});

function loadBundledModule(index: number): Record<string, unknown> {
  const mod = { exports: {} as Record<string, unknown> };
  const fn = new Function('exports', 'require', 'module', bundle.outputFiles[index].text);
  fn(mod.exports, require, mod);
  return mod.exports;
}

const simMod = loadBundledModule(0);
const layoutMod = loadBundledModule(1);

const SimulationEngine = simMod.SimulationEngine as new (
  bp: unknown,
  assetCache: unknown,
  railwayHandles: unknown
) => {
  roadGraph: {
    edgeList: Array<{ id: string; gx: number; gz: number; nextEdgeIds: string[]; closed: boolean }>;
    hasClosedCell: (gx: number, gz: number) => boolean;
  };
  intersectionController: {
    agentList: Array<{
      id: string;
      phase: string;
      getSignalForDirection: (d: 'N' | 'S' | 'E' | 'W') => string;
      isPedestrianWalk: () => boolean;
    }>;
  };
  vehicleController: {
    vehicles: Array<{
      id: string;
      kind: string;
      x: number;
      y: number;
      z: number;
      halfLength: number;
      speed: number;
      isEmergency: boolean;
      edge: { id: string; gx: number; gz: number; level: string; isIntersection: boolean; intersectionId: string | null; incomingDir: 'N' | 'S' | 'E' | 'W'; isRailCrossing: boolean; closed: boolean };
    }>;
  };
  pedestrianManager: {
    peds: Array<{
      state: string;
      progress: number;
      spot: { gx: number; gz: number; schoolPriority: boolean };
    }>;
  };
  railwayController: {
    isCrossingBlocked: (gx: number) => boolean;
    stage: string;
  };
  emergencyManager: {
    stage: string;
    detail: string;
  };
  accidentManager: {
    active: boolean;
    cleared: boolean;
  };
  heatmap: {
    isEnabled: () => boolean;
    group: { visible: boolean };
    laneSlots: Array<{ edge: { id: string; closed: boolean }; smoothedScore: number }>;
  };
  setHeatmapEnabled: (enabled: boolean) => void;
  loadScenario: (id: string) => void;
  resetScenario: () => void;
  toggleAccidentClear: () => void;
  update: (dt: number) => void;
  getMetricsSnapshot: () => {
    metrics: {
      scenarioId: string;
      simTime: number;
      activeVehicles: number;
      waitingVehicles: number;
      avgWaitTimeSec: number;
      avgQueueLength: number;
      congestionLevel: string;
      congestionPct: number;
      activeAgents: number;
      completedTrips: number;
      activePedestrians: number;
      emergencyStatus: string;
      accidentActive: boolean;
      railwayStage: string;
      scenarioCompleted: boolean;
      scenarioSummary: {
        highlightLabel: string;
        highlightValue: string;
        completedTrips: number;
      } | null;
    };
  };
};

const generateCityBlueprint = layoutMod.generateCityBlueprint as () => {
  buildings: Array<{ gx: number; gz: number; size: number }>;
  roadNetwork: {
    asphaltMask: boolean[][];
  };
};

// Minimal mock assetCache & railwayHandles for headless Three.js scene graph
const dummyTemplate = new THREE.Group();
dummyTemplate.add(new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.8), new THREE.MeshStandardMaterial()));

const mockAssetCache = {
  getCached: () => dummyTemplate,
  instantiate: (_key: string, x: number, y: number, z: number, ry: number) => {
    const g = dummyTemplate.clone(true);
    g.position.set(x, y, z);
    g.rotation.y = ry;
    return g;
  },
};

const bp = generateCityBlueprint();
const buildingCells = new Set<string>();
for (const b of bp.buildings) {
  for (let dx = 0; dx < b.size; dx++) {
    for (let dz = 0; dz < b.size; dz++) {
      buildingCells.add(`${b.gx + dx},${b.gz + dz}`);
    }
  }
}

const dummyTrain = new THREE.Group();
const lampMat = new THREE.MeshStandardMaterial();
const gates = [1, 6, 11, 16, 21, 26, 30].flatMap((gx) =>
  ([-1, 1] as const).map((side) => ({
    gx,
    side,
    arm: new THREE.Group(),
    lampA: new THREE.Mesh(),
    lampB: new THREE.Mesh(),
  }))
);

const mockRailwayHandles = {
  gates,
  passengerTrain: dummyTrain,
  passengerTrainHomeX: -4,
  lampOnMat: lampMat,
  lampOffMat: lampMat,
};

const sim = new SimulationEngine(bp, mockAssetCache, mockRailwayHandles);

const errors: string[] = [];
function assert(cond: boolean, msg: string) {
  if (!cond) errors.push(msg);
}

// 1. Road Graph connectivity check
const dangling = sim.roadGraph.edgeList.filter((e) => e.nextEdgeIds.length === 0);
assert(dangling.length === 0, `Found ${dangling.length} dangling lane edges`);
assert(sim.intersectionController.agentList.length === 18, `Expected 18 signal agents, got ${sim.intersectionController.agentList.length}`);

function checkSafetyInvariants(label: string) {
  // Signal safety: never conflicting greens or ped walk during vehicle green/yellow
  for (const agent of sim.intersectionController.agentList) {
    const ns = agent.getSignalForDirection('N');
    const ew = agent.getSignalForDirection('E');
    const walk = agent.isPedestrianWalk();
    if (ns !== 'RED' && ew !== 'RED') {
      errors.push(`[${label}] Conflicting signal at ${agent.id}: NS=${ns}, EW=${ew}`);
    }
    if (walk && (ns !== 'RED' || ew !== 'RED')) {
      errors.push(`[${label}] Ped walk active during vehicle ${ns}/${ew} at ${agent.id}`);
    }
  }

  // Vehicles: never inside buildings, never severe overlap, never on closed cells
  const vehs = sim.vehicleController.vehicles;
  for (let i = 0; i < vehs.length; i++) {
    const v = vehs[i];
    if (v.edge.level === 'ground' && buildingCells.has(`${v.edge.gx},${v.edge.gz}`)) {
      errors.push(`[${label}] Vehicle ${v.id} inside building cell (${v.edge.gx},${v.edge.gz})`);
    }
    if (v.edge.closed) {
      errors.push(`[${label}] Vehicle ${v.id} entered closed edge (${v.edge.gx},${v.edge.gz})`);
    }
    for (let j = i + 1; j < vehs.length; j++) {
      const o = vehs[j];
      if (Math.abs(v.y - o.y) > 0.7) continue;
      const dist = Math.hypot(v.x - o.x, v.z - o.z);
      if (dist < 0.45) {
        errors.push(`[${label}] Vehicle overlap dist=${dist.toFixed(2)} between ${v.kind} and ${o.kind}`);
      }
    }
  }
}

function runSteps(seconds: number, label: string, onTick?: () => void) {
  const dt = 0.05;
  const steps = Math.round(seconds / dt);
  for (let s = 0; s < steps; s++) {
    sim.update(dt);
    checkSafetyInvariants(label);
    onTick?.();
  }
}

// Test 0: Frame-rate independence (50Hz vs 125Hz yields identical deterministic state)
sim.loadScenario('normal');
for (let i = 0; i < 400; i++) sim.update(0.025); // 10.0s @ 40Hz
const snap40 = sim.getMetricsSnapshot().metrics;
const firstVeh40 = sim.vehicleController.vehicles[0];
const pos40 = firstVeh40 ? `${firstVeh40.x.toFixed(4)},${firstVeh40.z.toFixed(4)}` : 'none';

sim.loadScenario('normal');
for (let i = 0; i < 1000; i++) sim.update(0.01); // 10.0s @ 100Hz
const snap100 = sim.getMetricsSnapshot().metrics;
const firstVeh100 = sim.vehicleController.vehicles[0];
const pos100 = firstVeh100 ? `${firstVeh100.x.toFixed(4)},${firstVeh100.z.toFixed(4)}` : 'none';
assert(Math.abs(snap40.simTime - snap100.simTime) < 1e-6, `SimTime drifted between frame rates: ${snap40.simTime} vs ${snap100.simTime}`);
assert(pos40 === pos100, `Vehicle positions differed between 40Hz (${pos40}) and 100Hz (${pos100})`);

// Test Scenario 1: Normal + Heatmap Toggle
sim.loadScenario('normal');
sim.setHeatmapEnabled(true);
assert(sim.heatmap.isEnabled() && sim.heatmap.group.visible, 'Heatmap should be visible when enabled');
runSteps(46, 'normal');
const normalSnap = sim.getMetricsSnapshot().metrics;
assert(normalSnap.activeVehicles >= 18, `Normal activeVehicles too low: ${normalSnap.activeVehicles}`);
assert(normalSnap.completedTrips > 0, `Normal should complete trips, got ${normalSnap.completedTrips}`);
assert(normalSnap.scenarioCompleted && normalSnap.scenarioSummary !== null, 'Normal should produce checkpoint summary by 46s');
const activeHeatSlots = sim.heatmap.laneSlots.filter((l) => l.smoothedScore > 0.05).length;
assert(activeHeatSlots >= 10, `Heatmap should measure non-zero congestion on active lanes, got ${activeHeatSlots}`);
sim.setHeatmapEnabled(false);
assert(!sim.heatmap.isEnabled() && !sim.heatmap.group.visible, 'Heatmap should hide cleanly when disabled');

// Test Scenario 2: Rush Hour (surge -> peak -> recovery -> summary)
sim.loadScenario('rush_hour');
sim.setHeatmapEnabled(true);
let peakRushVehs = 0;
runSteps(53, 'rush_hour', () => {
  const count = sim.vehicleController.vehicles.length;
  if (count > peakRushVehs) peakRushVehs = count;
});
const rushSnap = sim.getMetricsSnapshot().metrics;
assert(peakRushVehs > normalSnap.activeVehicles + 20, `Rush hour peak should be significantly higher (${peakRushVehs} vs ${normalSnap.activeVehicles})`);
assert(rushSnap.scenarioCompleted && rushSnap.scenarioSummary !== null, 'Rush hour should complete with summary');

// Test Scenario 3: Emergency Ambulance
sim.loadScenario('emergency');
const seenStages = new Set<string>();
let ambArrivalSec = -1;
runSteps(30, 'emergency', () => {
  seenStages.add(sim.emergencyManager.stage);
  if (ambArrivalSec < 0 && sim.emergencyManager.stage === 'destination_reached') {
    ambArrivalSec = sim.getMetricsSnapshot().metrics.simTime;
  }
});
const emSnap = sim.getMetricsSnapshot().metrics;
assert(seenStages.has('emergency_active') || seenStages.has('approaching_intersection'), `Emergency never activated: ${Array.from(seenStages)}`);
assert(seenStages.has('signal_priority_granted') || seenStages.has('route_cleared'), `Emergency never got signal priority: ${Array.from(seenStages)}`);
assert(seenStages.has('destination_reached'), `Ambulance did not reach destination within 30s (stages: ${Array.from(seenStages)})`);
assert(emSnap.scenarioCompleted && emSnap.scenarioSummary !== null, 'Emergency scenario should complete upon destination arrival');

// Test Scenario 4: Accident & Road Closure (starts open -> closes at 4s -> reroutes -> reopens at 28s -> summary at 36s)
sim.loadScenario('accident');
assert(!sim.roadGraph.hasClosedCell(18, 12), 'Accident should start pre-incident open');
let sawClosedDuringAccident = false;
let closedHeatSlotMarked = false;
runSteps(37, 'accident', () => {
  if (sim.roadGraph.hasClosedCell(18, 12)) {
    sawClosedDuringAccident = true;
    if (sim.heatmap.laneSlots.some((s) => s.edge.closed && s.smoothedScore === 1)) {
      closedHeatSlotMarked = true;
    }
  }
});
const accSnap = sim.getMetricsSnapshot().metrics;
assert(sawClosedDuringAccident, 'Accident should close (18,12) during event timeline');
assert(closedHeatSlotMarked, 'Heatmap should mark closed road slots distinctively');
assert(!sim.roadGraph.hasClosedCell(18, 12), 'Accident should reopen road by completion');
assert(accSnap.scenarioCompleted && accSnap.scenarioSummary !== null, 'Accident should complete with summary');
assert(accSnap.completedTrips > 0, 'Traffic should reroute and complete trips during accident');

// Test Scenario 5: School Rush & Pedestrians
sim.loadScenario('school_rush');
let sawCrossing = false;
let pedVehicleConflict = false;
runSteps(39, 'school_rush', () => {
  for (const p of sim.pedestrianManager.peds) {
    if (p.state === 'CROSSING' && p.progress > 0.2 && p.progress < 0.8) {
      sawCrossing = true;
      const vehOnTile = sim.vehicleController.vehicles.some(
        (v) => v.edge.level === 'ground' && v.edge.gx === p.spot.gx && v.edge.gz === p.spot.gz
      );
      if (vehOnTile) pedVehicleConflict = true;
    }
  }
});
const schoolSnap = sim.getMetricsSnapshot().metrics;
assert(sawCrossing, 'School rush pedestrians never crossed');
assert(!pedVehicleConflict, 'Pedestrian crossed while vehicle was on crosswalk tile!');
assert(schoolSnap.scenarioCompleted && schoolSnap.scenarioSummary !== null, 'School rush should complete with summary');

// Test Scenario 6: Railway Crossing
sim.loadScenario('railway_crossing');
let sawGateBlocked = false;
let railTrainCollision = false;
const prevOnRail = new Set<string>();
let enteredClosedGate = false;
runSteps(35, 'railway_crossing', () => {
  const trainX = dummyTrain.position.x;
  const curOnRail = new Set<string>();
  for (const v of sim.vehicleController.vehicles) {
    if (v.edge.isRailCrossing) {
      curOnRail.add(v.id);
      const cx = (v.edge.gx - 15.5) * 2;
      if (Math.abs(trainX - cx) < 4.4) {
        railTrainCollision = true;
      }
      if (!prevOnRail.has(v.id) && sim.railwayController.isCrossingBlocked(v.edge.gx)) {
        const gate = gates.find((g) => g.gx === v.edge.gx);
        if (gate && Math.abs(gate.arm.rotation.z) < 0.65) {
          enteredClosedGate = true;
        }
      }
    }
  }
  prevOnRail.clear();
  for (const id of curOnRail) prevOnRail.add(id);

  for (const gx of [1, 6, 11, 16, 21, 26, 30]) {
    if (sim.railwayController.isCrossingBlocked(gx)) {
      sawGateBlocked = true;
    }
  }
});
const railSnap = sim.getMetricsSnapshot().metrics;
assert(sawGateBlocked, 'Railway crossing gates never closed in railway_crossing scenario');
assert(!railTrainCollision, 'Vehicle occupied rail crossing while train was passing!');
assert(!enteredClosedGate, 'Vehicle entered railway crossing after gate closed!');
assert(railSnap.scenarioCompleted && railSnap.scenarioSummary !== null, 'Railway crossing should complete with summary');

// Test Scenario Replay & Reproducibility
sim.resetScenario();
const resetSnap = sim.getMetricsSnapshot().metrics;
assert(resetSnap.completedTrips === 0 && !resetSnap.scenarioCompleted, 'Reset should clear completedTrips and scenarioCompleted');

console.log('MOBIUS Phase 3 Simulation Verification');
console.log('--------------------------------------');
console.log(`Road Edges:        ${sim.roadGraph.edgeList.length} (0 dangling: ${dangling.length === 0})`);
console.log(`Frame-Rate Indep:  40Hz==100Hz (${pos40 === pos100})`);
console.log(`Signal Agents:     ${sim.intersectionController.agentList.length}`);
console.log(`Normal Scenario:   summary=${normalSnap.scenarioSummary?.highlightValue}, completed=${normalSnap.completedTrips}`);
console.log(`Rush Hour Peak:    vehs=${peakRushVehs}, summary=${rushSnap.scenarioSummary?.highlightValue}`);
console.log(`Emergency Stages:  ${Array.from(seenStages).join(' -> ')} (${emSnap.scenarioSummary?.highlightValue})`);
console.log(`Accident Reroute:  ${accSnap.scenarioSummary?.highlightValue}, trips=${accSnap.completedTrips}`);
console.log(`School Crossings:  ${schoolSnap.scenarioSummary?.highlightValue}, safe=${!pedVehicleConflict}`);
console.log(`Railway Crossing:  ${railSnap.scenarioSummary?.highlightValue}, noCollision=${!railTrainCollision}, gateObeyed=${!enteredClosedGate}`);
console.log(`Heatmap Active:    ${activeHeatSlots} lanes measured, closedMarked=${closedHeatSlotMarked}`);
console.log(`Errors:            ${errors.length}`);

if (errors.length > 0) {
  console.error('\nVerification Failures:\n' + errors.slice(0, 15).join('\n'));
  process.exit(1);
}
console.log('\nAll simulation invariants and 6 scenarios passed!');
