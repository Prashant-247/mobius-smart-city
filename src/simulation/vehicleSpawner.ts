import { sampleEdgeAt, type CompiledLaneEdge, type RoadGraph } from './roadGraph';
import type { ScenarioId, VehicleKind } from './types';
import { VEHICLE_SPECS, type VehicleController } from './vehicleController';

export class VehicleSpawner {
  private spawnTimer = 0;
  private randFn: () => number = Math.random;

  constructor(
    private roadGraph: RoadGraph,
    private vehicleController: VehicleController
  ) {}

  setRandomSource(fn: () => number): void {
    this.randFn = fn;
  }

  private rand(): number {
    return this.randFn();
  }

  reset(): void {
    this.spawnTimer = 0;
  }

  private pickVehicleKind(scenarioId: ScenarioId): VehicleKind {
    const kinds: VehicleKind[] = [
      'carro',
      'carro_eletrico',
      'taxi',
      'onibus',
      'caminhao',
      'caminhao_lixo',
      'caminhao_pipa',
      'policia',
      'caminhao_bombeiros',
    ];

    const weights = kinds.map((k) => {
      let w = VEHICLE_SPECS[k].weight;
      if (scenarioId === 'school_rush' && k === 'onibus') w *= 2.8;
      if (scenarioId === 'rush_hour' && (k === 'carro' || k === 'taxi' || k === 'onibus')) w *= 1.35;
      return w;
    });

    const total = weights.reduce((a, b) => a + b, 0);
    let r = this.rand() * total;
    for (let i = 0; i < kinds.length; i++) {
      r -= weights[i];
      if (r <= 0) return kinds[i];
    }
    return 'carro';
  }

  private pickWeightedEdge(
    candidates: CompiledLaneEdge[],
    scenarioId: ScenarioId,
    role: 'origin' | 'destination'
  ): CompiledLaneEdge {
    const weights = candidates.map((e) => {
      let w = 1.0;
      if (scenarioId === 'rush_hour') {
        if (e.districtTag === 'downtown' || e.districtTag === 'railway') w = role === 'destination' ? 4.0 : 2.2;
        else if (e.isBridge || e.isViaduct) w = 2.6;
        else if (e.districtTag === 'residential') w = role === 'origin' ? 2.8 : 1.0;
      } else if (scenarioId === 'school_rush') {
        if (e.districtTag === 'education') w = 4.8;
        else if (e.gx >= 5 && e.gx <= 12 && e.gz >= 5 && e.gz <= 13) w = 3.2;
      } else if (scenarioId === 'accident') {
        if (e.districtTag === 'downtown' || e.districtTag === 'hospital' || e.districtTag === 'railway') {
          w = 3.4;
        }
      } else if (scenarioId === 'railway_crossing') {
        if (
          (e.gx === 6 || e.gx === 11 || e.gx === 16 || e.gx === 21 || e.gx === 26) &&
          (e.incomingDir === 'N' || e.incomingDir === 'S')
        ) {
          w = 4.2;
        }
      }
      return w;
    });

    const total = weights.reduce((a, b) => a + b, 0);
    let r = this.rand() * total;
    for (let i = 0; i < candidates.length; i++) {
      r -= weights[i];
      if (r <= 0) return candidates[i];
    }
    return candidates[0];
  }

  trySpawnOne(scenarioId: ScenarioId): boolean {
    const candidates = this.roadGraph.getSpawnableEdges({
      excludeClosed: true,
      excludeIntersections: true,
      excludeRailCrossings: true,
    });
    if (candidates.length < 4) return false;

    const kind = this.pickVehicleKind(scenarioId);
    const spec = VEHICLE_SPECS[kind];

    for (let attempt = 0; attempt < 10; attempt++) {
      const startEdge = this.pickWeightedEdge(candidates, scenarioId, 'origin');
      const startS = Math.min(startEdge.length * 0.45, 0.8);
      const pt = sampleEdgeAt(startEdge, startS);

      if (!this.vehicleController.isSpaceClearForSpawn(pt.x, pt.y, pt.z, spec.halfLength, 0.75)) {
        continue;
      }

      // Avoid spawning directly behind an already-congested or intersection-blocked entry
      const nextEdgeId = startEdge.nextEdgeIds[0];
      let edgeLoad = 0;
      let downstreamStopped = false;
      for (const existing of this.vehicleController.vehicles) {
        if (existing.edge.id === startEdge.id) edgeLoad++;
        if (nextEdgeId && existing.edge.id === nextEdgeId && existing.speed < 0.5) {
          downstreamStopped = true;
        }
      }
      if (edgeLoad >= startEdge.capacity || downstreamStopped) {
        continue;
      }

      // Pick a reasonably distant destination edge
      let goalEdge = this.pickWeightedEdge(candidates, scenarioId, 'destination');
      for (let gTry = 0; gTry < 6; gTry++) {
        const g = this.pickWeightedEdge(candidates, scenarioId, 'destination');
        const dist = Math.hypot(g.gx - startEdge.gx, g.gz - startEdge.gz);
        if (dist >= 7) {
          goalEdge = g;
          break;
        }
      }
      if (goalEdge.id === startEdge.id) continue;

      const route = this.roadGraph.findRoute(startEdge.id, goalEdge.id, { avoidClosed: true });
      if (!route || route.length < 4) continue;

      const veh = this.vehicleController.spawnVehicle({
        kind,
        routeEdgeIds: route,
        startS,
        initialSpeed: spec.baseSpeed * 0.55,
      });
      if (veh) return true;
    }

    return false;
  }

  seedInitialTraffic(scenarioId: ScenarioId, targetCount: number): void {
    const initialBatch = Math.max(4, Math.round(targetCount * 0.42));
    let spawned = 0;
    for (let i = 0; i < initialBatch * 3 && spawned < initialBatch; i++) {
      if (this.trySpawnOne(scenarioId)) spawned++;
    }
  }

  update(
    dt: number,
    scenarioId: ScenarioId,
    targetCount: number,
    spawnIntervalSec: number,
    congestionPct = 0
  ): void {
    const current = this.vehicleController.vehicles.length;
    if (current >= targetCount) {
      this.spawnTimer = 0;
      return;
    }

    // Dynamic spawn pacing: faster when under target, naturally throttled under severe congestion
    const deficitRatio = (targetCount - current) / Math.max(targetCount, 1);
    const congestionSlowdown = congestionPct > 70 ? 1.45 : 1.0;
    const effectiveInterval = Math.max(
      0.18,
      spawnIntervalSec * (1 - deficitRatio * 0.55) * congestionSlowdown
    );
    this.spawnTimer += dt;

    if (this.spawnTimer >= effectiveInterval) {
      this.spawnTimer = 0;
      this.trySpawnOne(scenarioId);
    }
  }
}
