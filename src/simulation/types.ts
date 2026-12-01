import type { Direction } from '../city/types';

export type SignalColor = 'RED' | 'YELLOW' | 'GREEN';

export type IntersectionPhase =
  | 'NS_GREEN'
  | 'NS_YELLOW'
  | 'ALL_RED_TO_EW'
  | 'EW_GREEN'
  | 'EW_YELLOW'
  | 'ALL_RED_TO_NS'
  | 'PED_CROSSING'
  | 'PED_CLEARANCE';

export type VehicleKind =
  | 'carro'
  | 'carro_eletrico'
  | 'taxi'
  | 'onibus'
  | 'caminhao'
  | 'caminhao_lixo'
  | 'caminhao_pipa'
  | 'ambulancia'
  | 'caminhao_bombeiros'
  | 'policia';

export type ScenarioId =
  | 'normal'
  | 'rush_hour'
  | 'emergency'
  | 'accident'
  | 'school_rush'
  | 'railway_crossing';

export type EmergencyStage =
  | 'inactive'
  | 'emergency_active'
  | 'approaching_intersection'
  | 'signal_priority_granted'
  | 'route_cleared'
  | 'destination_reached';

export type RailwayStage = 'open' | 'approaching' | 'crossing' | 'clearing';

export interface ScenarioDefinition {
  id: ScenarioId;
  name: string;
  shortName: string;
  description: string;
  objective: string;
  defaultDensity: number; // 0..1
  defaultMaxVehicles: number;
  spawnIntervalSec: number;
  durationSec: number | null; // null if event-driven or continuous
  cameraPresetId?: string;
}

export interface ScenarioSummary {
  scenarioId: ScenarioId;
  scenarioName: string;
  durationSec: number;
  completedTrips: number;
  avgWaitSec: number;
  peakCongestionPct: number;
  finalCongestionPct: number;
  peakQueueLength: number;
  highlightLabel: string;
  highlightValue: string;
  outcomeText: string;
}

export interface SimulationConfig {
  scenarioId: ScenarioId;
  density: number; // 0.1..1.0
  maxVehicles: number; // 10..120
  speedMultiplier: number; // 0.5, 1, 2, 3
  running: boolean;
  heatmapEnabled: boolean;
}

export interface IntersectionAgentSnapshot {
  id: string;
  gx: number;
  gz: number;
  phase: IntersectionPhase;
  nsColor: SignalColor;
  ewColor: SignalColor;
  pedWalk: boolean;
  nsQueue: number;
  ewQueue: number;
  pedWaiting: number;
  emergencyPreempt: boolean;
  reason: string;
}

export interface SimulationMetricsSnapshot {
  scenarioId: ScenarioId;
  running: boolean;
  heatmapEnabled: boolean;
  simTime: number;
  activeVehicles: number;
  waitingVehicles: number;
  avgWaitTimeSec: number;
  avgQueueLength: number;
  congestionLevel: 'Low' | 'Moderate' | 'Heavy' | 'Severe';
  congestionPct: number;
  activeAgents: number;
  completedTrips: number;
  activePedestrians: number;
  emergencyStatus: EmergencyStage;
  emergencyDetail: string;
  accidentActive: boolean;
  accidentCleared: boolean;
  railwayStage: RailwayStage;
  railwayDetail: string;
  latestAgentNote: string;
  scenarioStageLabel: string;
  scenarioProgressPct: number;
  scenarioCompleted: boolean;
  scenarioSummary: ScenarioSummary | null;
}

export interface LanePort {
  id: string;
  gx: number;
  gz: number;
  level: 'ground' | 'viaduct';
  side: Direction;
  role: 'in' | 'out';
  dir: Direction; // movement heading across this boundary
  x: number;
  y: number;
  z: number;
}

export interface LaneEdge {
  id: string;
  fromPortId: string;
  toPortId: string;
  gx: number;
  gz: number;
  level: 'ground' | 'viaduct';
  incomingDir: Direction;
  outgoingDir: Direction;
  maneuver: 'straight' | 'left' | 'right' | 'uturn' | 'ramp';
  isIntersection: boolean;
  intersectionId: string | null;
  isBridge: boolean;
  isCrosswalk: boolean;
  isRailCrossing: boolean;
  isViaduct: boolean;
  districtTag: string;
  speedLimit: number;
  capacity: number;
  length: number;
  p0: [number, number, number];
  p1: [number, number, number]; // quadratic bezier control point
  p2: [number, number, number];
  closed: boolean;
  nextEdgeIds: string[];
}
