import * as THREE from 'three';
import {
  BRIDGE_COLS,
  CURB_OFFSET,
  GRID_H,
  GRID_W,
  LANE_OFFSET,
  RAIL_ROW,
  TILE_SIZE,
  VIADUCT_ROW,
  Y_ASPHALT,
  Y_SIDEWALK,
  Y_VIADUCT_SURFACE,
  gridToWorldX,
  gridToWorldZ,
  type RoadNetworkData,
} from './roadNetwork';

const PALETTE = {
  parede: 0xf4f1ea,
  creme: 0xf2e2b6,
  concreto: 0xcfccc4,
  concretoEscuro: 0xa19e97,
  piso: 0xb9b6ae,
  asfalto: 0x5b6068,
  escuro: 0x3b404b,
  metal: 0xb9c3cc,
  metalEscuro: 0x6f7a86,
  vidro: 0x7fb3e0,
  vidroEscuro: 0x4f7fb5,
  telhadoAzul: 0x3f78bf,
  telhadoVermelho: 0xc8553d,
  telhadoVerde: 0x3f9a54,
  madeira: 0xa8743f,
  madeiraEscura: 0x7a5230,
  terra: 0x5e442f,
  amarelo: 0xffc72c,
  laranja: 0xff9a2e,
  vermelho: 0xe04646,
  grama: 0x7cc85a,
  verde: 0x5cb84a,
};

function makeMat(color: number, roughness = 0.85, metalness = 0.0): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
    flatShading: true,
  });
}

function addBox(
  parent: THREE.Group,
  w: number,
  h: number,
  d: number,
  x: number,
  yBottom: number,
  z: number,
  mat: THREE.Material,
  castShadow = true,
  receiveShadow = true
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  mesh.position.set(x, yBottom + h / 2, z);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  parent.add(mesh);
  return mesh;
}

// ============================================================================
// 1. LOW-POLY PEDESTRIANS (8 intact, grounded variants, ~0.34 units tall)
// ============================================================================
interface PedestrianStyle {
  shirt: number;
  pants: number;
  skin: number;
  hair: number;
  accessory?: 'backpack' | 'briefcase' | 'cap' | 'none';
  accessoryColor?: number;
}

const PEDESTRIAN_STYLES: PedestrianStyle[] = [
  { shirt: 0x3f78bf, pants: 0x2f3b52, skin: 0xf0c4a0, hair: 0x3b2820, accessory: 'backpack', accessoryColor: 0xff9a2e },
  { shirt: 0xe04646, pants: 0x3b404b, skin: 0xd99b72, hair: 0x1e1b18, accessory: 'none' },
  { shirt: 0xf4f1ea, pants: 0x2b86d6, skin: 0x8d5524, hair: 0x1a1a1a, accessory: 'briefcase', accessoryColor: 0x5e4632 },
  { shirt: 0xffc72c, pants: 0x475569, skin: 0xf5cfa8, hair: 0x7a5230, accessory: 'cap', accessoryColor: 0x3f78bf },
  { shirt: 0x3f9a54, pants: 0x334155, skin: 0xc68642, hair: 0x241c18, accessory: 'backpack', accessoryColor: 0x3b404b },
  { shirt: 0x7e57c2, pants: 0x1e293b, skin: 0xf0c4a0, hair: 0xb8860b, accessory: 'none' },
  { shirt: 0x3cc4dc, pants: 0xf4f1ea, skin: 0xe0ac69, hair: 0x2b211a, accessory: 'none' }, // medical / clinic attire
  { shirt: 0xff9a2e, pants: 0x3b404b, skin: 0x8d5524, hair: 0x1a1a1a, accessory: 'cap', accessoryColor: 0xe04646 },
];

const pedTemplates: THREE.Group[] = [];

export function getPedestrianTemplate(variant: number): THREE.Group {
  const idx = Math.abs(variant) % PEDESTRIAN_STYLES.length;
  if (pedTemplates[idx]) return pedTemplates[idx];

  const s = PEDESTRIAN_STYLES[idx];
  const g = new THREE.Group();
  const shirtMat = makeMat(s.shirt);
  const pantsMat = makeMat(s.pants);
  const skinMat = makeMat(s.skin);
  const hairMat = makeMat(s.hair);
  const shoeMat = makeMat(0x27272a);

  // Shoes & Legs (total leg height 0.13)
  addBox(g, 0.042, 0.025, 0.055, -0.028, 0, -0.005, shoeMat);
  addBox(g, 0.042, 0.025, 0.055, 0.028, 0, -0.005, shoeMat);
  addBox(g, 0.04, 0.11, 0.042, -0.028, 0.025, 0, pantsMat);
  addBox(g, 0.04, 0.11, 0.042, 0.028, 0.025, 0, pantsMat);

  // Torso (0.135 -> 0.255)
  addBox(g, 0.11, 0.125, 0.062, 0, 0.13, 0, shirtMat);

  // Arms attached snugly to torso shoulders
  addBox(g, 0.032, 0.105, 0.036, -0.072, 0.145, 0, shirtMat);
  addBox(g, 0.032, 0.105, 0.036, 0.072, 0.145, 0, shirtMat);

  // Head & Hair (0.26 -> 0.345)
  addBox(g, 0.076, 0.078, 0.076, 0, 0.26, 0, skinMat);
  addBox(g, 0.082, 0.03, 0.082, 0, 0.32, 0.004, hairMat);

  if (s.accessory === 'backpack') {
    const accMat = makeMat(s.accessoryColor ?? 0x3b404b);
    addBox(g, 0.082, 0.095, 0.04, 0, 0.15, 0.048, accMat);
  } else if (s.accessory === 'briefcase') {
    const accMat = makeMat(s.accessoryColor ?? 0x5e4632);
    addBox(g, 0.025, 0.06, 0.085, 0.092, 0.09, -0.01, accMat);
  } else if (s.accessory === 'cap') {
    const accMat = makeMat(s.accessoryColor ?? 0x3f78bf);
    addBox(g, 0.084, 0.022, 0.092, 0, 0.335, -0.012, accMat);
  }

  pedTemplates[idx] = g;
  return g;
}

// ============================================================================
// 2. POLICE CRUISER SUBSTITUTE (built from local carro_eletrico / carro GLB)
// ============================================================================
export function createPoliceCarFromTemplate(baseVehicle: THREE.Group): THREE.Group {
  const clone = baseVehicle.clone(true);

  const navyMat = makeMat(0x1e3a5f, 0.72);
  const whiteMat = makeMat(0xf4f1ea, 0.75);
  const redBeaconMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0x991b1b,
    emissiveIntensity: 0.45,
    roughness: 0.4,
    flatShading: true,
  });
  const blueBeaconMat = new THREE.MeshStandardMaterial({
    color: 0x3b82f6,
    emissive: 0x1d4ed8,
    emissiveIntensity: 0.45,
    roughness: 0.4,
    flatShading: true,
  });
  const darkMountMat = makeMat(PALETTE.escuro);

  // Recolor primary painted body materials to dark navy police livery
  clone.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = true;
      child.receiveShadow = true;
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      const nextMats = mats.map((m) => {
        if (!(m instanceof THREE.MeshStandardMaterial)) return m;
        const name = (m.name || '').toLowerCase();
        if (
          name.includes('vermelho') ||
          name.includes('azul') ||
          name.includes('agua') ||
          name.includes('verde') ||
          name.includes('parede')
        ) {
          return navyMat;
        }
        return m;
      });
      child.material = Array.isArray(child.material) ? nextMats : nextMats[0];
    }
  });

  // Add white police doors/hood accent + roof lightbar matching kit proportions
  const details = new THREE.Group();
  addBox(details, 0.44, 0.07, 0.36, 0, 0.14, 0.02, whiteMat);
  addBox(details, 0.28, 0.032, 0.065, 0, 0.425, 0.02, darkMountMat);
  addBox(details, 0.11, 0.04, 0.06, -0.07, 0.445, 0.02, blueBeaconMat);
  addBox(details, 0.11, 0.04, 0.06, 0.07, 0.445, 0.02, redBeaconMat);
  clone.add(details);

  return clone;
}

// ============================================================================
// 3. ELEVATED ARTERIAL OVERPASS (along gz = 3, gx = 7..25)
// ============================================================================
export function createElevatedOverpass(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'elevated-overpass';

  const zCenter = gridToWorldZ(VIADUCT_ROW);
  const xWestGroundEdge = gridToWorldX(6) + TILE_SIZE / 2; // connects flush to (6,3)
  const xWestDeckStart = gridToWorldX(8) + TILE_SIZE / 2; // 2 tiles = 4.0 ramp length
  const xEastDeckEnd = gridToWorldX(24) - TILE_SIZE / 2;
  const xEastGroundEdge = gridToWorldX(26) - TILE_SIZE / 2; // 2 tiles = 4.0 ramp length

  const deckLen = xEastDeckEnd - xWestDeckStart;
  const deckMidX = (xWestDeckStart + xEastDeckEnd) / 2;

  const concreteMat = makeMat(PALETTE.concreto);
  const concreteDarkMat = makeMat(PALETTE.concretoEscuro);
  const asphaltMat = makeMat(PALETTE.asfalto);
  const yellowMat = makeMat(PALETTE.amarelo);
  const whiteMat = makeMat(PALETTE.parede);
  const metalDarkMat = makeMat(PALETTE.metalEscuro);
  const lampEmissiveMat = new THREE.MeshStandardMaterial({
    color: 0xffe4a0,
    emissive: 0xffc72c,
    emissiveIntensity: 0.3,
    roughness: 0.4,
    flatShading: true,
  });

  // Main elevated deck (underside at 1.43, top asphalt surface at Y_VIADUCT_SURFACE = 1.69)
  addBox(group, deckLen, 0.22, 1.88, deckMidX, 1.43, zCenter, concreteDarkMat);
  addBox(group, deckLen, 0.04, 1.32, deckMidX, 1.65, zCenter, asphaltMat);

  // Side concrete barriers
  for (const s of [-1, 1]) {
    addBox(group, deckLen, 0.18, 0.14, deckMidX, 1.65, zCenter + s * 0.82, concreteMat);
    addBox(group, deckLen, 0.04, 0.06, deckMidX, 1.83, zCenter + s * 0.82, metalDarkMat);
    addBox(group, deckLen, 0.005, 0.03, deckMidX, Y_VIADUCT_SURFACE, zCenter + s * 0.62, whiteMat, false);
  }

  // Dashed yellow centerline on elevated deck
  const dashCount = Math.floor(deckLen / 0.6);
  for (let i = 0; i < dashCount; i++) {
    const dx = xWestDeckStart + (i + 0.5) * (deckLen / dashCount);
    addBox(group, 0.3, 0.005, 0.04, dx, Y_VIADUCT_SURFACE, zCenter, yellowMat, false);
  }

  // Concrete piers straddling ground road lanes (placed cleanly at gx = 9.5, 13.5, 18.5, 22.5)
  const pierCols = [9.5, 13.5, 18.5, 22.5];
  for (const gx of pierCols) {
    const px = gridToWorldX(gx);
    // Footing + twin columns + crossbeam
    addBox(group, 0.55, 0.12, 1.75, px, 0, zCenter, concreteDarkMat);
    addBox(group, 0.32, 1.32, 0.32, px, 0.12, zCenter - 0.56, concreteMat);
    addBox(group, 0.32, 1.32, 0.32, px, 0.12, zCenter + 0.56, concreteMat);
    addBox(group, 0.45, 0.18, 1.78, px, 1.27, zCenter, concreteMat);
  }

  // Approach Ramps (West rises +X, East descends +X)
  const buildRamp = (xLow: number, xHigh: number) => {
    const len = Math.abs(xHigh - xLow);
    const dir = xHigh > xLow ? 1 : -1;
    const midX = (xLow + xHigh) / 2;
    const yLow = Y_ASPHALT;
    const yHigh = Y_VIADUCT_SURFACE;
    const rise = yHigh - yLow;
    const hyp = Math.hypot(len, rise);
    const angle = Math.atan2(rise, len) * dir;

    // Smooth concrete wedge abutment under ramp (replaces stepped blocks)
    const wedgeShape = new THREE.Shape();
    wedgeShape.moveTo(0, 0);
    wedgeShape.lineTo(len, 0);
    wedgeShape.lineTo(len, Math.max(0.1, rise - 0.14));
    wedgeShape.closePath();

    const wedgeGeo = new THREE.ExtrudeGeometry(wedgeShape, {
      depth: 1.72,
      bevelEnabled: false,
      steps: 1,
    });
    const wedge = new THREE.Mesh(wedgeGeo, concreteDarkMat);
    if (dir === 1) {
      wedge.position.set(xLow, 0, zCenter - 0.86);
    } else {
      wedge.position.set(xLow, 0, zCenter + 0.86);
      wedge.rotation.y = Math.PI;
    }
    wedge.castShadow = true;
    wedge.receiveShadow = true;
    group.add(wedge);

    // Sloped asphalt deck + side barriers
    const rampDeck = new THREE.Group();
    rampDeck.position.set(midX, (yLow + yHigh) / 2, zCenter);
    rampDeck.rotation.z = angle;

    const slab = new THREE.Mesh(new THREE.BoxGeometry(hyp, 0.14, 1.88), concreteMat);
    slab.position.set(0, -0.07, 0);
    slab.castShadow = true;
    slab.receiveShadow = true;
    rampDeck.add(slab);

    const road = new THREE.Mesh(new THREE.BoxGeometry(hyp, 0.04, 1.32), asphaltMat);
    road.position.set(0, -0.01, 0);
    road.receiveShadow = true;
    rampDeck.add(road);

    for (const s of [-1, 1]) {
      const barrier = new THREE.Mesh(new THREE.BoxGeometry(hyp, 0.18, 0.14), concreteMat);
      barrier.position.set(0, 0.08, s * 0.82);
      barrier.castShadow = true;
      rampDeck.add(barrier);
    }

    const rDashes = 6;
    for (let i = 0; i < rDashes; i++) {
      const dash = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.006, 0.04), yellowMat);
      dash.position.set(-hyp / 2 + ((i + 0.5) * hyp) / rDashes, 0.013, 0);
      rampDeck.add(dash);
    }
    group.add(rampDeck);
  };

  buildRamp(xWestGroundEdge, xWestDeckStart);
  buildRamp(xEastGroundEdge, xEastDeckEnd);

  // Low-profile viaduct streetlamps
  for (let gx = 9; gx <= 23; gx += 3.5) {
    const lx = gridToWorldX(gx);
    addBox(group, 0.06, 0.72, 0.06, lx, 1.83, zCenter - 0.82, metalDarkMat);
    addBox(group, 0.06, 0.05, 0.34, lx, 2.52, zCenter - 0.68, metalDarkMat);
    addBox(group, 0.1, 0.03, 0.14, lx, 2.49, zCenter - 0.56, lampEmissiveMat, false);
  }

  return group;
}

// ============================================================================
// 4. RAILWAY CORRIDOR, LEVEL CROSSINGS, GRAND CENTRAL STATION & TRAINS
// ============================================================================
export interface RailwayGateHandle {
  gx: number;
  side: -1 | 1;
  arm: THREE.Group;
  lampA: THREE.Mesh;
  lampB: THREE.Mesh;
}

export interface RailwayHandles {
  gates: RailwayGateHandle[];
  passengerTrain: THREE.Group;
  passengerTrainHomeX: number;
  lampOnMat: THREE.MeshStandardMaterial;
  lampOffMat: THREE.MeshStandardMaterial;
}

export function createRailwayInfrastructure(roadNetwork: RoadNetworkData): THREE.Group {
  const group = new THREE.Group();
  group.name = 'railway-infrastructure';

  const zRail = gridToWorldZ(RAIL_ROW);
  const ballastMat = makeMat(PALETTE.concretoEscuro);
  const sleeperMat = makeMat(PALETTE.madeiraEscura);
  const railMat = makeMat(PALETTE.metal, 0.45, 0.6);
  const concreteMat = makeMat(PALETTE.concreto);
  const pisoMat = makeMat(PALETTE.piso);
  const roofBlueMat = makeMat(PALETTE.telhadoAzul);
  const roofRedMat = makeMat(PALETTE.telhadoVermelho);
  const wallMat = makeMat(PALETTE.parede);
  const cremeMat = makeMat(PALETTE.creme);
  const glassMat = makeMat(PALETTE.vidro, 0.35, 0.1);
  const glassDarkMat = makeMat(PALETTE.vidroEscuro, 0.35, 0.1);
  const darkMat = makeMat(PALETTE.escuro);
  const yellowMat = makeMat(PALETTE.amarelo);
  const redMat = makeMat(PALETTE.vermelho);
  const orangeMat = makeMat(PALETTE.laranja);
  const greenMat = makeMat(PALETTE.telhadoVerde);

  // Twin track Z offsets within the gz=14 corridor (centered around zRail)
  const trackOffsets = [-0.38, 0.38];
  const gates: RailwayGateHandle[] = [];
  const lampOnMat = new THREE.MeshStandardMaterial({
    color: 0xff2b2b,
    emissive: 0xff1e1e,
    emissiveIntensity: 2.2,
    roughness: 0.3,
    flatShading: true,
  });
  const lampOffMat = makeMat(0x521b1b, 0.7);

  // Track segments per grid column
  for (let gx = 0; gx < GRID_W; gx++) {
    const cx = gridToWorldX(gx);
    const isRoadCrossing = roadNetwork.asphaltMask[RAIL_ROW][gx];

    if (isRoadCrossing) {
      // Flush road-grade crossing planks & embedded steel rails
      addBox(group, 1.36, 0.005, 1.56, cx, Y_ASPHALT, zRail, concreteMat, false);
      for (const tz of trackOffsets) {
        addBox(group, 2.0, 0.007, 0.045, cx, Y_ASPHALT, zRail + tz - 0.16, railMat, false);
        addBox(group, 2.0, 0.007, 0.045, cx, Y_ASPHALT, zRail + tz + 0.16, railMat, false);
      }

      // Level crossing warning gates & crossbucks on the right-hand curb approaches
      for (const side of [-1, 1] as const) {
        const postX = cx + side * CURB_OFFSET;
        const postZ = zRail + side * 0.82;
        addBox(group, 0.07, 0.72, 0.07, postX, Y_SIDEWALK, postZ, darkMat);
        addBox(group, 0.12, 0.16, 0.12, postX, Y_SIDEWALK, postZ, yellowMat);
        // Red & white striped gate arm raised upward when open
        const arm = new THREE.Group();
        arm.position.set(postX, Y_SIDEWALK + 0.32, postZ);
        arm.rotation.z = -side * 1.05;
        addBox(arm, 0.75, 0.04, 0.035, -side * 0.38, 0, 0, redMat);
        addBox(arm, 0.22, 0.044, 0.04, -side * 0.25, 0, 0, wallMat);
        addBox(arm, 0.22, 0.044, 0.04, -side * 0.55, 0, 0, wallMat);
        group.add(arm);

        // Twin alternating warning lights on crossing post
        addBox(group, 0.22, 0.06, 0.05, postX, Y_SIDEWALK + 0.45, postZ, darkMat);
        const lampA = addBox(group, 0.06, 0.06, 0.07, postX - 0.06, Y_SIDEWALK + 0.45, postZ, lampOffMat, false);
        const lampB = addBox(group, 0.06, 0.06, 0.07, postX + 0.06, Y_SIDEWALK + 0.45, postZ, lampOffMat, false);
        gates.push({ gx, side, arm, lampA, lampB });

        // Crossbuck blades
        const xb1 = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.04, 0.02), wallMat);
        xb1.position.set(postX, Y_SIDEWALK + 0.64, postZ);
        xb1.rotation.z = Math.PI / 4;
        group.add(xb1);
        const xb2 = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.04, 0.02), wallMat);
        xb2.position.set(postX, Y_SIDEWALK + 0.64, postZ);
        xb2.rotation.z = -Math.PI / 4;
        group.add(xb2);
      }
    } else {
      // Dedicated gravel ballast bed
      addBox(group, TILE_SIZE, 0.045, 1.72, cx, 0, zRail, ballastMat, false);
      // Wooden sleepers
      for (let s = -0.82; s <= 0.85; s += 0.32) {
        addBox(group, 0.1, 0.03, 1.38, cx + s, 0.045, zRail, sleeperMat, false);
      }
      // Twin steel rails per track
      for (const tz of trackOffsets) {
        addBox(group, TILE_SIZE, 0.03, 0.045, cx, 0.072, zRail + tz - 0.16, railMat);
        addBox(group, TILE_SIZE, 0.03, 0.045, cx, 0.072, zRail + tz + 0.16, railMat);
      }
    }
  }

  // Grand Central Railway Station Complex (gx = 12..15, gz = 13..15)
  const stationCenterX = (gridToWorldX(12) + gridToWorldX(15)) / 2; // 4 tiles = 8.0 wide
  const zNorthHall = gridToWorldZ(13);
  const zSouthPlaza = gridToWorldZ(15);

  // Main Station Hall on gz = 13 (facing North toward Midtown Blvd gz = 12!)
  addBox(group, 7.6, 0.09, 1.9, stationCenterX, 0, zNorthHall, pisoMat);
  // Central vaulted concourse
  addBox(group, 4.2, 1.25, 1.3, stationCenterX, 0.09, zNorthHall + 0.05, wallMat);
  addBox(group, 4.36, 0.12, 1.44, stationCenterX, 1.34, zNorthHall + 0.05, roofBlueMat);
  addBox(group, 3.8, 0.28, 0.9, stationCenterX, 1.46, zNorthHall + 0.05, glassMat);
  // Side wings
  for (const sx of [-2.8, 2.8]) {
    addBox(group, 1.5, 0.86, 1.18, stationCenterX + sx, 0.09, zNorthHall + 0.08, cremeMat);
    addBox(group, 1.62, 0.1, 1.28, stationCenterX + sx, 0.95, zNorthHall + 0.08, roofBlueMat);
    addBox(group, 1.1, 0.34, 0.05, stationCenterX + sx, 0.38, zNorthHall - 0.51, glassMat, false);
  }
  // Entrance glass arch & front canopy facing -Z (gz=12)
  addBox(group, 1.8, 0.82, 0.06, stationCenterX, 0.09, zNorthHall - 0.6, glassDarkMat, false);
  addBox(group, 2.5, 0.08, 0.55, stationCenterX, 0.92, zNorthHall - 0.72, roofBlueMat);
  // Clock Tower on station roof
  addBox(group, 0.62, 1.05, 0.62, stationCenterX, 1.46, zNorthHall - 0.2, wallMat);
  addBox(group, 0.7, 0.16, 0.7, stationCenterX, 2.51, zNorthHall - 0.2, roofBlueMat);
  addBox(group, 0.38, 0.38, 0.04, stationCenterX, 2.0, zNorthHall - 0.52, yellowMat, false);
  addBox(group, 0.28, 0.28, 0.05, stationCenterX, 2.05, zNorthHall - 0.53, wallMat, false);

  // Covered Passenger Platforms (North platform edge on gz=13.5, South platform on gz=15)
  const buildPlatform = (zPlat: number, width: number) => {
    addBox(group, width, 0.16, 1.25, stationCenterX, 0, zPlat, concreteMat);
    addBox(group, width, 0.01, 0.08, stationCenterX, 0.16, zPlat + (zPlat < zRail ? 0.56 : -0.56), yellowMat, false);
    // Canopy & support pillars
    for (let px = stationCenterX - 3.0; px <= stationCenterX + 3.01; px += 1.5) {
      addBox(group, 0.07, 0.62, 0.07, px, 0.16, zPlat, metalDarkMatSafe());
    }
    addBox(group, width - 0.4, 0.06, 0.92, stationCenterX, 0.78, zPlat, roofBlueMat);
  };

  function metalDarkMatSafe() {
    return makeMat(PALETTE.metalEscuro);
  }

  buildPlatform(zRail - 0.92, 7.6);
  buildPlatform(zSouthPlaza - 0.35, 7.6);
  // South station pedestrian concourse apron
  addBox(group, 7.6, 0.07, 0.95, stationCenterX, 0, zSouthPlaza + 0.52, pisoMat);

  // Commuter Passenger Train (3 cars stopped at Central Station platform on North track)
  const trainZ = zRail - 0.38;
  const passengerTrain = new THREE.Group();
  passengerTrain.name = 'commuter-passenger-train';
  passengerTrain.position.set(stationCenterX, 0, 0);

  const buildPassengerCar = (relX: number, isLead: boolean, leadDir: number) => {
    const car = new THREE.Group();
    car.position.set(relX, 0.1, trainZ);
    addBox(car, 2.15, 0.08, 0.46, 0, 0.04, 0, darkMat); // chassis/bogies
    addBox(car, 2.18, 0.44, 0.48, 0, 0.12, 0, wallMat); // body
    addBox(car, 2.2, 0.09, 0.49, 0, 0.2, 0, roofBlueMat); // blue transit stripe
    addBox(car, 2.14, 0.06, 0.44, 0, 0.56, 0, concreteMat); // roof AC
    // Side windows
    for (let wx = -0.82; wx <= 0.84; wx += 0.33) {
      addBox(car, 0.22, 0.15, 0.5, wx, 0.34, 0, glassDarkMat, false);
    }
    if (isLead) {
      addBox(car, 0.25, 0.32, 0.44, leadDir * 1.12, 0.14, 0, roofBlueMat);
      addBox(car, 0.06, 0.16, 0.38, leadDir * 1.24, 0.28, 0, glassMat, false);
      addBox(car, 0.04, 0.05, 0.1, leadDir * 1.25, 0.16, -0.14, yellowMat, false);
      addBox(car, 0.04, 0.05, 0.1, leadDir * 1.25, 0.16, 0.14, yellowMat, false);
    }
    passengerTrain.add(car);
  };

  buildPassengerCar(-2.35, true, -1);
  buildPassengerCar(0, false, 1);
  buildPassengerCar(2.35, true, 1);
  group.add(passengerTrain);

  // Industrial Freight Train on East Industrial Spur (gx = 27..29, South track)
  const freightZ = zRail + 0.38;
  const freightBaseX = gridToWorldX(28);
  // Locomotive
  const loco = new THREE.Group();
  loco.position.set(freightBaseX - 1.3, 0.1, freightZ);
  addBox(loco, 1.5, 0.1, 0.48, 0, 0.03, 0, darkMat);
  addBox(loco, 1.45, 0.38, 0.44, 0.02, 0.13, 0, orangeMat);
  addBox(loco, 0.52, 0.52, 0.46, -0.35, 0.13, 0, orangeMat);
  addBox(loco, 0.42, 0.18, 0.48, -0.35, 0.42, 0, glassDarkMat, false);
  addBox(loco, 0.14, 0.12, 0.14, 0.42, 0.51, 0, darkMat);
  group.add(loco);
  // Two container wagons
  const containerColors = [roofBlueMat, greenMat, roofRedMat];
  for (let w = 0; w < 2; w++) {
    const wagon = new THREE.Group();
    wagon.position.set(freightBaseX + 0.4 + w * 1.65, 0.1, freightZ);
    addBox(wagon, 1.5, 0.08, 0.46, 0, 0.04, 0, darkMat);
    addBox(wagon, 1.36, 0.36, 0.42, 0, 0.12, 0, containerColors[w % containerColors.length]);
    group.add(wagon);
  }

  group.userData.railwayHandles = {
    gates,
    passengerTrain,
    passengerTrainHomeX: stationCenterX,
    lampOnMat,
    lampOffMat,
  } satisfies RailwayHandles;

  return group;
}

// ============================================================================
// 5. ROAD MARKINGS, STOP LINES, TURNING ARROWS & TRAFFIC ISLANDS
// ============================================================================
export function createRoadEnhancements(roadNetwork: RoadNetworkData): THREE.Group {
  const group = new THREE.Group();
  group.name = 'road-enhancements';

  const whiteMat = makeMat(PALETTE.parede);
  const concreteMat = makeMat(PALETTE.concreto);
  const yellowMat = makeMat(PALETTE.amarelo);
  const greenMat = makeMat(PALETTE.grama);

  // Stop lines at every 3-way and 4-way signalized intersection approach
  for (const node of roadNetwork.intersections) {
    const { gx, gz, x, z, connections } = node;
    const isMajor =
      (BRIDGE_COLS as readonly number[]).includes(gx) ||
      gz === 7 ||
      gz === 12 ||
      gz === 17 ||
      gz === 22;
    if (!isMajor) continue;

    // Right-hand lane stop line at each incoming edge of the intersection tile
    if (connections.includes('N')) {
      // Traffic approaching from North (+Z) in -X lane (x - LANE_OFFSET)
      addBox(group, 0.5, 0.005, 0.06, x - LANE_OFFSET, Y_ASPHALT, z - 0.68, whiteMat, false);
    }
    if (connections.includes('S')) {
      // Traffic approaching from South (-Z) in +X lane (x + LANE_OFFSET)
      addBox(group, 0.5, 0.005, 0.06, x + LANE_OFFSET, Y_ASPHALT, z + 0.68, whiteMat, false);
    }
    if (connections.includes('W')) {
      // Traffic approaching from West (+X) in +Z lane (z + LANE_OFFSET)
      addBox(group, 0.06, 0.005, 0.5, x - 0.68, Y_ASPHALT, z + LANE_OFFSET, whiteMat, false);
    }
    if (connections.includes('E')) {
      // Traffic approaching from East (-X) in -Z lane (z - LANE_OFFSET)
      addBox(group, 0.06, 0.005, 0.5, x + 0.68, Y_ASPHALT, z - LANE_OFFSET, whiteMat, false);
    }
  }

  // Painted straight/turn lane arrows on main arterial approaches
  const arrowLocs: Array<{ gx: number; gz: number; dir: 'N' | 'S' | 'E' | 'W' }> = [
    { gx: 16, gz: 8, dir: 'N' },
    { gx: 16, gz: 11, dir: 'S' },
    { gx: 16, gz: 13, dir: 'N' },
    { gx: 16, gz: 16, dir: 'S' },
    { gx: 6, gz: 11, dir: 'S' },
    { gx: 26, gz: 11, dir: 'S' },
    { gx: 15, gz: 7, dir: 'E' },
    { gx: 17, gz: 7, dir: 'W' },
    { gx: 15, gz: 12, dir: 'E' },
    { gx: 17, gz: 12, dir: 'W' },
  ];
  for (const a of arrowLocs) {
    const cx = gridToWorldX(a.gx);
    const cz = gridToWorldZ(a.gz);
    const arrow = new THREE.Group();
    if (a.dir === 'N') {
      arrow.position.set(cx + LANE_OFFSET, Y_ASPHALT + 0.003, cz);
      arrow.rotation.y = 0;
    } else if (a.dir === 'S') {
      arrow.position.set(cx - LANE_OFFSET, Y_ASPHALT + 0.003, cz);
      arrow.rotation.y = Math.PI;
    } else if (a.dir === 'E') {
      arrow.position.set(cx, Y_ASPHALT + 0.003, cz + LANE_OFFSET);
      arrow.rotation.y = -Math.PI / 2;
    } else {
      arrow.position.set(cx, Y_ASPHALT + 0.003, cz - LANE_OFFSET);
      arrow.rotation.y = Math.PI / 2;
    }
    addBox(arrow, 0.05, 0.004, 0.36, 0, 0, 0.04, whiteMat, false);
    addBox(arrow, 0.16, 0.004, 0.07, 0, 0, -0.14, whiteMat, false);
    addBox(arrow, 0.09, 0.004, 0.07, 0, 0, -0.2, whiteMat, false);
    group.add(arrow);
  }

  // Raised concrete median islands on Central Grand Ave (gx=16) & Bridge approaches
  const islandTiles: Array<[number, number]> = [
    [16, 6],
    [16, 10],
    [16, 18],
    [16, 21],
    [6, 18],
    [6, 21],
    [26, 18],
    [26, 21],
  ];
  for (const [gx, gz] of islandTiles) {
    const ix = gridToWorldX(gx);
    const iz = gridToWorldZ(gz);
    addBox(group, 0.12, 0.055, 1.35, ix, Y_ASPHALT, iz, concreteMat);
    addBox(group, 0.07, 0.065, 1.05, ix, Y_ASPHALT, iz, greenMat);
    addBox(group, 0.125, 0.015, 0.14, ix, Y_ASPHALT + 0.042, iz - 0.62, yellowMat, false);
    addBox(group, 0.125, 0.015, 0.14, ix, Y_ASPHALT + 0.042, iz + 0.62, yellowMat, false);
  }

  // Solid base earth plinth below the 32x28 terrain grid (y = -0.9 to -0.3)
  const worldW = GRID_W * TILE_SIZE;
  const worldH = GRID_H * TILE_SIZE;
  const earthMat = makeMat(PALETTE.terra);
  addBox(group, worldW, 0.6, worldH, 0, -0.9, 0, earthMat, false, true);

  // Subtle dark slate outer diorama rim
  const rimMat = makeMat(0x272d38);
  addBox(group, worldW + 0.4, 0.72, worldH + 0.4, 0, -0.95, 0, rimMat, false, false);

  return group;
}
