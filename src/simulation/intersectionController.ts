import type { Direction, TrafficLightPlacement } from '../city/types';
import type { CompiledLaneEdge, RoadGraph } from './roadGraph';
import { TrafficLightAgent, type IntersectionObservation } from './trafficLightAgent';
import type { IntersectionAgentSnapshot, SignalColor } from './types';

export interface VehicleObservationInput {
  id: string;
  edge: CompiledLaneEdge;
  s: number;
  speed: number;
  waitTime: number;
  x: number;
  z: number;
  isEmergency: boolean;
  routeEdgeIds: string[];
  routeIndex: number;
}

export interface EmergencyIntersectionRequest {
  intersectionId: string;
  axis: 'NS' | 'EW';
  distance: number;
}

export class IntersectionController {
  readonly agents = new Map<string, TrafficLightAgent>();
  readonly agentList: TrafficLightAgent[] = [];

  // Map from approach edge ID -> { intersectionId, axis, distTiles }
  private approachLookup = new Map<
    string,
    Array<{ intersectionId: string; axis: 'NS' | 'EW'; dir: Direction; distTiles: number }>
  >();

  // Map from intersectionId -> list of approach cell coordinates to check closures
  private intersectionApproachCells = new Map<
    string,
    { ns: Array<[number, number]>; ew: Array<[number, number]> }
  >();

  constructor(trafficLights: TrafficLightPlacement[], private roadGraph: RoadGraph) {
    const byId = new Map<
      string,
      { gx: number; gz: number; hasPed: boolean }
    >();
    for (const tl of trafficLights) {
      const existing = byId.get(tl.intersectionId);
      if (!existing) {
        byId.set(tl.intersectionId, {
          gx: tl.gx,
          gz: tl.gz,
          hasPed: tl.kind === 'pedestrian',
        });
      } else if (tl.kind === 'pedestrian') {
        existing.hasPed = true;
      }
    }

    let idx = 0;
    for (const [id, info] of byId.entries()) {
      // Stagger initial phases gently across adjacent intersections (green wave offset)
      const checkerboard = ((Math.round(info.gx / 5) + Math.round(info.gz / 5)) % 2) === 0;
      const initPhase = checkerboard ? 'NS_GREEN' : 'EW_GREEN';
      const initElapsed = (idx % 3) * 1.4;
      const agent = new TrafficLightAgent(id, info.gx, info.gz, info.hasPed, initPhase, initElapsed);
      this.agents.set(id, agent);
      this.agentList.push(agent);
      this.buildApproachCorridors(agent);
      idx++;
    }
  }

  private buildApproachCorridors(agent: TrafficLightAgent): void {
    const dirMap = this.roadGraph.intersectionIncomingEdges.get(agent.id);
    if (!dirMap) return;

    const nsCells: Array<[number, number]> = [];
    const ewCells: Array<[number, number]> = [];

    for (const [side, directEdges] of dirMap.entries()) {
      const axis: 'NS' | 'EW' = side === 'N' || side === 'S' ? 'NS' : 'EW';
      // Walk backwards up to 5 road tiles along straight incoming approaches
      let frontier: CompiledLaneEdge[] = [...directEdges];
      const visited = new Set<string>();

      for (let depth = 1; depth <= 5; depth++) {
        const nextFrontier: CompiledLaneEdge[] = [];
        for (const edge of frontier) {
          if (visited.has(edge.id) || edge.isIntersection) continue;
          visited.add(edge.id);

          let list = this.approachLookup.get(edge.id);
          if (!list) {
            list = [];
            this.approachLookup.set(edge.id, list);
          }
          list.push({ intersectionId: agent.id, axis, dir: edge.incomingDir, distTiles: depth });

          if (depth <= 3) {
            if (axis === 'NS') nsCells.push([edge.gx, edge.gz]);
            else ewCells.push([edge.gx, edge.gz]);
          }

          for (const prevId of edge.prevEdgeIds) {
            const prevEdge = this.roadGraph.edges.get(prevId);
            if (prevEdge && !prevEdge.isIntersection && prevEdge.incomingDir === edge.incomingDir) {
              nextFrontier.push(prevEdge);
            }
          }
        }
        frontier = nextFrontier;
        if (frontier.length === 0) break;
      }
    }

    this.intersectionApproachCells.set(agent.id, { ns: nsCells, ew: ewCells });
  }

  reset(): void {
    let idx = 0;
    for (const agent of this.agentList) {
      const checkerboard = ((Math.round(agent.gx / 5) + Math.round(agent.gz / 5)) % 2) === 0;
      agent.reset(checkerboard ? 'NS_GREEN' : 'EW_GREEN', (idx % 3) * 1.4);
      idx++;
    }
  }

  update(
    dt: number,
    vehicles: VehicleObservationInput[],
    pedRequestsByIntersection: Map<string, { count: number; maxWait: number }>,
    emergencyRequests: EmergencyIntersectionRequest[]
  ): void {
    const obsMap = new Map<string, IntersectionObservation>();
    for (const agent of this.agentList) {
      const cells = this.intersectionApproachCells.get(agent.id);
      const nsHasClosed = cells ? cells.ns.some(([gx, gz]) => this.roadGraph.hasClosedCell(gx, gz)) : false;
      const ewHasClosed = cells ? cells.ew.some(([gx, gz]) => this.roadGraph.hasClosedCell(gx, gz)) : false;
      const ped = pedRequestsByIntersection.get(agent.id);

      obsMap.set(agent.id, {
        nsQueue: 0,
        ewQueue: 0,
        nsApproaching: 0,
        ewApproaching: 0,
        nsTotalWait: 0,
        ewTotalWait: 0,
        nsMaxWait: 0,
        ewMaxWait: 0,
        nsDensity: 0,
        ewDensity: 0,
        pedWaiting: ped?.count ?? 0,
        pedMaxWait: ped?.maxWait ?? 0,
        emergencyAxis: null,
        emergencyDistance: Infinity,
        nsHasClosedApproach: nsHasClosed,
        ewHasClosedApproach: ewHasClosed,
      });
    }

    // Aggregate vehicle queue & wait observations
    for (const v of vehicles) {
      const entries = this.approachLookup.get(v.edge.id);
      if (!entries) continue;
      const isQueued = v.speed < 0.55;
      for (const entry of entries) {
        const obs = obsMap.get(entry.intersectionId);
        if (!obs) continue;
        if (entry.axis === 'NS') {
          if (isQueued) {
            obs.nsQueue++;
            obs.nsTotalWait += v.waitTime;
            if (v.waitTime > obs.nsMaxWait) obs.nsMaxWait = v.waitTime;
          } else {
            obs.nsApproaching++;
          }
          obs.nsDensity = Math.min(1, (obs.nsQueue + obs.nsApproaching * 0.6) / 8);
        } else {
          if (isQueued) {
            obs.ewQueue++;
            obs.ewTotalWait += v.waitTime;
            if (v.waitTime > obs.ewMaxWait) obs.ewMaxWait = v.waitTime;
          } else {
            obs.ewApproaching++;
          }
          obs.ewDensity = Math.min(1, (obs.ewQueue + obs.ewApproaching * 0.6) / 8);
        }
      }
    }

    // Apply emergency preemption requests (closest emergency wins)
    for (const req of emergencyRequests) {
      const obs = obsMap.get(req.intersectionId);
      if (!obs) continue;
      if (req.distance < obs.emergencyDistance) {
        obs.emergencyAxis = req.axis;
        obs.emergencyDistance = req.distance;
      }
    }

    // Update each independent intersection agent
    for (const agent of this.agentList) {
      agent.update(dt, obsMap.get(agent.id)!);
    }
  }

  getSignalColor(intersectionId: string, incomingDir: Direction): SignalColor {
    const agent = this.agents.get(intersectionId);
    if (!agent) return 'GREEN'; // Unsignalized
    return agent.getSignalForDirection(incomingDir);
  }

  isPedestrianWalk(intersectionId: string): boolean {
    const agent = this.agents.get(intersectionId);
    return agent ? agent.isPedestrianWalk() : false;
  }

  hasSignalizedIntersection(intersectionId: string): boolean {
    return this.agents.has(intersectionId);
  }

  getSnapshots(): IntersectionAgentSnapshot[] {
    return this.agentList.map((a) => a.getSnapshot());
  }
}
