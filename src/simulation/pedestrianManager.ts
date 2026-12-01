import * as THREE from 'three';
import { getPedestrianTemplate } from '../city/customGeometry';
import {
  CURB_OFFSET,
  Y_ASPHALT,
  Y_SIDEWALK,
  gridToWorldX,
  gridToWorldZ,
  type RoadNetworkData,
} from '../city/roadNetwork';
import type { IntersectionController } from './intersectionController';

interface CrosswalkSpot {
  id: string;
  gx: number;
  gz: number;
  axis: 'EW_ROAD' | 'NS_ROAD'; // orientation of the road (pedestrians cross perpendicular to road)
  kind: 'intersection' | 'midblock';
  intersectionId: string | null;
  schoolPriority: boolean;
  startA: [number, number]; // curb A (x, z)
  startB: [number, number]; // curb B (x, z)
  // Midblock beacon state
  state: 'IDLE' | 'REQUESTED' | 'CROSSING' | 'COOLDOWN';
  stateTimer: number;
  beaconGroup?: THREE.Group;
  beaconMat?: THREE.MeshStandardMaterial;
}

interface PedAgent {
  id: string;
  mesh: THREE.Group;
  spot: CrosswalkSpot;
  direction: 1 | -1; // +1: A->B, -1: B->A
  state: 'WAITING' | 'CROSSING' | 'PAUSED_ON_CURB';
  progress: number; // 0..1 across crosswalk
  waitTime: number;
  pauseTimer: number;
  speed: number;
  walkPhase: number;
}

export class PedestrianManager {
  readonly group = new THREE.Group();
  private spots: CrosswalkSpot[] = [];
  private spotByCell = new Map<string, CrosswalkSpot>();
  private peds: PedAgent[] = [];
  private schoolRush = false;
  private randFn: () => number = Math.random;
  completedCrossings = 0;
  schoolCompletedCrossings = 0;

  setRandomSource(fn: () => number): void {
    this.randFn = fn;
  }

  private beaconIdleMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    emissive: 0x0f172a,
    emissiveIntensity: 0.2,
    roughness: 0.5,
  });

  constructor(roadNetwork: RoadNetworkData) {
    this.group.name = 'sim-pedestrians';
    this.buildCrosswalkSpots(roadNetwork);
  }

  private buildCrosswalkSpots(roadNetwork: RoadNetworkData): void {
    // 1. Mid-block zebra crosswalks from roadNetwork.crosswalkSet
    for (const key of roadNetwork.crosswalkSet) {
      const [gxStr, gzStr] = key.split(',');
      const gx = Number(gxStr);
      const gz = Number(gzStr);
      const node = roadNetwork.nodes.find((n) => n.gx === gx && n.gz === gz);
      if (!node) continue;

      const isEWRoad = node.connections.includes('E') && node.connections.includes('W');
      const cx = gridToWorldX(gx);
      const cz = gridToWorldZ(gz);
      const schoolPriority = gx >= 5 && gx <= 12 && gz >= 4 && gz <= 10;

      const startA: [number, number] = isEWRoad
        ? [cx + (Math.random() < 0.5 ? -0.15 : 0.15), cz - CURB_OFFSET - 0.05]
        : [cx - CURB_OFFSET - 0.05, cz + (Math.random() < 0.5 ? -0.15 : 0.15)];
      const startB: [number, number] = isEWRoad
        ? [startA[0], cz + CURB_OFFSET + 0.05]
        : [cx + CURB_OFFSET + 0.05, startA[1]];

      // Add subtle low-profile crosswalk signal beacon on curb
      const beaconGroup = new THREE.Group();
      const postX = isEWRoad ? cx - 0.55 : cx - CURB_OFFSET - 0.08;
      const postZ = isEWRoad ? cz + CURB_OFFSET + 0.08 : cz - 0.55;
      const pole = new THREE.Mesh(
        new THREE.BoxGeometry(0.045, 0.55, 0.045),
        new THREE.MeshStandardMaterial({ color: 0x3b404b, flatShading: true })
      );
      pole.position.set(postX, Y_SIDEWALK + 0.275, postZ);
      beaconGroup.add(pole);

      const beaconMat = this.beaconIdleMat.clone();
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.11, 0.11), beaconMat);
      head.position.set(postX, Y_SIDEWALK + 0.58, postZ);
      beaconGroup.add(head);
      this.group.add(beaconGroup);

      const spot: CrosswalkSpot = {
        id: `cw-${gx}-${gz}`,
        gx,
        gz,
        axis: isEWRoad ? 'EW_ROAD' : 'NS_ROAD',
        kind: 'midblock',
        intersectionId: null,
        schoolPriority,
        startA,
        startB,
        state: 'IDLE',
        stateTimer: 0,
        beaconGroup,
        beaconMat,
      };
      this.spots.push(spot);
      this.spotByCell.set(`${gx},${gz}`, spot);
    }

    // 2. Signalized intersection crosswalks (core school, downtown, station, hospital)
    const intCrossings: Array<{ gx: number; gz: number; axis: 'EW_ROAD' | 'NS_ROAD'; school: boolean }> = [
      { gx: 6, gz: 7, axis: 'EW_ROAD', school: true },
      { gx: 11, gz: 7, axis: 'EW_ROAD', school: true },
      { gx: 11, gz: 7, axis: 'NS_ROAD', school: true },
      { gx: 16, gz: 7, axis: 'EW_ROAD', school: false },
      { gx: 21, gz: 7, axis: 'EW_ROAD', school: false },
      { gx: 11, gz: 12, axis: 'EW_ROAD', school: true },
      { gx: 16, gz: 12, axis: 'EW_ROAD', school: false },
      { gx: 16, gz: 12, axis: 'NS_ROAD', school: false },
      { gx: 21, gz: 12, axis: 'EW_ROAD', school: false },
      { gx: 16, gz: 17, axis: 'EW_ROAD', school: false },
    ];

    for (const ic of intCrossings) {
      const cx = gridToWorldX(ic.gx);
      const cz = gridToWorldZ(ic.gz);
      const armOffset = 0.78;
      const startA: [number, number] =
        ic.axis === 'EW_ROAD' ? [cx + armOffset, cz - CURB_OFFSET] : [cx - CURB_OFFSET, cz + armOffset];
      const startB: [number, number] =
        ic.axis === 'EW_ROAD' ? [cx + armOffset, cz + CURB_OFFSET] : [cx + CURB_OFFSET, cz + armOffset];

      this.spots.push({
        id: `icw-${ic.gx}-${ic.gz}-${ic.axis}`,
        gx: ic.gx,
        gz: ic.gz,
        axis: ic.axis,
        kind: 'intersection',
        intersectionId: `int-${ic.gx}-${ic.gz}`,
        schoolPriority: ic.school,
        startA,
        startB,
        state: 'IDLE',
        stateTimer: 0,
      });
    }
  }

  configureForScenario(schoolRush: boolean): void {
    this.schoolRush = schoolRush;
    this.completedCrossings = 0;
    this.schoolCompletedCrossings = 0;
    this.clearPedestrians();

    // Reset midblock beacons
    for (const spot of this.spots) {
      spot.state = 'IDLE';
      spot.stateTimer = 0;
      this.updateBeaconVisual(spot);
    }

    // Spawn pedestrians at crosswalks
    let idx = 0;
    for (const spot of this.spots) {
      let count = 1;
      if (schoolRush) {
        count = spot.schoolPriority ? (spot.gx === 8 && spot.gz === 7 ? 5 : 3) : 1;
      } else {
        // Keep moderate presence near school, station, downtown
        count = spot.gx === 8 || spot.gx === 14 || spot.gx === 13 || spot.gx === 16 ? 2 : 1;
      }

      for (let i = 0; i < count; i++) {
        // Variants 0 and 4 have backpacks (great for school!)
        const variant = spot.schoolPriority && schoolRush ? (i % 2 === 0 ? 0 : (i % 4 === 1 ? 4 : i % 8)) : idx % 8;
        const mesh = getPedestrianTemplate(variant).clone(true);
        const dir: 1 | -1 = i % 2 === 0 ? 1 : -1;
        const start = dir === 1 ? spot.startA : spot.startB;
        const end = dir === 1 ? spot.startB : spot.startA;
        const jitter = (i - (count - 1) * 0.5) * 0.22;

        const px = start[0] + (spot.axis === 'EW_ROAD' ? jitter : 0);
        const pz = start[1] + (spot.axis === 'NS_ROAD' ? jitter : 0);
        mesh.position.set(px, Y_SIDEWALK, pz);
        mesh.rotation.y = Math.atan2(-(end[0] - start[0]), -(end[1] - start[1]));
        this.group.add(mesh);

        this.peds.push({
          id: `dyn-ped-${idx++}`,
          mesh,
          spot,
          direction: dir,
          state: 'PAUSED_ON_CURB',
          progress: 0,
          waitTime: 0,
          pauseTimer: 0.5 + (idx % 5) * 0.65,
          speed: 0.72 + (idx % 3) * 0.1,
          walkPhase: idx * 0.9,
        });
      }
    }
  }

  private clearPedestrians(): void {
    for (const p of this.peds) {
      this.group.remove(p.mesh);
    }
    this.peds = [];
  }

  reset(): void {
    this.configureForScenario(this.schoolRush);
  }

  /**
   * Returns true if oncoming vehicles should stop before midblock crosswalk cell (gx, gz).
   */
  isMidblockCrosswalkBlocked(gx: number, gz: number): boolean {
    const spot = this.spotByCell.get(`${gx},${gz}`);
    if (spot && (spot.state === 'REQUESTED' || spot.state === 'CROSSING')) return true;
    // Also check if any pedestrian is physically still inside the asphalt crossing (midblock or intersection)
    for (const p of this.peds) {
      if (p.spot.gx === gx && p.spot.gz === gz && p.state === 'CROSSING') return true;
    }
    return false;
  }

  hasCrossingPedestrianAt(gx: number, gz: number): boolean {
    for (const p of this.peds) {
      if (p.spot.gx === gx && p.spot.gz === gz && p.state === 'CROSSING') return true;
    }
    return false;
  }

  getActivePedestrianCount(): number {
    return this.peds.length;
  }

  getSchoolCrossingStatus(): { waiting: number; crossing: number } {
    let waiting = 0;
    let crossing = 0;
    for (const p of this.peds) {
      if (!p.spot.schoolPriority) continue;
      if (p.state === 'WAITING') waiting++;
      else if (p.state === 'CROSSING') crossing++;
    }
    return { waiting, crossing };
  }

  update(
    dt: number,
    intersectionController: IntersectionController,
    isRoadCellOccupiedByVehicle: (gx: number, gz: number) => boolean
  ): Map<string, { count: number; maxWait: number }> {
    const pedRequestsByIntersection = new Map<string, { count: number; maxWait: number }>();

    // 1. Update pedestrian curb timers & gather waiting requests per spot
    const waitingAtMidblock = new Map<string, number>();

    for (const p of this.peds) {
      if (p.state === 'PAUSED_ON_CURB') {
        p.pauseTimer -= dt;
        if (p.pauseTimer <= 0) {
          p.state = 'WAITING';
          p.waitTime = 0;
        }
      } else if (p.state === 'WAITING') {
        p.waitTime += dt;
        if (p.spot.kind === 'intersection' && p.spot.intersectionId) {
          const entry = pedRequestsByIntersection.get(p.spot.intersectionId) ?? {
            count: 0,
            maxWait: 0,
          };
          entry.count++;
          if (p.waitTime > entry.maxWait) entry.maxWait = p.waitTime;
          pedRequestsByIntersection.set(p.spot.intersectionId, entry);
        } else if (p.spot.kind === 'midblock') {
          waitingAtMidblock.set(p.spot.id, (waitingAtMidblock.get(p.spot.id) ?? 0) + 1);
        }
      }
    }

    // 2. Update midblock crosswalk beacon state machines
    for (const spot of this.spots) {
      if (spot.kind !== 'midblock') continue;
      spot.stateTimer += dt;
      const waitingCount = waitingAtMidblock.get(spot.id) ?? 0;
      const anyCrossingHere = this.peds.some((p) => p.spot === spot && p.state === 'CROSSING');

      if (spot.state === 'IDLE') {
        if (waitingCount > 0) {
          spot.state = 'REQUESTED';
          spot.stateTimer = 0;
        }
      } else if (spot.state === 'REQUESTED') {
        // Wait 1.65s for any committed vehicles to clear the crosswalk tile, and never release while occupied
        const tileBusy = isRoadCellOccupiedByVehicle(spot.gx, spot.gz);
        if (!tileBusy && spot.stateTimer >= 1.65) {
          spot.state = 'CROSSING';
          spot.stateTimer = 0;
        } else if (waitingCount === 0 && !anyCrossingHere) {
          spot.state = 'IDLE';
          spot.stateTimer = 0;
        }
      } else if (spot.state === 'CROSSING') {
        if ((!anyCrossingHere && spot.stateTimer >= 1.5) || spot.stateTimer >= 6.5) {
          if (!anyCrossingHere) {
            spot.state = 'COOLDOWN';
            spot.stateTimer = 0;
          }
        }
      } else if (spot.state === 'COOLDOWN') {
        const minVehicleInterval = this.schoolRush && spot.schoolPriority ? 3.8 : 6.8;
        if (spot.stateTimer >= minVehicleInterval) {
          spot.state = 'IDLE';
          spot.stateTimer = 0;
        }
      }

      this.updateBeaconVisual(spot);
    }

    // 3. Move pedestrians safely
    for (const p of this.peds) {
      if (p.state === 'WAITING') {
        let canStart = false;
        if (p.spot.kind === 'intersection' && p.spot.intersectionId) {
          const agent = intersectionController.agents.get(p.spot.intersectionId);
          const freshWalk = agent ? agent.phase === 'PED_CROSSING' && agent.phaseElapsed < 2.6 : false;
          canStart =
            freshWalk &&
            !isRoadCellOccupiedByVehicle(p.spot.gx, p.spot.gz);
        } else if (p.spot.kind === 'midblock') {
          canStart =
            p.spot.state === 'CROSSING' &&
            !isRoadCellOccupiedByVehicle(p.spot.gx, p.spot.gz);
        }

        if (canStart) {
          p.state = 'CROSSING';
          p.progress = 0;
          p.waitTime = 0;
        }
      }

      if (p.state === 'CROSSING') {
        const start = p.direction === 1 ? p.spot.startA : p.spot.startB;
        const end = p.direction === 1 ? p.spot.startB : p.spot.startA;
        const dist = Math.hypot(end[0] - start[0], end[1] - start[1]) || 1.6;
        // Walk slightly faster if signal is clearing so nobody is stranded
        const clearingBoost =
          p.spot.kind === 'intersection' &&
          p.spot.intersectionId &&
          !intersectionController.isPedestrianWalk(p.spot.intersectionId)
            ? 1.45
            : 1.0;

        p.progress += ((p.speed * clearingBoost) / dist) * dt;
        p.walkPhase += dt * 11;

        if (p.progress >= 1) {
          p.progress = 0;
          this.completedCrossings++;
          if (p.spot.schoolPriority) this.schoolCompletedCrossings++;
          p.direction = p.direction === 1 ? -1 : 1;
          p.state = 'PAUSED_ON_CURB';
          p.pauseTimer =
            this.schoolRush && p.spot.schoolPriority
              ? 1.2 + this.randFn() * 1.8
              : 2.5 + this.randFn() * 4.0;
          const nextStart = p.direction === 1 ? p.spot.startA : p.spot.startB;
          const nextEnd = p.direction === 1 ? p.spot.startB : p.spot.startA;
          p.mesh.position.set(nextStart[0], Y_SIDEWALK, nextStart[1]);
          p.mesh.rotation.y = Math.atan2(-(nextEnd[0] - nextStart[0]), -(nextEnd[1] - nextStart[1]));
        } else {
          const x = start[0] + (end[0] - start[0]) * p.progress;
          const z = start[1] + (end[1] - start[1]) * p.progress;
          const onRoad = p.progress > 0.12 && p.progress < 0.88;
          const baseY = onRoad ? Y_ASPHALT : Y_SIDEWALK;
          const bob = Math.abs(Math.sin(p.walkPhase)) * 0.015;
          p.mesh.position.set(x, baseY + bob, z);
          p.mesh.rotation.y = Math.atan2(-(end[0] - start[0]), -(end[1] - start[1]));
        }
      }
    }

    return pedRequestsByIntersection;
  }

  private updateBeaconVisual(spot: CrosswalkSpot): void {
    if (!spot.beaconMat) return;
    if (spot.state === 'CROSSING') {
      spot.beaconMat.color.set(0x22c55e);
      spot.beaconMat.emissive.set(0x16a34a);
      spot.beaconMat.emissiveIntensity = 1.8;
    } else if (spot.state === 'REQUESTED') {
      spot.beaconMat.color.set(0xf59e0b);
      spot.beaconMat.emissive.set(0xd97706);
      spot.beaconMat.emissiveIntensity = 1.6;
    } else {
      spot.beaconMat.color.set(0x334155);
      spot.beaconMat.emissive.set(0x0f172a);
      spot.beaconMat.emissiveIntensity = 0.2;
    }
  }
}
