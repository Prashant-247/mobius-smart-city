import * as THREE from 'three';
import { Y_ASPHALT, gridToWorldX, gridToWorldZ } from '../city/roadNetwork';
import type { EmergencyIntersectionRequest, IntersectionController } from './intersectionController';
import { sampleEdgeAt, type RoadGraph } from './roadGraph';
import type { EmergencyStage } from './types';
import type { SimulatedVehicle, VehicleController } from './vehicleController';

export class EmergencyManager {
  readonly group = new THREE.Group();
  private active = false;
  private ambulance: SimulatedVehicle | null = null;
  private dispatchCount = 0;
  private retryDelay = 0;
  private dispatchElapsed = 0;
  responseTimeSec = 0;
  preemptedIntersections = new Set<string>();

  stage: EmergencyStage = 'inactive';
  detail = 'No active emergency dispatch';

  private routeRibbonGroup = new THREE.Group();
  private markerRing: THREE.Mesh;
  private routePulse = 0;
  private routeDotMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 1.8,
    transparent: true,
    opacity: 0.85,
    roughness: 0.3,
  });
  private destRingMat = new THREE.MeshStandardMaterial({
    color: 0xf43f5e,
    emissive: 0xe11d48,
    emissiveIntensity: 1.8,
    transparent: true,
    opacity: 0.9,
    side: THREE.DoubleSide,
  });

  constructor(private roadGraph: RoadGraph) {
    this.group.name = 'sim-emergency';
    this.group.add(this.routeRibbonGroup);

    const ringGeo = new THREE.RingGeometry(0.45, 0.65, 24);
    ringGeo.rotateX(-Math.PI / 2);
    this.markerRing = new THREE.Mesh(ringGeo, this.destRingMat);
    this.markerRing.visible = false;
    this.group.add(this.markerRing);
  }

  setActive(active: boolean, vehicleController: VehicleController): void {
    this.active = active;
    this.clearVisuals();
    this.ambulance = null;
    this.retryDelay = 0;
    this.dispatchElapsed = 0;
    this.responseTimeSec = 0;
    this.preemptedIntersections.clear();

    if (!active) {
      this.stage = 'inactive';
      this.detail = 'No active emergency dispatch';
      return;
    }

    this.dispatchAmbulance(vehicleController);
  }

  dispatchAmbulance(vehicleController: VehicleController): void {
    this.clearVisuals();
    this.dispatchCount++;
    this.retryDelay = 0;
    this.dispatchElapsed = 0;
    this.responseTimeSec = 0;
    this.preemptedIntersections.clear();

    // Route A: Mobius General Hospital (23,7) -> Downtown (16,7) -> Grand Ave -> Central Bridge -> South Bank Park (12,22)
    // Route B: Mobius General Hospital (22,12) -> Midtown (16,12) -> Univ Ave (11,12) -> School/West (4,7)
    const useRouteA = this.dispatchCount % 2 === 1;
    const startEdge = useRouteA
      ? this.roadGraph.findEdgeAt(23, 7, 'W')
      : this.roadGraph.findEdgeAt(22, 12, 'W');
    const goalEdge = useRouteA
      ? this.roadGraph.findEdgeAt(12, 22, 'W')
      : this.roadGraph.findEdgeAt(4, 7, 'W');

    if (!startEdge || !goalEdge) {
      this.stage = 'inactive';
      this.detail = 'Unable to resolve emergency route';
      return;
    }

    const route = this.roadGraph.findRoute(startEdge.id, goalEdge.id, { avoidClosed: true });
    if (!route || route.length < 3) {
      this.stage = 'inactive';
      this.detail = 'Emergency route blocked';
      return;
    }

    const spawnPt = sampleEdgeAt(startEdge, 0.25);
    if (!vehicleController.isSpaceClearForSpawn(spawnPt.x, spawnPt.y, spawnPt.z, 0.563, 0.75)) {
      this.ambulance = null;
      this.retryDelay = 0.4;
      this.stage = 'emergency_active';
      this.detail = 'Waiting for hospital bay clearance';
      return;
    }

    const veh = vehicleController.spawnVehicle({
      kind: 'ambulancia',
      routeEdgeIds: route,
      startS: 0.25,
      initialSpeed: 2.5,
      isEmergency: true,
    });

    if (!veh) {
      this.stage = 'inactive';
      this.detail = 'Waiting for hospital bay clearance';
      return;
    }

    this.ambulance = veh;
    this.stage = 'emergency_active';
    this.detail = useRouteA
      ? 'Dispatched from General Hospital → South Bank Medical Call'
      : 'Dispatched from General Hospital → West Campus Emergency';

    this.buildRouteVisuals(route);
  }

  private buildRouteVisuals(route: string[]): void {
    this.clearVisuals();
    const dotGeo = new THREE.BoxGeometry(0.16, 0.014, 0.34);

    for (let i = 0; i < route.length; i++) {
      const edge = this.roadGraph.edges.get(route[i]);
      if (!edge) continue;
      // Place 2 glowing corridor markers per tile along exact lane path
      for (const frac of [0.25, 0.75]) {
        const pt = sampleEdgeAt(edge, edge.length * frac);
        const m = new THREE.Mesh(dotGeo, this.routeDotMat);
        m.position.set(pt.x, pt.y + 0.022, pt.z);
        m.rotation.set(pt.pitch, pt.ry, 0);
        m.userData.routeIndex = i;
        this.routeRibbonGroup.add(m);
      }
    }

    const lastEdge = this.roadGraph.edges.get(route[route.length - 1]);
    if (lastEdge) {
      const endPt = sampleEdgeAt(lastEdge, lastEdge.length * 0.5);
      this.markerRing.position.set(endPt.x, endPt.y + 0.026, endPt.z);
      this.markerRing.visible = true;
    }
  }

  private clearVisuals(): void {
    while (this.routeRibbonGroup.children.length > 0) {
      this.routeRibbonGroup.remove(this.routeRibbonGroup.children[0]);
    }
    this.markerRing.visible = false;
  }

  reset(vehicleController: VehicleController): void {
    this.dispatchCount = 0;
    this.setActive(this.active, vehicleController);
  }

  update(
    dt: number,
    vehicleController: VehicleController,
    intersectionController: IntersectionController
  ): EmergencyIntersectionRequest[] {
    if (!this.active) return [];

    this.routePulse += dt;
    this.routeDotMat.emissiveIntensity = 1.3 + Math.sin(this.routePulse * 5.0) * 0.6;
    if (this.markerRing.visible) {
      const s = 1 + Math.sin(this.routePulse * 4.5) * 0.16;
      this.markerRing.scale.set(s, 1, s);
    }

    // Check if ambulance finished its trip
    if (this.ambulance && this.ambulance.reachedDestination) {
      this.responseTimeSec = this.dispatchElapsed;
      this.ambulance = null;
      this.stage = 'destination_reached';
      this.detail = `Destination reached in ${this.responseTimeSec.toFixed(1)}s · Signals returned to adaptive mode`;
      this.clearVisuals();
      return [];
    }

    if (!this.ambulance) {
      if (this.retryDelay > 0) {
        this.retryDelay -= dt;
        if (this.retryDelay <= 0) {
          this.dispatchAmbulance(vehicleController);
        }
      }
      return [];
    }

    this.dispatchElapsed += dt;

    // Hide already-traversed route markers
    const curIdx = this.ambulance.routeIndex;
    for (const child of this.routeRibbonGroup.children) {
      child.visible = (child.userData.routeIndex as number) >= curIdx;
    }

    // Look ahead up to 18 units along ambulance route for signalized intersections
    const requests: EmergencyIntersectionRequest[] = [];
    let distAccum = this.ambulance.edge.length - this.ambulance.s;

    // Also include current intersection if ambulance is still inside it!
    if (this.ambulance.edge.isIntersection && this.ambulance.edge.intersectionId) {
      const axis =
        this.ambulance.edge.incomingDir === 'N' || this.ambulance.edge.incomingDir === 'S'
          ? 'NS'
          : 'EW';
      requests.push({
        intersectionId: this.ambulance.edge.intersectionId,
        axis,
        distance: 0,
      });
    }

    for (
      let i = curIdx + 1;
      i < this.ambulance.routeEdgeIds.length && distAccum < 25.0;
      i++
    ) {
      const edge = this.roadGraph.edges.get(this.ambulance.routeEdgeIds[i]);
      if (!edge) break;
      if (
        edge.isIntersection &&
        edge.intersectionId &&
        intersectionController.hasSignalizedIntersection(edge.intersectionId)
      ) {
        const axis: 'NS' | 'EW' =
          edge.incomingDir === 'N' || edge.incomingDir === 'S' ? 'NS' : 'EW';
        requests.push({
          intersectionId: edge.intersectionId,
          axis,
          distance: distAccum,
        });
      }
      distAccum += edge.length;
    }

    // Update human-readable live status
    if (this.ambulance.edge.isIntersection && this.ambulance.edge.intersectionId) {
      this.preemptedIntersections.add(this.ambulance.edge.intersectionId);
      this.stage = 'route_cleared';
      this.detail = `Clearing ${this.ambulance.edge.intersectionId} · Priority green active`;
    } else if (requests.length > 0) {
      const nearest = requests[0];
      const agent = intersectionController.agents.get(nearest.intersectionId);
      const granted =
        agent &&
        ((nearest.axis === 'NS' && agent.phase === 'NS_GREEN') ||
          (nearest.axis === 'EW' && agent.phase === 'EW_GREEN'));

      if (granted) {
        this.preemptedIntersections.add(nearest.intersectionId);
        this.stage = 'signal_priority_granted';
        this.detail = `Signal priority granted at ${nearest.intersectionId} (${nearest.distance.toFixed(1)}m)`;
      } else {
        this.stage = 'approaching_intersection';
        this.detail = `Approaching ${nearest.intersectionId} · Clearing conflicting traffic`;
      }
    } else {
      this.stage = 'emergency_active';
      const gx = Math.round(this.ambulance.edge.gx);
      const gz = Math.round(this.ambulance.edge.gz);
      const cx = gridToWorldX(gx);
      const cz = gridToWorldZ(gz);
      void cx;
      void cz;
      void Y_ASPHALT;
      this.detail = `Emergency active · En route (${gx}, ${gz})`;
    }

    return requests;
  }
}
