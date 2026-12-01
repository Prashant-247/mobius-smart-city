import * as THREE from 'three';
import { createPoliceCarFromTemplate } from '../city/customGeometry';
import type { ModelAssetCache } from '../city/modelLoader';
import type { IntersectionController } from './intersectionController';
import type { PedestrianManager } from './pedestrianManager';
import type { RailwayController } from './railwayController';
import { sampleEdgeAt, type CompiledLaneEdge, type RoadGraph } from './roadGraph';
import type { VehicleKind } from './types';

export interface VehicleSpec {
  halfLength: number;
  halfWidth: number;
  baseSpeed: number;
  accel: number;
  decel: number;
  weight: number;
}

export const VEHICLE_SPECS: Record<VehicleKind, VehicleSpec> = {
  carro: { halfLength: 0.462, halfWidth: 0.24, baseSpeed: 4.3, accel: 3.1, decel: 5.8, weight: 28 },
  carro_eletrico: { halfLength: 0.487, halfWidth: 0.24, baseSpeed: 4.45, accel: 3.4, decel: 6.0, weight: 22 },
  taxi: { halfLength: 0.487, halfWidth: 0.24, baseSpeed: 4.25, accel: 3.0, decel: 5.6, weight: 16 },
  onibus: { halfLength: 0.913, halfWidth: 0.28, baseSpeed: 3.35, accel: 2.0, decel: 4.2, weight: 11 },
  caminhao: { halfLength: 0.72, halfWidth: 0.28, baseSpeed: 3.25, accel: 1.9, decel: 4.0, weight: 10 },
  caminhao_lixo: { halfLength: 0.76, halfWidth: 0.28, baseSpeed: 3.05, accel: 1.8, decel: 3.8, weight: 5 },
  caminhao_pipa: { halfLength: 0.75, halfWidth: 0.28, baseSpeed: 3.15, accel: 1.85, decel: 3.9, weight: 4 },
  policia: { halfLength: 0.487, halfWidth: 0.24, baseSpeed: 4.6, accel: 3.4, decel: 6.2, weight: 3 },
  caminhao_bombeiros: { halfLength: 0.79, halfWidth: 0.28, baseSpeed: 4.1, accel: 2.5, decel: 4.8, weight: 1 },
  ambulancia: { halfLength: 0.563, halfWidth: 0.26, baseSpeed: 5.7, accel: 4.0, decel: 6.8, weight: 0 },
};

export interface SimulatedVehicle {
  id: string;
  kind: VehicleKind;
  mesh: THREE.Group;
  edge: CompiledLaneEdge;
  s: number;
  speed: number;
  desiredSpeed: number;
  halfLength: number;
  accel: number;
  decel: number;
  followGapBias: number;
  x: number;
  y: number;
  z: number;
  ry: number;
  pitch: number;
  routeEdgeIds: string[];
  routeIndex: number;
  goalEdgeId: string;
  waitTime: number;
  totalTripTime: number;
  isEmergency: boolean;
  reachedDestination: boolean;
  beaconLeft?: THREE.Mesh;
  beaconRight?: THREE.Mesh;
}

export class VehicleController {
  readonly group = new THREE.Group();
  readonly vehicles: SimulatedVehicle[] = [];
  private pool = new Map<VehicleKind, THREE.Group[]>();
  private nextId = 1;
  private beaconTimer = 0;

  private beaconRedOn = new THREE.MeshStandardMaterial({
    color: 0xff3b3b,
    emissive: 0xff1e1e,
    emissiveIntensity: 3.0,
    roughness: 0.2,
  });
  private beaconBlueOn = new THREE.MeshStandardMaterial({
    color: 0x3b82f6,
    emissive: 0x2563eb,
    emissiveIntensity: 3.0,
    roughness: 0.2,
  });
  private beaconDim = new THREE.MeshStandardMaterial({
    color: 0x334155,
    emissive: 0x0f172a,
    emissiveIntensity: 0.1,
    roughness: 0.6,
  });

  private randFn: () => number = Math.random;

  constructor(private assetCache: ModelAssetCache, private roadGraph: RoadGraph) {
    this.group.name = 'sim-vehicles';
  }

  setRandomSource(fn: () => number): void {
    this.randFn = fn;
  }

  private rand(): number {
    return this.randFn();
  }

  private acquireMesh(kind: VehicleKind, attachEmergencyBeacons: boolean): {
    mesh: THREE.Group;
    beaconLeft?: THREE.Mesh;
    beaconRight?: THREE.Mesh;
  } {
    const kindPool = this.pool.get(kind);
    if (kindPool && kindPool.length > 0 && !attachEmergencyBeacons) {
      const mesh = kindPool.pop()!;
      mesh.visible = true;
      return { mesh };
    }

    let mesh: THREE.Group;
    if (kind === 'policia') {
      const base = this.assetCache.getCached('veiculos/carro_eletrico');
      if (!base) throw new Error('veiculos/carro_eletrico not cached');
      mesh = createPoliceCarFromTemplate(base);
    } else {
      mesh = this.assetCache.instantiate(`veiculos/${kind}`, 0, 0, 0, 0);
    }

    let beaconLeft: THREE.Mesh | undefined;
    let beaconRight: THREE.Mesh | undefined;
    if (attachEmergencyBeacons) {
      const beaconGeo = new THREE.BoxGeometry(0.11, 0.06, 0.08);
      beaconLeft = new THREE.Mesh(beaconGeo, this.beaconRedOn);
      beaconLeft.position.set(-0.08, 0.65, -0.18);
      beaconRight = new THREE.Mesh(beaconGeo, this.beaconBlueOn);
      beaconRight.position.set(0.08, 0.65, -0.18);
      mesh.add(beaconLeft);
      mesh.add(beaconRight);
    }

    return { mesh, beaconLeft, beaconRight };
  }

  private releaseMesh(v: SimulatedVehicle): void {
    this.group.remove(v.mesh);
    if (v.isEmergency) return; // Don't pool custom-beacon emergency meshes into regular pool
    let arr = this.pool.get(v.kind);
    if (!arr) {
      arr = [];
      this.pool.set(v.kind, arr);
    }
    if (arr.length < 40) {
      arr.push(v.mesh);
    }
  }

  spawnVehicle(params: {
    kind: VehicleKind;
    routeEdgeIds: string[];
    startS?: number;
    initialSpeed?: number;
    isEmergency?: boolean;
  }): SimulatedVehicle | null {
    const { kind, routeEdgeIds, startS = 0.2, initialSpeed = 1.6, isEmergency = false } = params;
    if (routeEdgeIds.length === 0) return null;
    const edge = this.roadGraph.edges.get(routeEdgeIds[0]);
    if (!edge || edge.closed) return null;

    const spec = VEHICLE_SPECS[kind];
    const sample = sampleEdgeAt(edge, startS);
    const { mesh, beaconLeft, beaconRight } = this.acquireMesh(kind, isEmergency);

    mesh.position.set(sample.x, sample.y, sample.z);
    mesh.rotation.set(sample.pitch, sample.ry, 0);
    this.group.add(mesh);

    const speedJitter = isEmergency ? 1.0 : 0.88 + this.rand() * 0.24;
    const veh: SimulatedVehicle = {
      id: `simv-${this.nextId++}`,
      kind,
      mesh,
      edge,
      s: startS,
      speed: initialSpeed,
      desiredSpeed: spec.baseSpeed * speedJitter,
      halfLength: spec.halfLength,
      accel: spec.accel,
      decel: spec.decel,
      followGapBias: this.rand() * 0.18,
      x: sample.x,
      y: sample.y,
      z: sample.z,
      ry: sample.ry,
      pitch: sample.pitch,
      routeEdgeIds: [...routeEdgeIds],
      routeIndex: 0,
      goalEdgeId: routeEdgeIds[routeEdgeIds.length - 1],
      waitTime: 0,
      totalTripTime: 0,
      isEmergency,
      reachedDestination: false,
      beaconLeft,
      beaconRight,
    };
    this.vehicles.push(veh);
    return veh;
  }

  clearAll(): void {
    for (const v of this.vehicles) {
      this.releaseMesh(v);
    }
    this.vehicles.length = 0;
  }

  /**
   * Checks if placing a vehicle at (x, y, z) with `halfLength` would overlap any active vehicle.
   */
  isSpaceClearForSpawn(x: number, y: number, z: number, halfLength: number, extraMargin = 0.65): boolean {
    for (const other of this.vehicles) {
      if (Math.abs(other.y - y) > 0.8) continue;
      const dist = Math.hypot(other.x - x, other.z - z);
      if (dist < halfLength + other.halfLength + extraMargin) {
        return false;
      }
    }
    return true;
  }

  isRoadCellOccupied(gx: number, gz: number): boolean {
    for (const v of this.vehicles) {
      if (v.edge.level === 'ground' && v.edge.gx === gx && v.edge.gz === gz) {
        return true;
      }
    }
    return false;
  }

  /**
   * Safely evacuates any vehicles sitting directly inside newly closed edges and
   * reroutes all other vehicles whose upcoming paths enter closed segments.
   */
  evacuateAndRerouteClosures(): number {
    for (let i = this.vehicles.length - 1; i >= 0; i--) {
      const v = this.vehicles[i];
      if (v.edge.closed) {
        this.releaseMesh(v);
        this.vehicles.splice(i, 1);
      }
    }
    return this.rerouteAroundClosures();
  }

  /**
   * Reroutes any vehicle whose upcoming route passes through a closed edge.
   * Returns the number of vehicles rerouted.
   */
  rerouteAroundClosures(): number {
    let rerouted = 0;
    for (const v of this.vehicles) {
      const hasClosedAhead = v.routeEdgeIds.some(
        (id, idx) => idx > v.routeIndex && this.roadGraph.isEdgeClosed(id)
      );
      if (!hasClosedAhead) continue;

      // Try rerouting from the next immediate open edge (so vehicle finishes current tile smoothly)
      const nextId = v.routeEdgeIds[v.routeIndex + 1];
      const anchorId =
        nextId && !this.roadGraph.isEdgeClosed(nextId) ? nextId : v.edge.id;

      let newRoute = this.roadGraph.findRoute(anchorId, v.goalEdgeId, { avoidClosed: true });

      // If original goal is closed or unreachable, pick a new open destination
      if (!newRoute) {
        const candidates = this.roadGraph.getSpawnableEdges({ excludeClosed: true });
        if (candidates.length > 0) {
          const altGoal = candidates[Math.floor(this.rand() * candidates.length)];
          newRoute = this.roadGraph.findRoute(anchorId, altGoal.id, { avoidClosed: true });
          if (newRoute) v.goalEdgeId = altGoal.id;
        }
      }

      if (newRoute) {
        if (anchorId === nextId) {
          v.routeEdgeIds = [v.edge.id, ...newRoute];
        } else {
          v.routeEdgeIds = newRoute;
        }
        v.routeIndex = 0;
        rerouted++;
      }
    }
    return rerouted;
  }

  update(
    dt: number,
    intersectionController: IntersectionController,
    pedestrianManager: PedestrianManager,
    railwayController: RailwayController
  ): { completedCount: number } {
    this.beaconTimer += dt;
    const blinkLeft = Math.floor(this.beaconTimer * 6.0) % 2 === 0;

    // Index vehicles by edge ID for fast O(1) lookup along route
    const byEdge = new Map<string, SimulatedVehicle[]>();
    for (const v of this.vehicles) {
      let arr = byEdge.get(v.edge.id);
      if (!arr) {
        arr = [];
        byEdge.set(v.edge.id, arr);
      }
      arr.push(v);
    }

    let completedCount = 0;
    const survivors: SimulatedVehicle[] = [];

    for (const v of this.vehicles) {
      v.totalTripTime += dt;

      // Update emergency beacon flashers
      if (v.isEmergency && v.beaconLeft && v.beaconRight) {
        v.beaconLeft.material = blinkLeft ? this.beaconRedOn : this.beaconDim;
        v.beaconRight.material = !blinkLeft ? this.beaconBlueOn : this.beaconDim;
      }

      // Compute stopping constraint (minimum allowable gap ahead)
      let minBumperGap = 14.0;
      let leaderSpeed = v.desiredSpeed;

      // 1. Check vehicles on the SAME edge ahead of v.s
      const sameEdgeVehs = byEdge.get(v.edge.id) ?? [];
      for (const other of sameEdgeVehs) {
        if (other === v) continue;
        if (other.s > v.s) {
          const gap = other.s - v.s - (v.halfLength + other.halfLength);
          if (gap < minBumperGap) {
            minBumperGap = gap;
            leaderSpeed = other.speed;
          }
        }
      }

      // 2. Walk ahead along route edges (up to 7.5 units) for vehicles, signals, crossings, closures
      let accumDist = v.edge.length - v.s;
      for (let rIdx = v.routeIndex + 1; rIdx < v.routeEdgeIds.length && accumDist < 7.8; rIdx++) {
        const aheadEdge = this.roadGraph.edges.get(v.routeEdgeIds[rIdx]);
        if (!aheadEdge) break;

        // 2a. Closed road check
        if (aheadEdge.closed) {
          const stopGap = accumDist - v.halfLength - 0.35;
          if (stopGap < minBumperGap) {
            minBumperGap = stopGap;
            leaderSpeed = 0;
          }
          break;
        }

        // 2b. Railway crossing gate check + "don't block the tracks" exit clearance check
        if (aheadEdge.isRailCrossing) {
          const stopGap = accumDist - v.halfLength - 0.25;
          let exitBlockedOnTracks = false;
          const postRailId = v.routeEdgeIds[rIdx + 1];
          if (postRailId && stopGap > -0.05) {
            const postVehs = byEdge.get(postRailId);
            if (postVehs) {
              for (const other of postVehs) {
                if (other.s - other.halfLength < v.halfLength * 2 + 0.75) {
                  exitBlockedOnTracks = true;
                  break;
                }
              }
            }
          }
          if (
            (railwayController.isCrossingBlocked(aheadEdge.gx) || exitBlockedOnTracks) &&
            stopGap > -0.05 &&
            stopGap < minBumperGap
          ) {
            minBumperGap = Math.max(0, stopGap);
            leaderSpeed = 0;
          }
        }

        // 2c. Midblock pedestrian crosswalk check
        if (
          aheadEdge.isCrosswalk &&
          pedestrianManager.isMidblockCrosswalkBlocked(aheadEdge.gx, aheadEdge.gz)
        ) {
          const stopGap = accumDist - v.halfLength - 0.2;
          if (stopGap > -0.05 && stopGap < minBumperGap) {
            minBumperGap = Math.max(0, stopGap);
            leaderSpeed = 0;
          }
        }

        // 2d. Signalized intersection check + active pedestrian & box clearance check
        if (aheadEdge.isIntersection && aheadEdge.intersectionId) {
          const sig = intersectionController.getSignalColor(
            aheadEdge.intersectionId,
            aheadEdge.incomingDir
          );
          const distFrontToStop = accumDist - v.halfLength - 0.14;
          const brakingDist = (v.speed * v.speed) / (2 * v.decel) + 0.2;
          const pedStillInBox = pedestrianManager.hasCrossingPedestrianAt(aheadEdge.gx, aheadEdge.gz);

          // Check if a conflicting vehicle is still clearing the intersection box
          let conflictingVehInBox = false;
          for (const other of this.vehicles) {
            if (other === v) continue;
            if (other.edge.intersectionId !== aheadEdge.intersectionId) continue;
            if (other.edge.incomingDir === aheadEdge.incomingDir) continue;
            // Straight opposing traffic (N vs S, E vs W) doesn't cross paths
            const oppStraight =
              aheadEdge.maneuver === 'straight' &&
              other.edge.maneuver === 'straight' &&
              ((aheadEdge.incomingDir === 'N' && other.edge.incomingDir === 'S') ||
                (aheadEdge.incomingDir === 'S' && other.edge.incomingDir === 'N') ||
                (aheadEdge.incomingDir === 'E' && other.edge.incomingDir === 'W') ||
                (aheadEdge.incomingDir === 'W' && other.edge.incomingDir === 'E'));
            if (!oppStraight) {
              conflictingVehInBox = true;
              break;
            }
          }

          // Prevent gridlocking intersection center when exit lane is already blocked
          let exitBlocked = false;
          const exitId = v.routeEdgeIds[rIdx + 1];
          if (exitId && !v.isEmergency) {
            const exitVehs = byEdge.get(exitId);
            if (exitVehs) {
              for (const other of exitVehs) {
                if (other.speed < 0.7 && other.s - other.halfLength < v.halfLength * 2 + 0.32) {
                  exitBlocked = true;
                  break;
                }
              }
            }
          }

          if (sig === 'RED' || pedStillInBox || conflictingVehInBox || exitBlocked) {
            if (distFrontToStop > -0.15 && distFrontToStop < minBumperGap) {
              minBumperGap = Math.max(0, distFrontToStop);
              leaderSpeed = 0;
            }
          } else if (sig === 'YELLOW') {
            // Stop for yellow if we can stop comfortably before the line
            if (distFrontToStop > Math.min(0.4, brakingDist * 0.7) && distFrontToStop < minBumperGap) {
              minBumperGap = Math.max(0, distFrontToStop);
              leaderSpeed = 0;
            }
          }
        }

        // 2e. Vehicles on this upcoming edge
        const aheadVehs = byEdge.get(aheadEdge.id);
        if (aheadVehs) {
          for (const other of aheadVehs) {
            const gap = accumDist + other.s - (v.halfLength + other.halfLength);
            if (gap < minBumperGap) {
              minBumperGap = gap;
              leaderSpeed = other.speed;
            }
          }
        }

        accumDist += aheadEdge.length;
      }

      // 3. Spatial forward-cone check (prevents lateral/intersection-box overlap on turns & merges,
      // while ignoring oncoming straight traffic in the opposite lane)
      const fwdX = -Math.sin(v.ry);
      const fwdZ = -Math.cos(v.ry);
      const rightX = -fwdZ;
      const rightZ = fwdX;
      for (const other of this.vehicles) {
        if (other === v || other.edge === v.edge) continue;
        if (Math.abs(other.y - v.y) > 0.75) continue;
        const dx = other.x - v.x;
        const dz = other.z - v.z;
        const fwdProj = dx * fwdX + dz * fwdZ;
        if (fwdProj <= -0.1) continue;
        const latProj = Math.abs(dx * rightX + dz * rightZ);
        const sameIntersection =
          v.edge.isIntersection &&
          other.edge.isIntersection &&
          v.edge.intersectionId === other.edge.intersectionId;
        const maxLat = sameIntersection ? 0.7 : 0.56;
        if (latProj > maxLat) continue; // Separate lane (opposing lanes are 0.66m apart)

        const otherFwdX = -Math.sin(other.ry);
        const otherFwdZ = -Math.cos(other.ry);
        const headingDot = fwdX * otherFwdX + fwdZ * otherFwdZ;
        const bothStraightOpposite =
          v.edge.maneuver === 'straight' &&
          other.edge.maneuver === 'straight' &&
          headingDot < -0.5;
        if (bothStraightOpposite) continue;
        if (!sameIntersection && headingDot < -0.42) continue; // Ignore oncoming opposite-direction vehicle

        const dist = Math.hypot(dx, dz);
        const minCenterDist = v.halfLength + other.halfLength + 0.44;
        if (dist > minCenterDist + 1.5 || dist < 1e-4) continue;
        const dot = fwdProj / dist;
        if (dot > 0.35) {
          const gap = dist - (v.halfLength + other.halfLength);
          if (gap < minBumperGap) {
            minBumperGap = gap;
            leaderSpeed = Math.min(leaderSpeed, other.speed);
          }
        }
      }

      // 4. Compute desired speed with road speed limits, smooth pre-turn deceleration & car-following
      const isHeavy = v.halfLength > 0.65;
      let targetSpeed = Math.min(v.desiredSpeed, v.isEmergency ? v.desiredSpeed : v.edge.speedLimit);
      if (v.edge.maneuver === 'left' || v.edge.maneuver === 'right') {
        targetSpeed = Math.min(targetSpeed, v.isEmergency ? 3.5 : isHeavy ? 2.15 : 2.55);
      } else if (v.edge.maneuver === 'uturn') {
        targetSpeed = Math.min(targetSpeed, 1.65);
      } else if (!v.isEmergency && v.routeIndex + 1 < v.routeEdgeIds.length) {
        const nextEdge = this.roadGraph.edges.get(v.routeEdgeIds[v.routeIndex + 1]);
        const distToNext = v.edge.length - v.s;
        if (nextEdge && distToNext < 1.6 && (nextEdge.maneuver === 'left' || nextEdge.maneuver === 'right')) {
          targetSpeed = Math.min(targetSpeed, isHeavy ? 2.25 : 2.65);
        }
      }

      const desiredStaticGap = 0.38 + v.followGapBias;
      const timeHeadway = v.isEmergency ? 0.28 : 0.45;
      const safeStoppingDist = desiredStaticGap + v.speed * timeHeadway + (v.speed * v.speed) / (2 * v.decel);

      if (minBumperGap <= desiredStaticGap) {
        targetSpeed = 0;
      } else if (minBumperGap < safeStoppingDist + 0.6) {
        const available = Math.max(0, minBumperGap - desiredStaticGap);
        const maxSafeSpeed = Math.sqrt(2 * v.decel * available);
        const followSpeed = Math.min(
          maxSafeSpeed,
          leaderSpeed + available / Math.max(timeHeadway, 0.2)
        );
        targetSpeed = Math.min(targetSpeed, followSpeed);
      }

      // Smooth acceleration / braking
      if (v.speed < targetSpeed) {
        v.speed = Math.min(targetSpeed, v.speed + v.accel * dt);
      } else if (v.speed > targetSpeed) {
        const brakeRate = minBumperGap < desiredStaticGap + 0.15 ? v.decel * 1.45 : v.decel;
        v.speed = Math.max(targetSpeed, v.speed - brakeRate * dt);
      }

      if (v.speed < 0.03) v.speed = 0;

      // Track waiting time when queued/stopped
      if (v.speed < 0.35) {
        v.waitTime += dt;
      } else if (v.speed > 1.2) {
        v.waitTime = Math.max(0, v.waitTime - dt * 0.4);
      }

      // Advance along route edges
      let ds = v.speed * dt;

      // Hard physical safety net before committing position
      if (ds > 0 && minBumperGap < 0.22) {
        ds = 0;
        v.speed = 0;
      } else if (ds > 0 && minBumperGap < 0.6) {
        ds = Math.min(ds, Math.max(0, minBumperGap - 0.22));
      }

      v.s += ds;

      while (v.s >= v.edge.length) {
        const excess = v.s - v.edge.length;
        if (v.routeIndex + 1 < v.routeEdgeIds.length) {
          const nextEdgeId = v.routeEdgeIds[v.routeIndex + 1];
          const nextEdge = this.roadGraph.edges.get(nextEdgeId);
          if (!nextEdge || nextEdge.closed) {
            v.s = Math.max(0, v.edge.length - 0.05);
            v.speed = 0;
            break;
          }
          v.routeIndex++;
          v.edge = nextEdge;
          v.s = excess;
        } else {
          v.reachedDestination = true;
          break;
        }
      }

      if (v.reachedDestination) {
        this.releaseMesh(v);
        completedCount++;
        continue;
      }

      // Sample exact world transform
      const sample = sampleEdgeAt(v.edge, v.s);
      v.x = sample.x;
      v.y = sample.y;
      v.z = sample.z;
      v.ry = sample.ry;
      v.pitch = sample.pitch;

      v.mesh.position.set(v.x, v.y, v.z);
      v.mesh.rotation.set(v.pitch, v.ry, 0);

      survivors.push(v);
    }

    this.vehicles.length = 0;
    this.vehicles.push(...survivors);

    return { completedCount };
  }
}
