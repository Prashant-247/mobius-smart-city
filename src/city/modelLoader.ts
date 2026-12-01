import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export interface AnimatedPartHandle {
  object: THREE.Object3D;
  kind: 'pas' | 'gira';
}

export interface InstancedBatchItem {
  x: number;
  y: number;
  z: number;
  ry: number;
  scale?: number;
}

export class ModelAssetCache {
  private loader = new GLTFLoader();
  private cache = new Map<string, THREE.Group>();
  private loading = new Map<string, Promise<THREE.Group>>();

  async preload(models: string[], onProgress?: (loaded: number, total: number) => void): Promise<void> {
    const unique = Array.from(new Set(models));
    let done = 0;
    const total = unique.length;

    // Load in controlled batches so browser connections don't saturate
    const concurrency = 10;
    for (let i = 0; i < unique.length; i += concurrency) {
      const slice = unique.slice(i, i + concurrency);
      await Promise.all(
        slice.map(async (modelKey) => {
          await this.loadModel(modelKey);
          done++;
          onProgress?.(done, total);
        })
      );
    }
  }

  async loadModel(modelKey: string): Promise<THREE.Group> {
    const existing = this.cache.get(modelKey);
    if (existing) return existing;

    const inflight = this.loading.get(modelKey);
    if (inflight) return inflight;

    const promise = this.loader
      .loadAsync(`./models/${modelKey}.glb`)
      .then((gltf) => {
        const root = gltf.scene;
        root.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.castShadow = true;
            obj.receiveShadow = true;
            // Ensure crisp low-poly flat shading and clean material defaults
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            for (const m of mats) {
              if (m instanceof THREE.MeshStandardMaterial) {
                m.flatShading = true;
                m.needsUpdate = true;
              }
            }
          }
        });
        this.cache.set(modelKey, root);
        this.loading.delete(modelKey);
        return root;
      })
      .catch((err) => {
        this.loading.delete(modelKey);
        throw new Error(`Failed to load model "${modelKey}": ${String(err)}`);
      });

    this.loading.set(modelKey, promise);
    return promise;
  }

  getCached(modelKey: string): THREE.Group | undefined {
    return this.cache.get(modelKey);
  }

  /**
   * Instantiates a model group, registering any `pas_N` (Z-axis rotor) or `gira_N` (Y-axis spinner)
   * child nodes so they can rotate smoothly in place.
   */
  instantiate(
    modelKey: string,
    x: number,
    y: number,
    z: number,
    ry: number,
    scale = 1,
    animatedOut?: AnimatedPartHandle[]
  ): THREE.Group {
    const template = this.cache.get(modelKey);
    if (!template) {
      throw new Error(`Model "${modelKey}" not preloaded`);
    }
    const instance = template.clone(true);
    instance.position.set(x, y, z);
    instance.rotation.y = ry;
    if (scale !== 1) instance.scale.setScalar(scale);

    if (animatedOut) {
      instance.traverse((child) => {
        if (child.name.startsWith('pas_')) {
          animatedOut.push({ object: child, kind: 'pas' });
        } else if (child.name.startsWith('gira_')) {
          animatedOut.push({ object: child, kind: 'gira' });
        }
      });
    }
    return instance;
  }

  /**
   * Builds GPU-instanced meshes for static repeated models (e.g. grass, road tiles, trees, lamps).
   * Falls back cleanly if a model has multiple child meshes by creating one InstancedMesh per mesh part.
   */
  createInstancedGroup(modelKey: string, items: InstancedBatchItem[], castShadow = true): THREE.Group {
    const template = this.cache.get(modelKey);
    if (!template) {
      throw new Error(`Model "${modelKey}" not preloaded`);
    }

    const container = new THREE.Group();
    container.name = `instanced-${modelKey}`;
    if (items.length === 0) return container;

    template.updateMatrixWorld(true);
    const meshes: THREE.Mesh[] = [];
    template.traverse((obj) => {
      if (obj instanceof THREE.Mesh) meshes.push(obj);
    });

    const dummy = new THREE.Object3D();
    const localMat = new THREE.Matrix4();
    const worldMat = new THREE.Matrix4();

    for (const srcMesh of meshes) {
      const inst = new THREE.InstancedMesh(srcMesh.geometry, srcMesh.material, items.length);
      inst.castShadow = castShadow;
      inst.receiveShadow = true;

      localMat.copy(srcMesh.matrixWorld);
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        dummy.position.set(it.x, it.y, it.z);
        dummy.rotation.set(0, it.ry, 0);
        dummy.scale.setScalar(it.scale ?? 1);
        dummy.updateMatrix();
        worldMat.multiplyMatrices(dummy.matrix, localMat);
        inst.setMatrixAt(i, worldMat);
      }
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      container.add(inst);
    }

    return container;
  }
}
