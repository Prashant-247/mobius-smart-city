import * as THREE from 'three';
import { createPoliceCarFromTemplate } from '../city/customGeometry';
import type { ModelAssetCache } from '../city/modelLoader';
import { LANE_OFFSET, Y_ASPHALT, gridToWorldX, gridToWorldZ } from '../city/roadNetwork';
import type { RoadGraph } from './roadGraph';
import type { VehicleController } from './vehicleController';

const ACCIDENT_CELLS: Array<[number, number]> = [
  [17, 12],
  [18, 12],
  [19, 12],
  [20, 12],
];

export class AccidentManager {
  readonly group = new THREE.Group();
  active = false;
  cleared = false;
  reroutedVehiclesCount = 0;
  incidentActivatedAt: number | null = null;
  incidentDurationSec = 0;

  private built = false;
  private pulseTimer = 0;
  private hazardMat = new THREE.MeshStandardMaterial({
    color: 0xff9a2e,
    emissive: 0xff6b00,
    emissiveIntensity: 2.2,
    roughness: 0.3,
  });
  private hazardOffMat = new THREE.MeshStandardMaterial({
    color: 0x7c2d12,
    emissive: 0x000000,
    roughness: 0.6,
  });
  private policeRedMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xdc2626,
    emissiveIntensity: 2.5,
  });
  private policeBlueMat = new THREE.MeshStandardMaterial({
    color: 0x3b82f6,
    emissive: 0x2563eb,
    emissiveIntensity: 2.5,
  });

  private hazardMeshes: THREE.Mesh[] = [];
  private policeBeaconLeft?: THREE.Mesh;
  private policeBeaconRight?: THREE.Mesh;
  private indicatorRing?: THREE.Mesh;

  constructor(private assetCache: ModelAssetCache, private roadGraph: RoadGraph) {
    this.group.name = 'sim-accident';
    this.group.visible = false;
  }

  private ensureBuilt(): void {
    if (this.built) return;
    this.built = true;

    const cz = gridToWorldZ(12);
    const coneMat = new THREE.MeshStandardMaterial({ color: 0xf97316, flatShading: true });
    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, flatShading: true });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x334155, flatShading: true });

    // Crash vehicles in the center of the closed block (gx = 18.5, gz = 12)
    const cxCrash = (gridToWorldX(18) + gridToWorldX(19)) / 2;
    const car1 = this.assetCache.instantiate('veiculos/carro', cxCrash - 0.35, Y_ASPHALT, cz + 0.22, -1.15);
    const car2 = this.assetCache.instantiate('veiculos/taxi', cxCrash + 0.32, Y_ASPHALT, cz - 0.12, 2.05);
    this.group.add(car1, car2);

    // Police responder unit blocking behind crash
    const polBase = this.assetCache.getCached('veiculos/carro_eletrico');
    if (polBase) {
      const pol = createPoliceCarFromTemplate(polBase);
      pol.position.set(gridToWorldX(17) + 0.45, Y_ASPHALT, cz + LANE_OFFSET);
      pol.rotation.y = -Math.PI / 2 + 0.25;
      const bGeo = new THREE.BoxGeometry(0.11, 0.06, 0.08);
      this.policeBeaconLeft = new THREE.Mesh(bGeo, this.policeRedMat);
      this.policeBeaconLeft.position.set(-0.08, 0.5, 0.02);
      this.policeBeaconRight = new THREE.Mesh(bGeo, this.policeBlueMat);
      this.policeBeaconRight.position.set(0.08, 0.5, 0.02);
      pol.add(this.policeBeaconLeft, this.policeBeaconRight);
      this.group.add(pol);
    }

    // Road-closed barricades & cones at both ends of closed block (gx=16.65 and gx=20.35)
    for (const endX of [gridToWorldX(17) - 0.8, gridToWorldX(20) + 0.8]) {
      // Barricade crossbar across both lanes
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.24, 1.28), coneMat);
      bar.position.set(endX, Y_ASPHALT + 0.2, cz);
      bar.castShadow = true;
      this.group.add(bar);

      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.09, 0.9), whiteMat);
      stripe.position.set(endX, Y_ASPHALT + 0.22, cz);
      this.group.add(stripe);

      for (const lz of [-0.45, 0.45]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.2, 0.06), darkMat);
        leg.position.set(endX, Y_ASPHALT + 0.1, cz + lz);
        this.group.add(leg);

        const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, 0.12), this.hazardMat);
        lamp.position.set(endX, Y_ASPHALT + 0.37, cz + lz);
        this.group.add(lamp);
        this.hazardMeshes.push(lamp);
      }

      // Traffic cones
      for (const zOff of [-0.52, -0.18, 0.18, 0.52]) {
        const cone = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.22, 6), coneMat);
        cone.position.set(endX + (endX < cxCrash ? 0.35 : -0.35), Y_ASPHALT + 0.11, cz + zOff);
        cone.castShadow = true;
        this.group.add(cone);
      }
    }

    // Subtle pulsing incident zone ring on ground
    const ringGeo = new THREE.RingGeometry(0.85, 1.05, 28);
    ringGeo.rotateX(-Math.PI / 2);
    this.indicatorRing = new THREE.Mesh(
      ringGeo,
      new THREE.MeshStandardMaterial({
        color: 0xf97316,
        emissive: 0xea580c,
        emissiveIntensity: 1.5,
        transparent: true,
        opacity: 0.7,
        side: THREE.DoubleSide,
      })
    );
    this.indicatorRing.position.set(cxCrash, Y_ASPHALT + 0.015, cz);
    this.group.add(this.indicatorRing);
  }

  activate(vehicleController: VehicleController, simTime = 0): number {
    this.ensureBuilt();
    this.active = true;
    this.cleared = false;
    this.pulseTimer = 0;
    this.incidentActivatedAt = simTime;
    this.incidentDurationSec = 0;
    this.group.visible = true;

    for (const [gx, gz] of ACCIDENT_CELLS) {
      this.roadGraph.setCellClosed(gx, gz, true);
    }

    // Safely remove any vehicle caught inside crash zone and reroute affected vehicles
    const rerouted = vehicleController.evacuateAndRerouteClosures();
    this.reroutedVehiclesCount += rerouted;
    return rerouted;
  }

  clearIncident(): void {
    this.active = false;
    this.cleared = true;
    this.group.visible = false;
    for (const [gx, gz] of ACCIDENT_CELLS) {
      this.roadGraph.setCellClosed(gx, gz, false);
    }
  }

  deactivateCompletely(): void {
    this.active = false;
    this.cleared = false;
    this.reroutedVehiclesCount = 0;
    this.incidentActivatedAt = null;
    this.incidentDurationSec = 0;
    this.group.visible = false;
    for (const [gx, gz] of ACCIDENT_CELLS) {
      this.roadGraph.setCellClosed(gx, gz, false);
    }
  }

  update(dt: number): void {
    if (!this.active) return;
    this.pulseTimer += dt;
    this.incidentDurationSec += dt;

    const flash = Math.floor(this.pulseTimer * 3.5) % 2 === 0;
    for (const m of this.hazardMeshes) {
      m.material = flash ? this.hazardMat : this.hazardOffMat;
    }

    if (this.policeBeaconLeft && this.policeBeaconRight) {
      const polBlink = Math.floor(this.pulseTimer * 6.5) % 2 === 0;
      this.policeBeaconLeft.material = polBlink ? this.policeRedMat : this.hazardOffMat;
      this.policeBeaconRight.material = !polBlink ? this.policeBlueMat : this.hazardOffMat;
    }

    if (this.indicatorRing) {
      const s = 1 + Math.sin(this.pulseTimer * 3.5) * 0.12;
      this.indicatorRing.scale.set(s, 1, s);
    }
  }
}
