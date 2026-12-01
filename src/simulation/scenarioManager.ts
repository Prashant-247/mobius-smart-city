import type { ScenarioDefinition, ScenarioId } from './types';

export const SCENARIOS: ScenarioDefinition[] = [
  {
    id: 'normal',
    name: 'Normal City Traffic',
    shortName: '1. Normal',
    description: 'Balanced citywide flow with adaptive queue-responsive signals.',
    objective: 'Maintain smooth multi-district flow under adaptive signal control.',
    defaultDensity: 0.5,
    defaultMaxVehicles: 70,
    spawnIntervalSec: 0.65,
    durationSec: 45,
    cameraPresetId: 'overview',
  },
  {
    id: 'rush_hour',
    name: 'Rush Hour Congestion',
    shortName: '2. Rush Hour',
    description: 'Surge into downtown & bridges; agents extend green phases to recover.',
    objective: 'Absorb peak rush-hour demand and drain downtown queues.',
    defaultDensity: 0.55,
    defaultMaxVehicles: 100,
    spawnIntervalSec: 0.22,
    durationSec: 52,
    cameraPresetId: 'downtown',
  },
  {
    id: 'emergency',
    name: 'Ambulance Priority',
    shortName: '3. Ambulance',
    description: 'Hospital ambulance dispatch with green-wave intersection preemption.',
    objective: 'Clear conflicting traffic safely and minimize emergency response time.',
    defaultDensity: 0.55,
    defaultMaxVehicles: 72,
    spawnIntervalSec: 0.55,
    durationSec: null,
    cameraPresetId: 'hospital',
  },
  {
    id: 'accident',
    name: 'Accident & Closure',
    shortName: '4. Accident',
    description: 'Midtown collision closes road segment; vehicles reroute until cleared.',
    objective: 'Close incident block, reroute flow via detours, then reopen cleanly.',
    defaultDensity: 0.68,
    defaultMaxVehicles: 80,
    spawnIntervalSec: 0.42,
    durationSec: 36,
    cameraPresetId: 'commercial',
  },
  {
    id: 'school_rush',
    name: 'School Rush & Crossings',
    shortName: '5. School Rush',
    description: 'Campus bus & student surge with pedestrian-safe crossing phases.',
    objective: 'Complete student crossings safely without vehicle conflicts.',
    defaultDensity: 0.65,
    defaultMaxVehicles: 76,
    spawnIntervalSec: 0.48,
    durationSec: 38,
    cameraPresetId: 'education',
  },
  {
    id: 'railway_crossing',
    name: 'Railway Crossing',
    shortName: '6. Railway',
    description: 'Train lowers crossing gates, halts N-S traffic, then agents clear queues.',
    objective: 'Secure all grade crossings during train pass and recover queues.',
    defaultDensity: 0.62,
    defaultMaxVehicles: 76,
    spawnIntervalSec: 0.48,
    durationSec: null,
    cameraPresetId: 'railway',
  },
];

export const SCENARIO_SEEDS: Record<ScenarioId, number> = {
  normal: 1013,
  rush_hour: 2027,
  emergency: 3037,
  accident: 4049,
  school_rush: 5051,
  railway_crossing: 6067,
};

export function getScenarioDefinition(id: ScenarioId): ScenarioDefinition {
  return SCENARIOS.find((s) => s.id === id) ?? SCENARIOS[0];
}
