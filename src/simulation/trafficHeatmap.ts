import * as THREE from 'three';
import { Y_ASPHALT, gridToWorldX, gridToWorldZ } from '../city/roadNetwork';
import { sampleEdgeAt, type CompiledLaneEdge, type RoadGraph } from './roadGraph';
import type { SimulatedVehicle } from './vehicleController';

interface LaneOverlaySlot {
  edge: CompiledLaneEdge;
  smoothedScore: number;
}

interface IntersectionOverlaySlot {
  intersectionId: string;
  gx: number;
  gz: number;
  internalEdges: CompiledLaneEdge[];
  approachEdges: CompiledLaneEdge[];
  smoothedScore: number;
}

const COLOR_FREE = new THREE.Color(0x22c55e); // Green
const COLOR_MODERATE = new THREE.Color(0xeab308); // Yellow
const COLOR_HEAVY = new THREE.Color(0xf97316); // Orange
const COLOR_SEVERE = new THREE.Color(0xef4444); // Red
const COLOR_CLOSED = new THREE.Color(0xd946ef); // Magenta-Purple (Closed road)
const TMP_COLOR = new THREE.Color();

export class TrafficHeatmap {
  readonly group = new THREE.Group();
  private enabled = false;
  private updateTimer = 0;

  private laneSlots: LaneOverlaySlot[] = [];
  private laneMesh: THREE.InstancedMesh;

  private intSlots: IntersectionOverlaySlot[] = [];
  private intMesh: THREE.InstancedMesh;

  constructor(roadGraph: RoadGraph) {
    this.group.name = 'sim-traffic-heatmap';
    this.group.visible = false;

    // 1. Collect all non-intersection directional lane segments (including bridges & viaduct)
    for (const edge of roadGraph.edgeList) {
      if (edge.isIntersection || edge.maneuver === 'uturn') continue;
      this.laneSlots.push({ edge, smoothedScore: 0 });
    }

    const laneGeo = new THREE.BoxGeometry(0.42, 0.008, 1.0);
    const overlayMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
    });

    this.laneMesh = new THREE.InstancedMesh(
      laneGeo,
      overlayMat,
      Math.max(1, this.laneSlots.length)
    );
    this.laneMesh.name = 'heatmap-lanes';
    this.laneMesh.frustumCulled = false;

    const dummy = new THREE.Object3D();
    for (let i = 0; i < this.laneSlots.length; i++) {
      const { edge } = this.laneSlots[i];
      const mid = sampleEdgeAt(edge, edge.length * 0.5);
      dummy.position.set(mid.x, mid.y + 0.011, mid.z);
      dummy.rotation.set(mid.pitch, mid.ry, 0);
      dummy.scale.set(1, 1, edge.length * 0.94);
      dummy.updateMatrix();
      this.laneMesh.setMatrixAt(i, dummy.matrix);
      this.laneMesh.setColorAt(i, COLOR_FREE);
    }
    this.laneMesh.instanceMatrix.needsUpdate = true;
    if (this.laneMesh.instanceColor) this.laneMesh.instanceColor.needsUpdate = true;
    this.group.add(this.laneMesh);

    // 2. Collect intersection cell overlays
    for (const [intId, internalEdges] of roadGraph.intersectionInternalEdges.entries()) {
      if (internalEdges.length === 0) continue;
      const gx = internalEdges[0].gx;
      const gz = internalEdges[0].gz;

      const approachSet = new Set<CompiledLaneEdge>();
      for (const e of internalEdges) {
        for (const prevId of e.prevEdgeIds) {
          const prev = roadGraph.edges.get(prevId);
          if (prev && !prev.isIntersection) approachSet.add(prev);
        }
      }

      this.intSlots.push({
        intersectionId: intId,
        gx,
        gz,
        internalEdges,
        approachEdges: Array.from(approachSet),
        smoothedScore: 0,
      });
    }

    const intGeo = new THREE.BoxGeometry(1.16, 0.007, 1.16);
    const intMat = overlayMat.clone();
    intMat.opacity = 0.45;
    this.intMesh = new THREE.InstancedMesh(
      intGeo,
      intMat,
      Math.max(1, this.intSlots.length)
    );
    this.intMesh.name = 'heatmap-intersections';
    this.intMesh.frustumCulled = false;

    for (let i = 0; i < this.intSlots.length; i++) {
      const slot = this.intSlots[i];
      dummy.position.set(gridToWorldX(slot.gx), Y_ASPHALT + 0.01, gridToWorldZ(slot.gz));
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      this.intMesh.setMatrixAt(i, dummy.matrix);
      this.intMesh.setColorAt(i, COLOR_FREE);
    }
    this.intMesh.instanceMatrix.needsUpdate = true;
    if (this.intMesh.instanceColor) this.intMesh.instanceColor.needsUpdate = true;
    this.group.add(this.intMesh);
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.group.visible = enabled;
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  reset(): void {
    this.updateTimer = 0;
    for (let i = 0; i < this.laneSlots.length; i++) {
      this.laneSlots[i].smoothedScore = 0;
      this.laneMesh.setColorAt(i, this.laneSlots[i].edge.closed ? COLOR_CLOSED : COLOR_FREE);
    }
    for (let i = 0; i < this.intSlots.length; i++) {
      this.intSlots[i].smoothedScore = 0;
      this.intMesh.setColorAt(i, COLOR_FREE);
    }
    if (this.laneMesh.instanceColor) this.laneMesh.instanceColor.needsUpdate = true;
    if (this.intMesh.instanceColor) this.intMesh.instanceColor.needsUpdate = true;
  }

  private scoreToColor(score: number, closed: boolean, out: THREE.Color): THREE.Color {
    if (closed) return out.copy(COLOR_CLOSED);
    const s = Math.max(0, Math.min(1, score));
    if (s < 0.25) {
      return out.copy(COLOR_FREE).lerp(COLOR_MODERATE, s / 0.25 * 0.35);
    }
    if (s < 0.5) {
      return out.copy(COLOR_MODERATE).lerp(COLOR_HEAVY, ((s - 0.25) / 0.25) * 0.45);
    }
    if (s < 0.75) {
      return out.copy(COLOR_HEAVY).lerp(COLOR_SEVERE, ((s - 0.5) / 0.25) * 0.55);
    }
    return out.copy(COLOR_SEVERE);
  }

  private computeEdgeRawScore(
    edge: CompiledLaneEdge,
    edgeVehs: SimulatedVehicle[] | undefined
  ): number {
    if (!edgeVehs || edgeVehs.length === 0) return 0;

    const vehCount = edgeVehs.length;
    const capacity = Math.max(1, edge.capacity);
    const densityRatio = Math.min(1, vehCount / capacity);

    let sumSpeed = 0;
    let queueCount = 0;
    let sumWait = 0;
    for (const v of edgeVehs) {
      sumSpeed += v.speed;
      sumWait += v.waitTime;
      if (v.speed < 0.48) queueCount++;
    }

    const avgSpeed = sumSpeed / vehCount;
    const avgWait = sumWait / vehCount;
    const speedDeficit = Math.max(0, 1 - avgSpeed / Math.max(edge.speedLimit, 1));

    // Free-flowing vehicles stay green/low-moderate rather than falsely red
    if (queueCount === 0 && speedDeficit < 0.25 && avgWait < 1.5) {
      return Math.min(0.28, 0.1 + 0.15 * densityRatio);
    }

    const queueRatio = Math.min(1, queueCount / capacity);
    const waitFactor = Math.min(1, avgWait / 9.0);
    return Math.min(
      1,
      0.22 * densityRatio + 0.42 * speedDeficit + 0.22 * queueRatio + 0.14 * waitFactor
    );
  }

  update(dt: number, vehicles: SimulatedVehicle[], force = false): void {
    this.updateTimer += dt;
    if (!force && this.updateTimer < 0.25) return;
    this.updateTimer = 0;

    // Group vehicles by edge ID once per 0.25s tick
    const byEdge = new Map<string, SimulatedVehicle[]>();
    for (const v of vehicles) {
      let arr = byEdge.get(v.edge.id);
      if (!arr) {
        arr = [];
        byEdge.set(v.edge.id, arr);
      }
      arr.push(v);
    }

    const alpha = force ? 1.0 : 0.38;

    // Update directional lane overlays
    for (let i = 0; i < this.laneSlots.length; i++) {
      const slot = this.laneSlots[i];
      if (slot.edge.closed) {
        slot.smoothedScore = 1;
        this.laneMesh.setColorAt(i, COLOR_CLOSED);
        continue;
      }

      const raw = this.computeEdgeRawScore(slot.edge, byEdge.get(slot.edge.id));
      slot.smoothedScore += (raw - slot.smoothedScore) * alpha;
      this.laneMesh.setColorAt(i, this.scoreToColor(slot.smoothedScore, false, TMP_COLOR));
    }

    // Update intersection overlays from internal + immediate approach edges
    for (let i = 0; i < this.intSlots.length; i++) {
      const slot = this.intSlots[i];
      const allClosed = slot.internalEdges.every((e) => e.closed);
      if (allClosed) {
        slot.smoothedScore = 1;
        this.intMesh.setColorAt(i, COLOR_CLOSED);
        continue;
      }

      let maxApproachRaw = 0;
      let sumRaw = 0;
      let activeCount = 0;
      for (const e of [...slot.internalEdges, ...slot.approachEdges]) {
        const vehs = byEdge.get(e.id);
        if (!vehs || vehs.length === 0) continue;
        const r = this.computeEdgeRawScore(e, vehs);
        if (r > maxApproachRaw) maxApproachRaw = r;
        sumRaw += r;
        activeCount++;
      }

      const raw = activeCount > 0 ? Math.max(maxApproachRaw * 0.7, sumRaw / activeCount) : 0;
      slot.smoothedScore += (raw - slot.smoothedScore) * alpha;
      this.intMesh.setColorAt(i, this.scoreToColor(slot.smoothedScore, false, TMP_COLOR));
    }

    if (this.laneMesh.instanceColor) this.laneMesh.instanceColor.needsUpdate = true;
    if (this.intMesh.instanceColor) this.intMesh.instanceColor.needsUpdate = true;
  }

  dispose(): void {
    this.laneMesh.geometry.dispose();
    (this.laneMesh.material as THREE.Material).dispose();
    this.intMesh.geometry.dispose();
    (this.intMesh.material as THREE.Material).dispose();
  }
}
