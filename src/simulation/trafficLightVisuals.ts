import * as THREE from 'three';
import type { ModelAssetCache } from '../city/modelLoader';
import type { TrafficLightPlacement } from '../city/types';
import type { IntersectionController } from './intersectionController';
import type { SignalColor } from './types';

interface VehicleSignalBinding {
  intersectionId: string;
  axis: 'NS' | 'EW';
  redMeshes: THREE.Mesh[];
  yellowMeshes: THREE.Mesh[];
  greenMeshes: THREE.Mesh[];
  beaconMesh: THREE.Mesh;
  lastState: SignalColor | null;
}

interface PedSignalBinding {
  intersectionId: string;
  redMeshes: THREE.Mesh[];
  greenMeshes: THREE.Mesh[];
  lastWalk: boolean | null;
}

export class TrafficLightVisuals {
  readonly group = new THREE.Group();
  private vehicleBindings: VehicleSignalBinding[] = [];
  private pedBindings: PedSignalBinding[] = [];

  private redOnMat = new THREE.MeshStandardMaterial({
    color: 0xff3b3b,
    emissive: 0xff1a1a,
    emissiveIntensity: 2.6,
    roughness: 0.25,
    flatShading: true,
  });
  private redOffMat = new THREE.MeshStandardMaterial({
    color: 0x3b1212,
    roughness: 0.7,
    flatShading: true,
  });

  private yellowOnMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    emissive: 0xf59e0b,
    emissiveIntensity: 2.6,
    roughness: 0.25,
    flatShading: true,
  });
  private yellowOffMat = new THREE.MeshStandardMaterial({
    color: 0x3b2c0c,
    roughness: 0.7,
    flatShading: true,
  });

  private greenOnMat = new THREE.MeshStandardMaterial({
    color: 0x22c55e,
    emissive: 0x16a34a,
    emissiveIntensity: 2.6,
    roughness: 0.25,
    flatShading: true,
  });
  private greenOffMat = new THREE.MeshStandardMaterial({
    color: 0x0f2d1a,
    roughness: 0.7,
    flatShading: true,
  });

  constructor(assetCache: ModelAssetCache, placements: TrafficLightPlacement[]) {
    this.group.name = 'sim-traffic-lights';
    const orbGeo = new THREE.SphereGeometry(0.085, 8, 6);

    for (const tl of placements) {
      const modelKey =
        tl.kind === 'vehicle' ? 'mobiliario/semaforo' : 'mobiliario/semaforo_pedestre';
      const obj = assetCache.instantiate(modelKey, tl.x, tl.y, tl.z, tl.ry);

      const redMeshes: THREE.Mesh[] = [];
      const yellowMeshes: THREE.Mesh[] = [];
      const greenMeshes: THREE.Mesh[] = [];

      obj.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          const mat = child.material;
          if (mat instanceof THREE.MeshStandardMaterial) {
            const name = (mat.name || '').toLowerCase();
            if (name.includes('vermelho')) redMeshes.push(child);
            else if (name.includes('amarelo')) yellowMeshes.push(child);
            else if (name.includes('verde')) greenMeshes.push(child);
          }
        }
      });

      if (tl.kind === 'vehicle') {
        const suffix = tl.id.slice(-1); // 'N', 'S', 'E', 'W'
        const axis: 'NS' | 'EW' = suffix === 'N' || suffix === 'S' ? 'NS' : 'EW';

        // Subtle overhead status indicator above mast arm for aerial visibility
        const beaconMesh = new THREE.Mesh(orbGeo, this.redOnMat);
        beaconMesh.position.set(0.36, 1.38, -0.06);
        obj.add(beaconMesh);

        this.vehicleBindings.push({
          intersectionId: tl.intersectionId,
          axis,
          redMeshes,
          yellowMeshes,
          greenMeshes,
          beaconMesh,
          lastState: null,
        });
      } else {
        this.pedBindings.push({
          intersectionId: tl.intersectionId,
          redMeshes,
          greenMeshes,
          lastWalk: null,
        });
      }

      this.group.add(obj);
    }
  }

  update(intersectionController: IntersectionController): void {
    for (const b of this.vehicleBindings) {
      const dir = b.axis === 'NS' ? 'N' : 'E';
      const color = intersectionController.getSignalColor(b.intersectionId, dir);
      if (color === b.lastState) continue;
      b.lastState = color;

      const rMat = color === 'RED' ? this.redOnMat : this.redOffMat;
      const yMat = color === 'YELLOW' ? this.yellowOnMat : this.yellowOffMat;
      const gMat = color === 'GREEN' ? this.greenOnMat : this.greenOffMat;

      for (const m of b.redMeshes) m.material = rMat;
      for (const m of b.yellowMeshes) m.material = yMat;
      for (const m of b.greenMeshes) m.material = gMat;

      b.beaconMesh.material =
        color === 'GREEN' ? this.greenOnMat : color === 'YELLOW' ? this.yellowOnMat : this.redOnMat;
    }

    for (const p of this.pedBindings) {
      const walk = intersectionController.isPedestrianWalk(p.intersectionId);
      if (walk === p.lastWalk) continue;
      p.lastWalk = walk;

      const rMat = walk ? this.redOffMat : this.redOnMat;
      const gMat = walk ? this.greenOnMat : this.greenOffMat;
      for (const m of p.redMeshes) m.material = rMat;
      for (const m of p.greenMeshes) m.material = gMat;
    }
  }
}
