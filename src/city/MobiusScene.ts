import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { generateCityBlueprint, type CityBlueprint } from './cityLayout';
import {
  createElevatedOverpass,
  createPoliceCarFromTemplate,
  createRailwayInfrastructure,
  createRoadEnhancements,
  getPedestrianTemplate,
  type RailwayHandles,
} from './customGeometry';
import { ModelAssetCache, type AnimatedPartHandle, type InstancedBatchItem } from './modelLoader';
import type { CameraPreset, DistrictId } from './types';
import { SimulationEngine } from '../simulation/simulationEngine';

export type LightingMode = 'day' | 'golden' | 'dusk';

interface SkyUniforms {
  uTopColor: { value: THREE.Color };
  uHorizonColor: { value: THREE.Color };
  uBottomColor: { value: THREE.Color };
}

interface CameraFlight {
  active: boolean;
  elapsed: number;
  duration: number;
  startPos: THREE.Vector3;
  endPos: THREE.Vector3;
  startTarget: THREE.Vector3;
  endTarget: THREE.Vector3;
}

interface FloatingProp {
  object: THREE.Object3D;
  baseY: number;
  phase: number;
}

const ANIMATED_BUILDING_MODELS = new Set([
  'energia/parque_eolico',
  'energia/usina_mare',
  'energia/biodigestor',
  'energia/usina_biomassa',
  'parques/ecoparque',
  'agua/ete',
  'agua/centro_controle_perdas',
  'residuos/cooperativa_reciclagem',
]);

const FLOATING_RIVER_MODELS = new Set([
  'beira_rio/canoa',
  'beira_rio/barco_pesca',
  'beira_rio/boia_rio',
]);

export class MobiusScene {
  readonly blueprint: CityBlueprint;
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private assetCache = new ModelAssetCache();
  private animatedParts: AnimatedPartHandle[] = [];
  private floatingProps: FloatingProp[] = [];
  private simulation: SimulationEngine | null = null;

  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private skyUniforms: SkyUniforms;
  private fog: THREE.Fog;

  private flight: CameraFlight = {
    active: false,
    elapsed: 0,
    duration: 1.05,
    startPos: new THREE.Vector3(),
    endPos: new THREE.Vector3(),
    startTarget: new THREE.Vector3(),
    endTarget: new THREE.Vector3(),
  };

  private keysPressed = new Set<string>();
  private clock = new THREE.Clock();
  private rafId = 0;
  private disposed = false;

  constructor(container: HTMLElement) {
    this.container = container;
    this.blueprint = generateCityBlueprint();

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.fog = new THREE.Fog(0xc8e6f8, 62, 150);
    this.scene.fog = this.fog;

    const aspect = Math.max(container.clientWidth, 1) / Math.max(container.clientHeight, 1);
    this.camera = new THREE.PerspectiveCamera(44, aspect, 0.3, 400);

    const overview = this.blueprint.cameraPresets[0];
    this.camera.position.set(...overview.position);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(...overview.target);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.065;
    this.controls.maxPolarAngle = Math.PI * 0.465;
    this.controls.minPolarAngle = 0.14;
    this.controls.minDistance = 5.5;
    this.controls.maxDistance = 108;
    this.controls.panSpeed = 0.9;
    this.controls.rotateSpeed = 0.78;
    this.controls.zoomSpeed = 0.95;
    this.controls.update();

    this.controls.addEventListener('start', () => {
      this.flight.active = false;
    });

    // Sky dome gradient
    this.skyUniforms = {
      uTopColor: { value: new THREE.Color(0x4b96db) },
      uHorizonColor: { value: new THREE.Color(0xc8e6f8) },
      uBottomColor: { value: new THREE.Color(0x6c8776) },
    };
    const skyGeo = new THREE.SphereGeometry(220, 32, 20);
    const skyMat = new THREE.ShaderMaterial({
      uniforms: this.skyUniforms as unknown as Record<string, THREE.IUniform>,
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 uTopColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uBottomColor;
        varying vec3 vWorldPos;
        void main() {
          float h = normalize(vWorldPos).y;
          vec3 col = h >= 0.0
            ? mix(uHorizonColor, uTopColor, pow(clamp(h, 0.0, 1.0), 0.55))
            : mix(uHorizonColor, uBottomColor, clamp(-h * 4.0, 0.0, 1.0));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.scene.add(new THREE.Mesh(skyGeo, skyMat));

    // Lighting
    this.hemiLight = new THREE.HemisphereLight(0xa3dcff, 0x57754f, 1.15);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff4de, 2.5);
    this.sunLight.position.set(36, 48, 28);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.left = -42;
    this.sunLight.shadow.camera.right = 42;
    this.sunLight.shadow.camera.top = 42;
    this.sunLight.shadow.camera.bottom = -42;
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 140;
    this.sunLight.shadow.bias = -0.00045;
    this.sunLight.shadow.normalBias = 0.025;
    this.scene.add(this.sunLight);

    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
  }

  async loadAndBuild(onProgress?: (loaded: number, total: number) => void): Promise<void> {
    const bp = this.blueprint;
    const modelKeys = new Set<string>();

    for (const t of bp.roadNetwork.tiles) modelKeys.add(t.model);
    for (const b of bp.buildings) modelKeys.add(b.model);
    for (const t of bp.terrainProps) modelKeys.add(t.model);
    for (const f of bp.furniture) modelKeys.add(f.model);
    for (const tl of bp.trafficLights) {
      modelKeys.add(tl.kind === 'vehicle' ? 'mobiliario/semaforo' : 'mobiliario/semaforo_pedestre');
    }
    for (const v of bp.vehicles) {
      modelKeys.add(v.kind === 'policia' ? 'veiculos/carro_eletrico' : `veiculos/${v.kind}`);
    }

    await this.assetCache.preload(Array.from(modelKeys), onProgress);
    if (this.disposed) return;

    const cityRoot = new THREE.Group();
    cityRoot.name = 'mobius-city';

    // 1. Batch Road & River Tiles
    this.addInstancedCollection(cityRoot, bp.roadNetwork.tiles, (t) => t.category === 'road');

    // 2. Batch Terrain Tiles & Props (no castShadow on flat base ground/water tiles to prevent acne)
    this.addInstancedCollection(cityRoot, bp.terrainProps, false);

    // 3. Buildings: separate animated buildings from static instanced buildings
    const staticBuildings: typeof bp.buildings = [];
    for (const b of bp.buildings) {
      if (ANIMATED_BUILDING_MODELS.has(b.model)) {
        const obj = this.assetCache.instantiate(b.model, b.x, b.y, b.z, b.ry, 1, this.animatedParts);
        cityRoot.add(obj);
      } else {
        staticBuildings.push(b);
      }
    }
    this.addInstancedCollection(cityRoot, staticBuildings, true);

    // 4. Furniture & Vegetation (keep floating river boats separate for gentle bobbing)
    const staticFurniture: typeof bp.furniture = [];
    for (const f of bp.furniture) {
      if (FLOATING_RIVER_MODELS.has(f.model)) {
        const obj = this.assetCache.instantiate(f.model, f.x, f.y, f.z, f.ry);
        cityRoot.add(obj);
        this.floatingProps.push({ object: obj, baseY: f.y, phase: f.x * 0.7 + f.z * 0.3 });
      } else {
        staticFurniture.push(f);
      }
    }
    this.addInstancedCollection(cityRoot, staticFurniture, true);

    // 5. Traffic Lights & Pedestrian Signals are instantiated and driven dynamically by SimulationEngine
    // 6. Static Parked Vehicles & Bike-Rack Bicycles (active road vehicles are driven by SimulationEngine)
    const standardVehicles: Array<{ model: string; x: number; y: number; z: number; ry: number }> = [];
    const policeBase = this.assetCache.getCached('veiculos/carro_eletrico');
    for (const v of bp.vehicles) {
      const isStaticParked =
        v.locationTag.includes('parking') || v.locationTag === 'bike-rack';
      if (!isStaticParked) continue;

      if (v.kind === 'policia' && policeBase) {
        const cruiser = createPoliceCarFromTemplate(policeBase);
        cruiser.position.set(v.x, v.y, v.z);
        cruiser.rotation.y = v.ry;
        cityRoot.add(cruiser);
      } else {
        standardVehicles.push({
          model: `veiculos/${v.kind}`,
          x: v.x,
          y: v.y,
          z: v.z,
          ry: v.ry,
        });
      }
    }
    this.addInstancedCollection(cityRoot, standardVehicles, true);

    // 7. Ambient Static Pedestrians on Plazas, Parks & Station Platforms
    // (Crosswalk & School-crossing pedestrians are dynamically controlled by PedestrianManager)
    const pedGroup = new THREE.Group();
    pedGroup.name = 'pedestrians';
    for (const p of bp.pedestrians) {
      if (p.zone.endsWith('crosswalk') || p.zone.startsWith('school-')) continue;
      const pedMesh = getPedestrianTemplate(p.variant).clone(true);
      pedMesh.position.set(p.x, p.y, p.z);
      pedMesh.rotation.y = p.ry;
      pedGroup.add(pedMesh);
    }
    cityRoot.add(pedGroup);

    // 8. Custom City Infrastructure: Elevated Viaduct, Railway Station/Tracks/Trains, Road Markings
    cityRoot.add(createElevatedOverpass());
    const railwayGroup = createRailwayInfrastructure(bp.roadNetwork);
    cityRoot.add(railwayGroup);
    cityRoot.add(createRoadEnhancements(bp.roadNetwork));

    // 9. Phase 2 Traffic Simulation Layer
    const railwayHandles = (railwayGroup.userData.railwayHandles as RailwayHandles) ?? null;
    this.simulation = new SimulationEngine(bp, this.assetCache, railwayHandles);
    cityRoot.add(this.simulation.root);

    this.scene.add(cityRoot);
    this.animate();
  }

  getSimulation(): SimulationEngine | null {
    return this.simulation;
  }

  flyToDistrict(id: DistrictId): void {
    const preset = this.blueprint.cameraPresets.find((p) => p.id === id);
    if (preset) this.flyToPreset(preset);
  }

  private addInstancedCollection<
    T extends { model: string; x: number; y: number; z: number; ry: number; scale?: number }
  >(parent: THREE.Group, items: T[], castShadow: boolean | ((item: T) => boolean)): void {
    const byModel = new Map<string, InstancedBatchItem[]>();
    const shadowFlag = new Map<string, boolean>();

    for (const item of items) {
      let arr = byModel.get(item.model);
      if (!arr) {
        arr = [];
        byModel.set(item.model, arr);
        shadowFlag.set(item.model, typeof castShadow === 'function' ? castShadow(item) : castShadow);
      }
      arr.push({
        x: item.x,
        y: item.y,
        z: item.z,
        ry: item.ry,
        scale: item.scale,
      });
    }

    for (const [modelKey, batch] of byModel.entries()) {
      const group = this.assetCache.createInstancedGroup(modelKey, batch, shadowFlag.get(modelKey) ?? true);
      parent.add(group);
    }
  }

  setLightingMode(mode: LightingMode): void {
    if (mode === 'day') {
      this.skyUniforms.uTopColor.value.set(0x4b96db);
      this.skyUniforms.uHorizonColor.value.set(0xc8e6f8);
      this.skyUniforms.uBottomColor.value.set(0x6c8776);
      this.fog.color.set(0xc8e6f8);
      this.sunLight.color.set(0xfff4de);
      this.sunLight.intensity = 2.5;
      this.sunLight.position.set(36, 48, 28);
      this.hemiLight.color.set(0xa3dcff);
      this.hemiLight.groundColor.set(0x57754f);
      this.hemiLight.intensity = 1.15;
      this.renderer.toneMappingExposure = 1.06;
    } else if (mode === 'golden') {
      this.skyUniforms.uTopColor.value.set(0x375f91);
      this.skyUniforms.uHorizonColor.value.set(0xf6b078);
      this.skyUniforms.uBottomColor.value.set(0x5d4c46);
      this.fog.color.set(0xe9aa7a);
      this.sunLight.color.set(0xffb86b);
      this.sunLight.intensity = 2.85;
      this.sunLight.position.set(-44, 24, 34);
      this.hemiLight.color.set(0xffcfa0);
      this.hemiLight.groundColor.set(0x4f463c);
      this.hemiLight.intensity = 1.05;
      this.renderer.toneMappingExposure = 1.1;
    } else {
      this.skyUniforms.uTopColor.value.set(0x0b1224);
      this.skyUniforms.uHorizonColor.value.set(0x2d325a);
      this.skyUniforms.uBottomColor.value.set(0x161b26);
      this.fog.color.set(0x252b48);
      this.sunLight.color.set(0x9ec5ff);
      this.sunLight.intensity = 1.15;
      this.sunLight.position.set(28, 38, -24);
      this.hemiLight.color.set(0x4f6ea8);
      this.hemiLight.groundColor.set(0x1e2433);
      this.hemiLight.intensity = 0.85;
      this.renderer.toneMappingExposure = 1.15;
    }
  }

  flyToPreset(preset: CameraPreset): void {
    this.flight.startPos.copy(this.camera.position);
    this.flight.endPos.set(...preset.position);
    this.flight.startTarget.copy(this.controls.target);
    this.flight.endTarget.set(...preset.target);
    this.flight.elapsed = 0;
    this.flight.duration = 1.0;
    this.flight.active = true;
  }

  private handleResize = (): void => {
    if (this.disposed) return;
    const w = Math.max(this.container.clientWidth, 1);
    const h = Math.max(this.container.clientHeight, 1);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    this.keysPressed.add(e.key.toLowerCase());
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keysPressed.delete(e.key.toLowerCase());
  };

  private applyKeyboardPan(dt: number): void {
    if (this.keysPressed.size === 0) return;

    const forward = new THREE.Vector3();
    this.camera.getWorldDirection(forward);
    forward.y = 0;
    if (forward.lengthSq() > 1e-5) forward.normalize();

    const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
    const move = new THREE.Vector3();

    if (this.keysPressed.has('w') || this.keysPressed.has('arrowup')) move.add(forward);
    if (this.keysPressed.has('s') || this.keysPressed.has('arrowdown')) move.sub(forward);
    if (this.keysPressed.has('d') || this.keysPressed.has('arrowright')) move.add(right);
    if (this.keysPressed.has('a') || this.keysPressed.has('arrowleft')) move.sub(right);

    if (move.lengthSq() > 0) {
      this.flight.active = false;
      const dist = this.camera.position.distanceTo(this.controls.target);
      const speed = Math.max(10, dist * 0.55) * dt;
      move.normalize().multiplyScalar(speed);
      this.camera.position.add(move);
      this.controls.target.add(move);
    }
  }

  private animate = (): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.animate);

    const dt = Math.min(this.clock.getDelta(), 0.05);
    const elapsed = this.clock.elapsedTime;

    // Smooth camera preset transition
    if (this.flight.active) {
      this.flight.elapsed += dt;
      const t = Math.min(this.flight.elapsed / this.flight.duration, 1);
      const eased = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      this.camera.position.lerpVectors(this.flight.startPos, this.flight.endPos, eased);
      this.controls.target.lerpVectors(this.flight.startTarget, this.flight.endTarget, eased);
      if (t >= 1) this.flight.active = false;
    }

    this.applyKeyboardPan(dt);

    // Subtle ambient mechanical animations on wind turbines & treatment clarifiers
    for (const part of this.animatedParts) {
      if (part.kind === 'pas') {
        part.object.rotation.z += dt * 1.45;
      } else {
        part.object.rotation.y += dt * 0.65;
      }
    }

    // Gentle water bobbing on river boats & buoys
    for (const fp of this.floatingProps) {
      fp.object.position.y = fp.baseY + Math.sin(elapsed * 1.6 + fp.phase) * 0.012;
    }

    // Update live traffic simulation
    this.simulation?.update(dt);

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  };

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    this.controls.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
