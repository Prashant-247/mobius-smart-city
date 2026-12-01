import { gridToWorldX } from '../city/roadNetwork';
import type { RailwayHandles } from '../city/customGeometry';
import type { RailwayStage } from './types';

const CROSSING_COLS = [1, 6, 11, 16, 21, 26, 30] as const;
const TRAIN_HALF_LEN = 3.65;

export class RailwayController {
  private handles: RailwayHandles | null = null;
  private activeScenarioMode = false;
  private trainX = 0;
  private trainDir: 1 | -1 = 1; // +1 Eastbound, -1 Westbound
  private trainSpeed = 0;
  private dwellTimer = 0;
  private phaseState: 'parked' | 'approaching_station' | 'station_dwell' | 'departing' | 'offscreen_wait' =
    'parked';
  private gateBlocked = new Map<number, boolean>();
  private gateBlockedTime = new Map<number, number>();
  private gateOpenFrac = new Map<number, number>(); // 1 = raised/open, 0 = lowered/closed
  private flashTimer = 0;

  stage: RailwayStage = 'open';
  detail = 'All level crossings open';
  completedPasses = 0;
  crossingsSecured = new Set<number>();

  constructor() {
    for (const gx of CROSSING_COLS) {
      this.gateBlocked.set(gx, false);
      this.gateBlockedTime.set(gx, 0);
      this.gateOpenFrac.set(gx, 1);
    }
  }

  attachHandles(handles: RailwayHandles | null): void {
    this.handles = handles;
    if (handles) {
      this.trainX = handles.passengerTrainHomeX;
      handles.passengerTrain.position.x = this.trainX;
      this.applyGateVisuals(0);
    }
  }

  setScenarioActive(active: boolean): void {
    this.activeScenarioMode = active;
    this.flashTimer = 0;
    this.completedPasses = 0;
    this.crossingsSecured.clear();
    for (const gx of CROSSING_COLS) {
      this.gateBlocked.set(gx, false);
      this.gateBlockedTime.set(gx, 0);
      this.gateOpenFrac.set(gx, 1);
    }

    if (active && this.handles) {
      // Start just outside West boundary (-39) so all crossings receive full advance warning
      this.trainDir = 1;
      this.trainX = -39;
      this.trainSpeed = 6.2;
      this.dwellTimer = 0;
      this.phaseState = 'approaching_station';
      this.handles.passengerTrain.position.x = this.trainX;
      this.handles.passengerTrain.visible = true;
      this.stage = 'approaching';
      this.detail = 'Commuter train approaching West crossings';
    } else if (this.handles) {
      this.phaseState = 'parked';
      this.trainX = this.handles.passengerTrainHomeX;
      this.trainSpeed = 0;
      this.handles.passengerTrain.position.x = this.trainX;
      this.handles.passengerTrain.visible = true;
      this.stage = 'open';
      this.detail = 'Commuter train at Grand Central Station · Crossings open';
    }
    this.applyGateVisuals(0);
  }

  reset(): void {
    this.setScenarioActive(this.activeScenarioMode);
  }

  isCrossingBlocked(gx: number): boolean {
    return this.gateBlocked.get(gx) ?? false;
  }

  isAnyCrossingClosed(): boolean {
    for (const blocked of this.gateBlocked.values()) {
      if (blocked) return true;
    }
    return false;
  }

  update(dt: number): void {
    if (!this.handles) return;

    this.flashTimer += dt;
    const homeX = this.handles.passengerTrainHomeX;

    if (!this.activeScenarioMode) {
      // Keep gates raised & train parked at Grand Central Station
      for (const gx of CROSSING_COLS) {
        this.gateBlocked.set(gx, false);
        const cur = this.gateOpenFrac.get(gx) ?? 1;
        this.gateOpenFrac.set(gx, Math.min(1, cur + dt * 1.8));
      }
      this.applyGateVisuals(dt);
      this.stage = 'open';
      this.detail = 'All level crossings open';
      return;
    }

    const cruiseSpeed = 6.2;

    if (this.phaseState === 'approaching_station') {
      const distToHome = (homeX - this.trainX) * this.trainDir;
      if (distToHome <= 0.15) {
        this.trainX = homeX;
        this.trainSpeed = 0;
        this.dwellTimer = 2.6;
        this.phaseState = 'station_dwell';
      } else {
        const targetSpeed = distToHome < 6.0 ? Math.max(1.6, distToHome * 0.9) : cruiseSpeed;
        this.trainSpeed += (targetSpeed - this.trainSpeed) * Math.min(1, dt * 3.5);
        this.trainX += this.trainDir * this.trainSpeed * dt;
      }
    } else if (this.phaseState === 'station_dwell') {
      this.dwellTimer -= dt;
      if (this.dwellTimer <= 0) {
        this.phaseState = 'departing';
      }
    } else if (this.phaseState === 'departing') {
      this.trainSpeed = Math.min(cruiseSpeed, this.trainSpeed + dt * 2.8);
      this.trainX += this.trainDir * this.trainSpeed * dt;
      if ((this.trainDir === 1 && this.trainX > 39) || (this.trainDir === -1 && this.trainX < -39)) {
        this.completedPasses++;
        this.phaseState = 'offscreen_wait';
        this.dwellTimer = 2.2;
        this.handles.passengerTrain.visible = false;
      }
    } else if (this.phaseState === 'offscreen_wait') {
      this.dwellTimer -= dt;
      if (this.dwellTimer <= 0) {
        this.trainDir = this.trainDir === 1 ? -1 : 1;
        this.trainX = this.trainDir === 1 ? -37 : 37;
        this.trainSpeed = cruiseSpeed;
        this.phaseState = 'approaching_station';
        this.handles.passengerTrain.visible = true;
      }
    }

    this.handles.passengerTrain.position.x = this.trainX;

    // Determine which crossings must close based on train position + lookahead buffer
    const trainMinX = this.trainX - TRAIN_HALF_LEN;
    const trainMaxX = this.trainX + TRAIN_HALF_LEN;
    const lookahead = this.phaseState === 'station_dwell' ? 1.0 : 21.0;
    const trailingClear = 2.4;

    const closedCols: number[] = [];
    let trainInAnyCrossing = false;

    for (const gx of CROSSING_COLS) {
      const cx = gridToWorldX(gx);
      const isOverlapping = cx >= trainMinX - 1.2 && cx <= trainMaxX + 1.2;
      if (isOverlapping) trainInAnyCrossing = true;

      let shouldBlock = isOverlapping;
      if (!shouldBlock && this.handles.passengerTrain.visible && this.phaseState !== 'station_dwell') {
        if (this.trainDir === 1) {
          // Train moving +X: block crossings up to `lookahead` ahead of train nose, or within `trailingClear` behind tail
          const aheadDist = cx - trainMaxX;
          const behindDist = trainMinX - cx;
          if ((aheadDist >= 0 && aheadDist <= lookahead) || (behindDist >= 0 && behindDist <= trailingClear)) {
            shouldBlock = true;
          }
        } else {
          // Train moving -X
          const aheadDist = trainMinX - cx;
          const behindDist = cx - trainMaxX;
          if ((aheadDist >= 0 && aheadDist <= lookahead) || (behindDist >= 0 && behindDist <= trailingClear)) {
            shouldBlock = true;
          }
        }
      }

      this.gateBlocked.set(gx, shouldBlock);
      if (shouldBlock) {
        closedCols.push(gx);
        this.crossingsSecured.add(gx);
        this.gateBlockedTime.set(gx, (this.gateBlockedTime.get(gx) ?? 0) + dt);
      } else {
        this.gateBlockedTime.set(gx, 0);
      }

      const cur = this.gateOpenFrac.get(gx) ?? 1;
      const blockedFor = this.gateBlockedTime.get(gx) ?? 0;
      // Flash warning lights for 0.8s before lowering gate arm so approaching cars brake cleanly
      const shouldLowerArm = shouldBlock && blockedFor >= 0.8;
      const target = shouldLowerArm ? 0 : 1;
      const rate = shouldLowerArm ? 2.2 : 1.7;
      const next = cur + Math.sign(target - cur) * Math.min(Math.abs(target - cur), dt * rate);
      this.gateOpenFrac.set(gx, next);
    }

    if (trainInAnyCrossing) {
      this.stage = 'crossing';
      this.detail = `Train crossing active · Gates closed at cols ${closedCols.join(', ')}`;
    } else if (closedCols.length > 0) {
      this.stage = 'approaching';
      this.detail = `Train approaching · Securing crossings ${closedCols.join(', ')}`;
    } else if (this.phaseState === 'station_dwell') {
      this.stage = 'open';
      this.detail = 'Train boarding at Grand Central · Crossings open';
    } else {
      this.stage = 'open';
      this.detail = 'Track clear · Road traffic flowing across crossings';
    }

    this.applyGateVisuals(dt);
  }

  private applyGateVisuals(_dt: number): void {
    if (!this.handles) return;
    const blinkA = Math.floor(this.flashTimer * 4.5) % 2 === 0;

    for (const gate of this.handles.gates) {
      const openFrac = this.gateOpenFrac.get(gate.gx) ?? 1;
      const blocked = this.gateBlocked.get(gate.gx) ?? false;
      gate.arm.rotation.z = -gate.side * 1.05 * openFrac;

      if (blocked || openFrac < 0.92) {
        gate.lampA.material = blinkA ? this.handles.lampOnMat : this.handles.lampOffMat;
        gate.lampB.material = !blinkA ? this.handles.lampOnMat : this.handles.lampOffMat;
      } else {
        gate.lampA.material = this.handles.lampOffMat;
        gate.lampB.material = this.handles.lampOffMat;
      }
    }
  }
}
