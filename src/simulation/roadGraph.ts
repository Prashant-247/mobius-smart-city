import {
  BRIDGE_COLS,
  GRID_H,
  GRID_W,
  LANE_OFFSET,
  RAIL_ROW,
  TILE_SIZE,
  VIADUCT_END_COL,
  VIADUCT_ROW,
  VIADUCT_START_COL,
  Y_ASPHALT,
  Y_VIADUCT_SURFACE,
  cellKey,
  gridToWorldX,
  gridToWorldZ,
  type RoadNetworkData,
} from '../city/roadNetwork';
import type { Direction } from '../city/types';
import type { LaneEdge, LanePort } from './types';

const HALF_TILE = TILE_SIZE / 2;

const X_WEST_GROUND_EDGE = gridToWorldX(6) + HALF_TILE;
const X_WEST_DECK_START = gridToWorldX(8) + HALF_TILE;
const X_EAST_DECK_END = gridToWorldX(24) - HALF_TILE;
const X_EAST_GROUND_EDGE = gridToWorldX(26) - HALF_TILE;

export function getViaductSurfaceY(worldX: number): number {
  if (worldX <= X_WEST_GROUND_EDGE || worldX >= X_EAST_GROUND_EDGE) {
    return Y_ASPHALT;
  }
  if (worldX < X_WEST_DECK_START) {
    const t = (worldX - X_WEST_GROUND_EDGE) / (X_WEST_DECK_START - X_WEST_GROUND_EDGE);
    return Y_ASPHALT + t * (Y_VIADUCT_SURFACE - Y_ASPHALT);
  }
  if (worldX > X_EAST_DECK_END) {
    const t = (X_EAST_GROUND_EDGE - worldX) / (X_EAST_GROUND_EDGE - X_EAST_DECK_END);
    return Y_ASPHALT + t * (Y_VIADUCT_SURFACE - Y_ASPHALT);
  }
  return Y_VIADUCT_SURFACE;
}

function oppositeDir(d: Direction): Direction {
  if (d === 'N') return 'S';
  if (d === 'S') return 'N';
  if (d === 'E') return 'W';
  return 'E';
}

function dirDelta(d: Direction): [number, number] {
  if (d === 'N') return [0, -1];
  if (d === 'S') return [0, 1];
  if (d === 'E') return [1, 0];
  return [-1, 0];
}

function classifyManeuver(inDir: Direction, outDir: Direction): LaneEdge['maneuver'] {
  if (inDir === outDir) return 'straight';
  if (oppositeDir(inDir) === outDir) return 'uturn';
  // Clockwise: N -> E -> S -> W -> N is right turn
  if (
    (inDir === 'N' && outDir === 'E') ||
    (inDir === 'E' && outDir === 'S') ||
    (inDir === 'S' && outDir === 'W') ||
    (inDir === 'W' && outDir === 'N')
  ) {
    return 'right';
  }
  return 'left';
}

export function classifyDistrict(gx: number, gz: number): string {
  if (gz >= 22) return 'parks';
  if (gz >= 19 && gz <= 20) return 'bridge';
  if (gx >= 27) return 'industrial';
  if (gx >= 21 && gx <= 26 && gz >= 4 && gz <= 12) return 'hospital';
  if (gx >= 2 && gx <= 11 && gz >= 3 && gz <= 12) return 'education';
  if (gx >= 11 && gx <= 21 && gz >= 4 && gz <= 12) return 'downtown';
  if (gx >= 11 && gx <= 16 && gz >= 13 && gz <= 17) return 'railway';
  return 'residential';
}

export interface SamplePoint {
  x: number;
  y: number;
  z: number;
  s: number;
  ry: number;
  pitch: number;
}

export interface CompiledLaneEdge extends LaneEdge {
  samples: SamplePoint[];
  nextEdgeIds: string[];
  prevEdgeIds: string[];
}

function buildEdgeSamples(
  p0: [number, number, number],
  p1: [number, number, number],
  p2: [number, number, number],
  maneuver: LaneEdge['maneuver'],
  isViaduct: boolean
): { samples: SamplePoint[]; length: number } {
  const pts: Array<[number, number, number]> = [];

  if (maneuver === 'straight' || maneuver === 'ramp') {
    const steps = isViaduct ? 8 : 2;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = p0[0] + (p2[0] - p0[0]) * t;
      const z = p0[2] + (p2[2] - p0[2]) * t;
      const y = isViaduct ? getViaductSurfaceY(x) : p0[1];
      pts.push([x, y, z]);
    }
  } else if (maneuver === 'uturn') {
    // Cubic Hermite / semicircle loop inside dead-end cul-de-sac
    const steps = 12;
    const dx = p2[0] - p0[0];
    const dz = p2[2] - p0[2];
    const midX = (p0[0] + p2[0]) * 0.5;
    const midZ = (p0[2] + p2[2]) * 0.5;
    // Outward normal into the tile center
    const len = Math.hypot(dx, dz) || 1;
    // Rotate (dx, dz) by 90 deg toward tile interior (p1 gives interior center)
    const toCenterX = p1[0] - midX;
    const toCenterZ = p1[2] - midZ;
    const cLen = Math.hypot(toCenterX, toCenterZ) || 1;
    const ux = toCenterX / cLen;
    const uz = toCenterZ / cLen;
    const r = len * 0.5;
    const startAngle = Math.atan2(p0[2] - midZ, p0[0] - midX);
    const endAngle = Math.atan2(p2[2] - midZ, p2[0] - midX);
    // Determine sweep direction that passes through (mid + u * r)
    let delta = endAngle - startAngle;
    while (delta <= -Math.PI) delta += Math.PI * 2;
    while (delta > Math.PI) delta -= Math.PI * 2;
    const testMid = startAngle + delta * 0.5;
    const dot = Math.cos(testMid) * ux + Math.sin(testMid) * uz;
    if (dot < 0) {
      delta = delta > 0 ? delta - Math.PI * 2 : delta + Math.PI * 2;
    }

    // Lead-in straight 0.2m, semicircle arc, lead-out straight 0.2m
    pts.push(p0);
    const arcCenterX = midX + ux * 0.45;
    const arcCenterZ = midZ + uz * 0.45;
    for (let i = 0; i <= steps; i++) {
      const a = startAngle + (delta * i) / steps;
      const x = arcCenterX + Math.cos(a) * r;
      const z = arcCenterZ + Math.sin(a) * r;
      pts.push([x, p0[1], z]);
    }
    pts.push(p2);
  } else {
    // Quadratic Bezier for right / left turns
    const steps = 10;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const u = 1 - t;
      const x = u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0];
      const y = u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1];
      const z = u * u * p0[2] + 2 * u * t * p1[2] + t * t * p2[2];
      pts.push([x, y, z]);
    }
  }

  const samples: SamplePoint[] = [];
  let accumS = 0;
  for (let i = 0; i < pts.length; i++) {
    const cur = pts[i];
    if (i > 0) {
      const prev = pts[i - 1];
      accumS += Math.hypot(cur[0] - prev[0], cur[1] - prev[1], cur[2] - prev[2]);
    }
    const prevPt = pts[Math.max(0, i - 1)];
    const nextPt = pts[Math.min(pts.length - 1, i + 1)];
    const tx = nextPt[0] - prevPt[0];
    const ty = nextPt[1] - prevPt[1];
    const tz = nextPt[2] - prevPt[2];
    const horizLen = Math.hypot(tx, tz) || 1;
    const ry = Math.atan2(-tx, -tz);
    const pitch = Math.atan2(ty, horizLen);
    samples.push({
      x: cur[0],
      y: cur[1],
      z: cur[2],
      s: accumS,
      ry,
      pitch,
    });
  }

  return { samples, length: Math.max(accumS, 0.01) };
}

export function sampleEdgeAt(edge: CompiledLaneEdge, s: number): SamplePoint {
  const clamped = Math.max(0, Math.min(edge.length, s));
  const arr = edge.samples;
  if (arr.length === 1) return arr[0];

  for (let i = 0; i < arr.length - 1; i++) {
    const a = arr[i];
    const b = arr[i + 1];
    if (clamped <= b.s || i === arr.length - 2) {
      const span = Math.max(b.s - a.s, 1e-5);
      const t = Math.max(0, Math.min(1, (clamped - a.s) / span));
      // Shortest-angle interpolation for ry
      let dRy = b.ry - a.ry;
      while (dRy > Math.PI) dRy -= Math.PI * 2;
      while (dRy < -Math.PI) dRy += Math.PI * 2;
      return {
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        z: a.z + (b.z - a.z) * t,
        s: clamped,
        ry: a.ry + dRy * t,
        pitch: a.pitch + (b.pitch - a.pitch) * t,
      };
    }
  }
  return arr[arr.length - 1];
}

export class RoadGraph {
  readonly ports = new Map<string, LanePort>();
  readonly edges = new Map<string, CompiledLaneEdge>();
  readonly edgeList: CompiledLaneEdge[] = [];
  readonly edgesByCell = new Map<string, CompiledLaneEdge[]>();
  readonly intersectionIncomingEdges = new Map<string, Map<Direction, CompiledLaneEdge[]>>();
  readonly intersectionInternalEdges = new Map<string, CompiledLaneEdge[]>();
  readonly railCrossingEdgeIds = new Set<string>();
  readonly crosswalkEdgeIds = new Set<string>();

  private closedEdgeIds = new Set<string>();

  constructor(roadNetwork: RoadNetworkData) {
    this.build(roadNetwork);
  }

  private portId(
    gx: number,
    gz: number,
    level: 'ground' | 'viaduct',
    side: Direction,
    role: 'in' | 'out'
  ): string {
    return `${gx},${gz},${level},${side},${role}`;
  }

  private portCoords(
    gx: number,
    gz: number,
    level: 'ground' | 'viaduct',
    side: Direction,
    role: 'in' | 'out'
  ): { x: number; y: number; z: number; dir: Direction } {
    const cx = gridToWorldX(gx);
    const cz = gridToWorldZ(gz);

    // Direction of travel across this boundary
    const dir: Direction = role === 'out' ? side : oppositeDir(side);

    let x = cx;
    let z = cz;
    if (side === 'N') z = cz - HALF_TILE;
    else if (side === 'S') z = cz + HALF_TILE;
    else if (side === 'E') x = cx + HALF_TILE;
    else x = cx - HALF_TILE;

    // Right-hand lane offset based on movement direction
    if (dir === 'N') x = cx + LANE_OFFSET;
    else if (dir === 'S') x = cx - LANE_OFFSET;
    else if (dir === 'E') z = cz + LANE_OFFSET;
    else z = cz - LANE_OFFSET;

    const y = level === 'viaduct' ? getViaductSurfaceY(x) : Y_ASPHALT;
    return { x, y, z, dir };
  }

  private getOrCreatePort(
    gx: number,
    gz: number,
    level: 'ground' | 'viaduct',
    side: Direction,
    role: 'in' | 'out'
  ): LanePort {
    const id = this.portId(gx, gz, level, side, role);
    const existing = this.ports.get(id);
    if (existing) return existing;
    const coords = this.portCoords(gx, gz, level, side, role);
    const port: LanePort = {
      id,
      gx,
      gz,
      level,
      side,
      role,
      dir: coords.dir,
      x: coords.x,
      y: coords.y,
      z: coords.z,
    };
    this.ports.set(id, port);
    return port;
  }

  private build(roadNetwork: RoadNetworkData): void {
    const nodeMap = new Map<string, (typeof roadNetwork.nodes)[number]>();
    for (const n of roadNetwork.nodes) {
      nodeMap.set(cellKey(n.gx, n.gz), n);
    }

    const addEdge = (
      gx: number,
      gz: number,
      level: 'ground' | 'viaduct',
      entrySide: Direction,
      exitSide: Direction,
      isIntersection: boolean,
      intersectionId: string | null,
      isBridge: boolean,
      isCrosswalk: boolean,
      isRailCrossing: boolean
    ) => {
      const fromPort = this.getOrCreatePort(gx, gz, level, entrySide, 'in');
      const toPort = this.getOrCreatePort(gx, gz, level, exitSide, 'out');
      const inDir = fromPort.dir;
      const outDir = toPort.dir;
      const maneuver = level === 'viaduct' ? 'ramp' : classifyManeuver(inDir, outDir);

      const p0: [number, number, number] = [fromPort.x, fromPort.y, fromPort.z];
      const p2: [number, number, number] = [toPort.x, toPort.y, toPort.z];

      let p1: [number, number, number];
      if (maneuver === 'uturn') {
        p1 = [gridToWorldX(gx), fromPort.y, gridToWorldZ(gz)];
      } else if (maneuver === 'straight' || maneuver === 'ramp') {
        p1 = [(p0[0] + p2[0]) * 0.5, (p0[1] + p2[1]) * 0.5, (p0[2] + p2[2]) * 0.5];
      } else {
        // Intersection of entry tangent line and exit tangent line
        const ctrlX = inDir === 'N' || inDir === 'S' ? p0[0] : p2[0];
        const ctrlZ = inDir === 'N' || inDir === 'S' ? p2[2] : p0[2];
        p1 = [ctrlX, fromPort.y, ctrlZ];
      }

      const { samples, length } = buildEdgeSamples(p0, p1, p2, maneuver, level === 'viaduct');
      const districtTag = classifyDistrict(gx, gz);
      const isMajorArterial =
        gz === 7 || gz === 12 || gz === 17 || gz === 22 ||
        gx === 6 || gx === 11 || gx === 16 || gx === 21 || gx === 26;

      let speedLimit = isMajorArterial ? 4.6 : 3.6;
      if (level === 'viaduct' || isBridge) speedLimit = 5.4;
      if (isCrosswalk || (gx >= 6 && gx <= 11 && gz >= 6 && gz <= 8)) {
        speedLimit = Math.min(speedLimit, 3.3);
      }
      if (maneuver === 'left' || maneuver === 'right') speedLimit = 2.65;
      else if (maneuver === 'uturn') speedLimit = 1.75;

      const capacity = Math.max(1, Math.round(length / 1.15));
      const id = `e:${gx},${gz},${level}:${entrySide}->${exitSide}`;
      const edge: CompiledLaneEdge = {
        id,
        fromPortId: fromPort.id,
        toPortId: toPort.id,
        gx,
        gz,
        level,
        incomingDir: inDir,
        outgoingDir: outDir,
        maneuver,
        isIntersection,
        intersectionId,
        isBridge,
        isCrosswalk,
        isRailCrossing,
        isViaduct: level === 'viaduct',
        districtTag,
        speedLimit,
        capacity,
        length,
        p0,
        p1,
        p2,
        closed: false,
        nextEdgeIds: [],
        prevEdgeIds: [],
        samples,
      };
      this.edges.set(id, edge);
      this.edgeList.push(edge);

      const cKey = `${gx},${gz},${level}`;
      let arr = this.edgesByCell.get(cKey);
      if (!arr) {
        arr = [];
        this.edgesByCell.set(cKey, arr);
      }
      arr.push(edge);

      if (isRailCrossing) this.railCrossingEdgeIds.add(id);
      if (isCrosswalk) this.crosswalkEdgeIds.add(id);
      if (isIntersection && intersectionId) {
        let intList = this.intersectionInternalEdges.get(intersectionId);
        if (!intList) {
          intList = [];
          this.intersectionInternalEdges.set(intersectionId, intList);
        }
        intList.push(edge);
      }
    };

    // 1. Build ground road edges
    for (const node of roadNetwork.nodes) {
      const { gx, gz, connections, isIntersection, isBridge, isCrosswalk, isRailCrossing } = node;
      const intId = isIntersection ? `int-${gx}-${gz}` : null;

      if (connections.length === 1) {
        // Cul-de-sac / dead-end U-turn
        const only = connections[0];
        addEdge(gx, gz, 'ground', only, only, false, null, false, false, false);
        continue;
      }

      for (const entrySide of connections) {
        for (const exitSide of connections) {
          if (entrySide === exitSide) continue; // No mid-intersection U-turns
          addEdge(
            gx,
            gz,
            'ground',
            entrySide,
            exitSide,
            isIntersection,
            intId,
            isBridge,
            isCrosswalk,
            isRailCrossing
          );
        }
      }
    }

    // 2. Build viaduct edges (gz = 3, gx = 7..25)
    for (let gx = VIADUCT_START_COL; gx <= VIADUCT_END_COL; gx++) {
      addEdge(gx, VIADUCT_ROW, 'viaduct', 'W', 'E', false, null, false, false, false);
      addEdge(gx, VIADUCT_ROW, 'viaduct', 'E', 'W', false, null, false, false, false);
    }

    // 3. Stitch outgoing ports to neighboring incoming ports
    for (const edge of this.edgeList) {
      const toPort = this.ports.get(edge.toPortId)!;
      const [dx, dz] = dirDelta(toPort.side);
      const nx = toPort.gx + dx;
      const nz = toPort.gz + dz;
      const nextEntrySide = oppositeDir(toPort.side);

      let nextLevel: 'ground' | 'viaduct' = toPort.level;
      if (toPort.gx === 6 && toPort.gz === VIADUCT_ROW && toPort.side === 'E') {
        nextLevel = 'viaduct';
      } else if (toPort.gx === 26 && toPort.gz === VIADUCT_ROW && toPort.side === 'W') {
        nextLevel = 'viaduct';
      } else if (
        toPort.level === 'viaduct' &&
        ((toPort.gx === VIADUCT_START_COL && toPort.side === 'W') ||
          (toPort.gx === VIADUCT_END_COL && toPort.side === 'E'))
      ) {
        nextLevel = 'ground';
      }

      const targetInPortId = this.portId(nx, nz, nextLevel, nextEntrySide, 'in');
      const nextCellEdges = this.edgesByCell.get(`${nx},${nz},${nextLevel}`) ?? [];
      for (const candidate of nextCellEdges) {
        if (candidate.fromPortId === targetInPortId) {
          edge.nextEdgeIds.push(candidate.id);
          candidate.prevEdgeIds.push(edge.id);
        }
      }
    }

    // 4. Map incoming approach edges for each intersection
    for (const node of roadNetwork.intersections) {
      const intId = `int-${node.gx}-${node.gz}`;
      const dirMap = new Map<Direction, CompiledLaneEdge[]>();
      const internal = this.intersectionInternalEdges.get(intId) ?? [];
      for (const intEdge of internal) {
        const approachSide = oppositeDir(intEdge.incomingDir);
        for (const prevId of intEdge.prevEdgeIds) {
          const prevEdge = this.edges.get(prevId);
          if (!prevEdge) continue;
          let list = dirMap.get(approachSide);
          if (!list) {
            list = [];
            dirMap.set(approachSide, list);
          }
          if (!list.includes(prevEdge)) {
            list.push(prevEdge);
          }
        }
      }
      this.intersectionIncomingEdges.set(intId, dirMap);
    }

    // Sanity check for any dangling edges
    let dangling = 0;
    for (const e of this.edgeList) {
      if (e.nextEdgeIds.length === 0) dangling++;
    }
    if (dangling > 0) {
      console.warn(`[RoadGraph] Warning: ${dangling} edges have no outgoing connections`);
    }
  }

  setCellClosed(gx: number, gz: number, closed: boolean, level: 'ground' | 'viaduct' = 'ground'): void {
    const cellEdges = this.edgesByCell.get(`${gx},${gz},${level}`) ?? [];
    for (const edge of cellEdges) {
      edge.closed = closed;
      if (closed) this.closedEdgeIds.add(edge.id);
      else this.closedEdgeIds.delete(edge.id);
    }
  }

  clearAllClosures(): void {
    for (const id of this.closedEdgeIds) {
      const e = this.edges.get(id);
      if (e) e.closed = false;
    }
    this.closedEdgeIds.clear();
  }

  isEdgeClosed(edgeId: string): boolean {
    return this.closedEdgeIds.has(edgeId);
  }

  hasClosedCell(gx: number, gz: number): boolean {
    const cellEdges = this.edgesByCell.get(`${gx},${gz},ground`) ?? [];
    return cellEdges.some((e) => e.closed);
  }

  getSpawnableEdges(options?: {
    districtFilter?: string[];
    excludeClosed?: boolean;
    excludeIntersections?: boolean;
    excludeRailCrossings?: boolean;
    excludeCrosswalks?: boolean;
  }): CompiledLaneEdge[] {
    const res: CompiledLaneEdge[] = [];
    for (const e of this.edgeList) {
      if (options?.excludeClosed !== false && e.closed) continue;
      if (options?.excludeIntersections !== false && e.isIntersection) continue;
      if (options?.excludeRailCrossings !== false && e.isRailCrossing) continue;
      if (options?.excludeCrosswalks !== false && e.isCrosswalk) continue;
      if (e.maneuver === 'uturn') continue;
      if (options?.districtFilter && !options.districtFilter.includes(e.districtTag)) continue;
      res.push(e);
    }
    return res;
  }

  /**
   * Finds shortest valid lane-edge path from startEdgeId to goalEdgeId avoiding closed edges.
   * Returns edge IDs starting with startEdgeId and ending with goalEdgeId, or null if unreachable.
   */
  findRoute(
    startEdgeId: string,
    goalEdgeId: string,
    options?: {
      avoidClosed?: boolean;
      congestionCostByEdge?: Map<string, number>;
      maxIterations?: number;
    }
  ): string[] | null {
    const start = this.edges.get(startEdgeId);
    const goal = this.edges.get(goalEdgeId);
    if (!start || !goal) return null;
    if (startEdgeId === goalEdgeId) return [startEdgeId];

    const avoidClosed = options?.avoidClosed ?? true;
    if (avoidClosed && goal.closed) return null;

    const goalPos = goal.samples[0];
    const openSet = new Set<string>([startEdgeId]);
    const cameFrom = new Map<string, string>();
    const gScore = new Map<string, number>([[startEdgeId, 0]]);
    const fScore = new Map<string, number>([
      [
        startEdgeId,
        Math.hypot(goalPos.x - start.samples[0].x, goalPos.z - start.samples[0].z),
      ],
    ]);

    const maxIter = options?.maxIterations ?? 1800;
    let iter = 0;

    while (openSet.size > 0 && iter++ < maxIter) {
      // Pick lowest fScore in openSet
      let currentId = '';
      let bestF = Infinity;
      for (const id of openSet) {
        const f = fScore.get(id) ?? Infinity;
        if (f < bestF) {
          bestF = f;
          currentId = id;
        }
      }

      if (currentId === goalEdgeId) {
        const path: string[] = [currentId];
        while (cameFrom.has(currentId)) {
          currentId = cameFrom.get(currentId)!;
          path.push(currentId);
        }
        path.reverse();
        return path;
      }

      openSet.delete(currentId);
      const current = this.edges.get(currentId)!;
      const currentG = gScore.get(currentId) ?? Infinity;

      for (const nextId of current.nextEdgeIds) {
        const nextEdge = this.edges.get(nextId);
        if (!nextEdge) continue;
        if (avoidClosed && nextEdge.closed) continue;

        const turnPenalty = nextEdge.maneuver === 'left' ? 0.6 : nextEdge.maneuver === 'uturn' ? 4.0 : 0;
        const congCost = options?.congestionCostByEdge?.get(nextId) ?? 0;
        const tentativeG = currentG + nextEdge.length + turnPenalty + congCost;

        if (tentativeG < (gScore.get(nextId) ?? Infinity)) {
          cameFrom.set(nextId, currentId);
          gScore.set(nextId, tentativeG);
          const p = nextEdge.samples[0];
          const h = Math.hypot(goalPos.x - p.x, goalPos.z - p.z);
          fScore.set(nextId, tentativeG + h);
          openSet.add(nextId);
        }
      }
    }

    return null;
  }

  /**
   * Finds a straight/valid edge at (gx, gz) heading in direction `dir` (or any matching edge).
   */
  findEdgeAt(gx: number, gz: number, dir?: Direction, level: 'ground' | 'viaduct' = 'ground'): CompiledLaneEdge | null {
    const list = this.edgesByCell.get(`${gx},${gz},${level}`) ?? [];
    if (dir) {
      return (
        list.find((e) => e.incomingDir === dir && e.outgoingDir === dir) ??
        list.find((e) => e.incomingDir === dir) ??
        null
      );
    }
    return list[0] ?? null;
  }
}

export { BRIDGE_COLS, GRID_H, GRID_W, RAIL_ROW, VIADUCT_ROW };
