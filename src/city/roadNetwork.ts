import type { Direction, PlacedModel } from './types';

export const GRID_W = 32;
export const GRID_H = 29;
export const TILE_SIZE = 2.0;

export const Y_GRASS = 0.0;
export const Y_ASPHALT = 0.04;
export const Y_SIDEWALK = 0.07;
export const Y_VIADUCT_DECK = 1.65;
export const Y_VIADUCT_SURFACE = 1.69;
export const LANE_OFFSET = 0.33;
export const CURB_OFFSET = 0.83;

export const BRIDGE_COLS = [6, 16, 26] as const;
export const RIVER_ROWS = [19, 20] as const;
export const RAIL_ROW = 14;
export const VIADUCT_ROW = 3;
export const VIADUCT_START_COL = 7; // ramp rises at 7..8 from ground (6,3)
export const VIADUCT_END_COL = 25; // ramp descends at 24..25 to ground (26,3)

export function gridToWorldX(gx: number): number {
  return (gx - (GRID_W - 1) / 2) * TILE_SIZE;
}

export function gridToWorldZ(gz: number): number {
  return (gz - (GRID_H - 1) / 2) * TILE_SIZE;
}

export function lotCenterToWorld(gx: number, gz: number, size = 1): { x: number; z: number } {
  const cx = gx + (size - 1) / 2;
  const cz = gz + (size - 1) / 2;
  return { x: gridToWorldX(cx), z: gridToWorldZ(cz) };
}

export interface RoadNode {
  gx: number;
  gz: number;
  x: number;
  z: number;
  connections: Direction[];
  isIntersection: boolean;
  isBridge: boolean;
  isCrosswalk: boolean;
  isRailCrossing: boolean;
}

export interface RoadNetworkData {
  asphaltMask: boolean[][];
  crosswalkSet: Set<string>;
  railCrossingSet: Set<string>;
  riverSet: Set<string>;
  bridgeSet: Set<string>;
  tiles: PlacedModel[];
  nodes: RoadNode[];
  intersections: RoadNode[];
}

export function cellKey(gx: number, gz: number): string {
  return `${gx},${gz}`;
}

export function isAsphaltCoordinate(gx: number, gz: number): boolean {
  if (gx < 0 || gx >= GRID_W || gz < 0 || gz >= GRID_H) return false;

  // East-West arterials & loops
  if (gz === 1 && gx >= 11 && gx <= 21) return true;
  if (gz === VIADUCT_ROW && ((gx >= 1 && gx <= 6) || (gx >= 26 && gx <= 30))) return true;
  if (gz === 7 && gx >= 1 && gx <= 30) return true;
  if (gz === 12 && gx >= 1 && gx <= 30) return true;
  if (gz === 17 && gx >= 1 && gx <= 30) return true;
  if (gz === 22 && gx >= 2 && gx <= 29) return true;
  if (gz === 27 && gx >= 2 && gx <= 29) return true;

  // Neighborhood cul-de-sac street in West Residential
  if (gz === 9 && gx >= 1 && gx <= 4) return true;
  // Local access street in North-East Mixed-Use
  if (gz === 5 && gx >= 21 && gx <= 26) return true;

  // North-South arterials & ring roads
  if (gx === 1 && gz >= 3 && gz <= 17) return true;
  if (gx === 2 && gz >= 22 && gz <= 27) return true;
  if (gx === 6 && gz >= 3 && gz <= 27) return true;
  if (gx === 11 && gz >= 1 && gz <= 17) return true;
  if (gx === 16 && gz >= 1 && gz <= 27) return true;
  if (gx === 21 && gz >= 1 && gz <= 17) return true;
  if (gx === 26 && gz >= 3 && gz <= 27) return true;
  if (gx === 29 && gz >= 22 && gz <= 27) return true;
  if (gx === 30 && gz >= 3 && gz <= 17) return true;

  return false;
}

function getEffectiveConnections(gx: number, gz: number, mask: boolean[][]): Direction[] {
  const dirs: Direction[] = [];
  const has = (x: number, z: number) =>
    x >= 0 && x < GRID_W && z >= 0 && z < GRID_H && mask[z][x];

  const n = has(gx, gz - 1);
  const s = has(gx, gz + 1);
  // Ramp mouths at (6, 3) -> +E and (26, 3) -> +W must open toward the viaduct ramps
  const e = has(gx + 1, gz) || (gx === 6 && gz === VIADUCT_ROW);
  const w = has(gx - 1, gz) || (gx === 26 && gz === VIADUCT_ROW);

  if (n) dirs.push('N');
  if (s) dirs.push('S');
  if (e) dirs.push('E');
  if (w) dirs.push('W');
  return dirs;
}

export function buildRoadNetwork(): RoadNetworkData {
  const asphaltMask: boolean[][] = Array.from({ length: GRID_H }, (_, gz) =>
    Array.from({ length: GRID_W }, (_, gx) => isAsphaltCoordinate(gx, gz))
  );

  // Marked pedestrian crosswalk tiles on straight segments near landmarks & schools
  const crosswalkCoords: Array<[number, number]> = [
    // Near School & University
    [8, 7],
    [6, 9],
    [11, 5],
    [11, 9],
    // Downtown & City Hall & Shopping
    [14, 7],
    [16, 9],
    [18, 7],
    [14, 12],
    // Central Railway Station access
    [13, 12],
    [16, 13],
    [18, 12],
    // Hospital & Emergency District
    [21, 9],
    [23, 7],
    [23, 12],
    // Parks & Riverside Promenade
    [4, 17],
    [14, 17],
    [19, 17],
    [24, 17],
    // South Bank Eco/Park
    [16, 23],
  ];
  const crosswalkSet = new Set(crosswalkCoords.map(([gx, gz]) => cellKey(gx, gz)));

  const railCrossingSet = new Set<string>();
  for (let gx = 0; gx < GRID_W; gx++) {
    if (asphaltMask[RAIL_ROW][gx]) {
      railCrossingSet.add(cellKey(gx, RAIL_ROW));
    }
  }

  const riverSet = new Set<string>();
  const bridgeSet = new Set<string>();
  for (const gz of RIVER_ROWS) {
    for (let gx = 0; gx < GRID_W; gx++) {
      const k = cellKey(gx, gz);
      if ((BRIDGE_COLS as readonly number[]).includes(gx)) {
        bridgeSet.add(k);
      } else {
        riverSet.add(k);
      }
    }
  }

  const tiles: PlacedModel[] = [];
  const nodes: RoadNode[] = [];
  const intersections: RoadNode[] = [];

  for (let gz = 0; gz < GRID_H; gz++) {
    for (let gx = 0; gx < GRID_W; gx++) {
      const k = cellKey(gx, gz);
      const x = gridToWorldX(gx);
      const z = gridToWorldZ(gz);

      if (riverSet.has(k)) {
        // Port (2x2) at gx 27..28, gz 19..20 and Tidal Plant (2x2) at gx 2..3, gz 19..20 replace water tiles
        const isPort = (gx === 27 || gx === 28) && (gz === 19 || gz === 20);
        const isTidal = (gx === 2 || gx === 3) && (gz === 19 || gz === 20);
        if (!isPort && !isTidal) {
          tiles.push({
            id: `river-${gx}-${gz}`,
            model: 'terreno/agua',
            x,
            y: 0,
            z,
            ry: 0,
            category: 'terrain',
          });
        }
        continue;
      }

      // Riverbanks (gz 18 north bank, gz 21 south bank) unless bridge road passes through
      if (!asphaltMask[gz][gx] && gz === 18) {
        tiles.push({
          id: `bank-n-${gx}-${gz}`,
          model: 'terreno/margem_reta',
          x,
          y: 0,
          z,
          ry: Math.PI, // water faces +Z
          category: 'terrain',
        });
        continue;
      }
      if (!asphaltMask[gz][gx] && gz === 21) {
        tiles.push({
          id: `bank-s-${gx}-${gz}`,
          model: 'terreno/margem_reta',
          x,
          y: 0,
          z,
          ry: 0, // water faces -Z
          category: 'terrain',
        });
        continue;
      }

      if (!asphaltMask[gz][gx]) continue;

      const dirs = getEffectiveConnections(gx, gz, asphaltMask);
      const hasN = dirs.includes('N');
      const hasS = dirs.includes('S');
      const hasE = dirs.includes('E');
      const hasW = dirs.includes('W');
      const deg = dirs.length;

      let model = 'ruas/asfalto_reta';
      let ry = 0;

      if (bridgeSet.has(k)) {
        model = 'ruas/ponte';
        ry = 0; // connects -Z and +Z
      } else if (deg === 4) {
        model = 'ruas/asfalto_cruzamento';
        ry = 0;
      } else if (deg === 3) {
        model = 'ruas/asfalto_t';
        // Unrotated asfalto_t connects -Z(N), +Z(S), -X(W), missing E
        if (!hasE) ry = 0;
        else if (!hasN) ry = Math.PI / 2;
        else if (!hasW) ry = Math.PI;
        else ry = -Math.PI / 2;
      } else if (deg === 2) {
        if (hasN && hasS) {
          model = crosswalkSet.has(k) ? 'ruas/asfalto_faixa_pedestre' : 'ruas/asfalto_reta';
          ry = 0;
        } else if (hasE && hasW) {
          model = crosswalkSet.has(k) ? 'ruas/asfalto_faixa_pedestre' : 'ruas/asfalto_reta';
          ry = Math.PI / 2;
        } else {
          model = 'ruas/asfalto_curva';
          // Unrotated asfalto_curva connects -Z(N) and -X(W)
          if (hasN && hasW) ry = 0;
          else if (hasW && hasS) ry = Math.PI / 2;
          else if (hasS && hasE) ry = Math.PI;
          else ry = -Math.PI / 2; // hasE && hasN
        }
      } else if (deg === 1) {
        model = 'ruas/asfalto_ponta';
        // Unrotated asfalto_ponta connects -Z(N)
        if (hasN) ry = 0;
        else if (hasW) ry = Math.PI / 2;
        else if (hasS) ry = Math.PI;
        else ry = -Math.PI / 2;
      }

      tiles.push({
        id: `road-${gx}-${gz}`,
        model,
        x,
        y: 0,
        z,
        ry,
        category: 'road',
      });

      const isIntersection = deg >= 3 && !bridgeSet.has(k);
      const node: RoadNode = {
        gx,
        gz,
        x,
        z,
        connections: dirs,
        isIntersection,
        isBridge: bridgeSet.has(k),
        isCrosswalk: crosswalkSet.has(k),
        isRailCrossing: railCrossingSet.has(k),
      };
      nodes.push(node);
      if (isIntersection) {
        intersections.push(node);
      }
    }
  }

  return {
    asphaltMask,
    crosswalkSet,
    railCrossingSet,
    riverSet,
    bridgeSet,
    tiles,
    nodes,
    intersections,
  };
}
