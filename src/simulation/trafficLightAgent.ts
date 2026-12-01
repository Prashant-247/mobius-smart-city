import type { Direction } from '../city/types';
import type { IntersectionAgentSnapshot, IntersectionPhase, SignalColor } from './types';

export interface IntersectionObservation {
  nsQueue: number;
  ewQueue: number;
  nsApproaching: number;
  ewApproaching: number;
  nsTotalWait: number;
  ewTotalWait: number;
  nsMaxWait: number;
  ewMaxWait: number;
  nsDensity: number; // 0..1
  ewDensity: number; // 0..1
  pedWaiting: number;
  pedMaxWait: number;
  emergencyAxis: 'NS' | 'EW' | null;
  emergencyDistance: number;
  nsHasClosedApproach: boolean;
  ewHasClosedApproach: boolean;
}

export interface AgentTimingConfig {
  minGreen: number;
  baseMaxGreen: number;
  extendedMaxGreen: number;
  yellowTime: number;
  allRedTime: number;
  pedWalkTime: number;
  pedClearanceTime: number;
}

const DEFAULT_TIMING: AgentTimingConfig = {
  minGreen: 4.5,
  baseMaxGreen: 11.0,
  extendedMaxGreen: 17.5,
  yellowTime: 2.2,
  allRedTime: 0.85,
  pedWalkTime: 4.8,
  pedClearanceTime: 2.4,
};

export class TrafficLightAgent {
  readonly id: string;
  readonly gx: number;
  readonly gz: number;
  readonly hasPedestrianSignals: boolean;

  phase: IntersectionPhase;
  phaseElapsed = 0;
  private nextVehicleAxis: 'NS' | 'EW' = 'EW';
  private timing: AgentTimingConfig;
  private lastReason = 'Adaptive normal cycle';
  private lastObs: IntersectionObservation = {
    nsQueue: 0,
    ewQueue: 0,
    nsApproaching: 0,
    ewApproaching: 0,
    nsTotalWait: 0,
    ewTotalWait: 0,
    nsMaxWait: 0,
    ewMaxWait: 0,
    nsDensity: 0,
    ewDensity: 0,
    pedWaiting: 0,
    pedMaxWait: 0,
    emergencyAxis: null,
    emergencyDistance: Infinity,
    nsHasClosedApproach: false,
    ewHasClosedApproach: false,
  };

  constructor(
    id: string,
    gx: number,
    gz: number,
    hasPedestrianSignals: boolean,
    initialOffsetPhase: 'NS_GREEN' | 'EW_GREEN' = 'NS_GREEN',
    initialElapsed = 0,
    timing: Partial<AgentTimingConfig> = {}
  ) {
    this.id = id;
    this.gx = gx;
    this.gz = gz;
    this.hasPedestrianSignals = hasPedestrianSignals;
    this.phase = initialOffsetPhase;
    this.nextVehicleAxis = initialOffsetPhase === 'NS_GREEN' ? 'EW' : 'NS';
    this.phaseElapsed = initialElapsed;
    this.timing = { ...DEFAULT_TIMING, ...timing };
  }

  reset(initialPhase: 'NS_GREEN' | 'EW_GREEN' = 'NS_GREEN', initialElapsed = 0): void {
    this.phase = initialPhase;
    this.nextVehicleAxis = initialPhase === 'NS_GREEN' ? 'EW' : 'NS';
    this.phaseElapsed = initialElapsed;
    this.lastReason = 'Reset to adaptive cycle';
  }

  getSignalForDirection(dir: Direction): SignalColor {
    const isNS = dir === 'N' || dir === 'S';
    switch (this.phase) {
      case 'NS_GREEN':
        return isNS ? 'GREEN' : 'RED';
      case 'NS_YELLOW':
        return isNS ? 'YELLOW' : 'RED';
      case 'EW_GREEN':
        return isNS ? 'RED' : 'GREEN';
      case 'EW_YELLOW':
        return isNS ? 'RED' : 'YELLOW';
      case 'ALL_RED_TO_EW':
      case 'ALL_RED_TO_NS':
      case 'PED_CROSSING':
      case 'PED_CLEARANCE':
        return 'RED';
    }
  }

  isPedestrianWalk(): boolean {
    return this.phase === 'PED_CROSSING';
  }

  private computeAxisPriority(
    queue: number,
    approaching: number,
    totalWait: number,
    maxWait: number,
    density: number,
    hasClosedApproach: boolean
  ): number {
    const closureFactor = hasClosedApproach ? 0.65 : 1.0;
    const antiStarvation = maxWait > 10 ? (maxWait - 10) * 1.4 : 0;
    return (
      (queue * 2.8 + approaching * 0.85 + totalWait * 0.55 + density * 4.5 + antiStarvation) *
      closureFactor
    );
  }

  update(dt: number, obs: IntersectionObservation): void {
    this.lastObs = obs;
    this.phaseElapsed += dt;

    const {
      minGreen,
      baseMaxGreen,
      extendedMaxGreen,
      yellowTime,
      allRedTime,
      pedWalkTime,
      pedClearanceTime,
    } = this.timing;

    const nsScore = this.computeAxisPriority(
      obs.nsQueue,
      obs.nsApproaching,
      obs.nsTotalWait,
      obs.nsMaxWait,
      obs.nsDensity,
      obs.nsHasClosedApproach
    );
    const ewScore = this.computeAxisPriority(
      obs.ewQueue,
      obs.ewApproaching,
      obs.ewTotalWait,
      obs.ewMaxWait,
      obs.ewDensity,
      obs.ewHasClosedApproach
    );

    const pedNeed =
      this.hasPedestrianSignals &&
      obs.pedWaiting > 0 &&
      (obs.pedMaxWait >= 4.0 || obs.pedWaiting >= 2);

    // 1. Yellow transitions (fixed safe clearance)
    if (this.phase === 'NS_YELLOW') {
      if (this.phaseElapsed >= yellowTime) {
        this.transition('ALL_RED_TO_EW', 'All-red clearance');
      }
      return;
    }
    if (this.phase === 'EW_YELLOW') {
      if (this.phaseElapsed >= yellowTime) {
        this.transition('ALL_RED_TO_NS', 'All-red clearance');
      }
      return;
    }

    // 2. All-Red clearance transitions -> either PED_CROSSING or opposing green
    if (this.phase === 'ALL_RED_TO_EW' || this.phase === 'ALL_RED_TO_NS') {
      if (this.phaseElapsed >= allRedTime) {
        const targetAxis = this.phase === 'ALL_RED_TO_EW' ? 'EW' : 'NS';
        this.nextVehicleAxis = targetAxis;

        // If emergency is waiting on targetAxis, skip ped crossing and grant emergency immediately
        if (obs.emergencyAxis === targetAxis) {
          this.transition(
            targetAxis === 'NS' ? 'NS_GREEN' : 'EW_GREEN',
            `Emergency priority granted (${targetAxis})`
          );
          return;
        }

        if (pedNeed && obs.emergencyAxis === null) {
          this.transition(
            'PED_CROSSING',
            `Safe pedestrian crossing (${obs.pedWaiting} waiting)`
          );
          return;
        }

        this.transition(
          targetAxis === 'NS' ? 'NS_GREEN' : 'EW_GREEN',
          targetAxis === 'NS'
            ? `N-S green (score ${nsScore.toFixed(1)} vs ${ewScore.toFixed(1)})`
            : `E-W green (score ${ewScore.toFixed(1)} vs ${nsScore.toFixed(1)})`
        );
      }
      return;
    }

    // 3. Pedestrian crossing & clearance
    if (this.phase === 'PED_CROSSING') {
      if (this.phaseElapsed >= pedWalkTime) {
        this.transition('PED_CLEARANCE', 'Pedestrian clearance');
      }
      return;
    }
    if (this.phase === 'PED_CLEARANCE') {
      if (this.phaseElapsed >= pedClearanceTime) {
        const axis = obs.emergencyAxis ?? this.nextVehicleAxis;
        this.transition(
          axis === 'NS' ? 'NS_GREEN' : 'EW_GREEN',
          obs.emergencyAxis
            ? `Emergency priority granted (${axis})`
            : `Resuming ${axis} traffic after crossing`
        );
      }
      return;
    }

    // 4. Active Green Phases: NS_GREEN or EW_GREEN
    const isNS = this.phase === 'NS_GREEN';
    const currentQueue = isNS ? obs.nsQueue : obs.ewQueue;
    const otherQueue = isNS ? obs.ewQueue : obs.nsQueue;
    const currentApproaching = isNS ? obs.nsApproaching : obs.ewApproaching;
    const otherApproaching = isNS ? obs.ewApproaching : obs.nsApproaching;
    const currentScore = isNS ? nsScore : ewScore;
    const otherScore = isNS ? ewScore : nsScore;
    const otherMaxWait = isNS ? obs.ewMaxWait : obs.nsMaxWait;
    const currentAxis: 'NS' | 'EW' = isNS ? 'NS' : 'EW';
    const yellowPhase: IntersectionPhase = isNS ? 'NS_YELLOW' : 'EW_YELLOW';

    // 4a. Emergency Preemption
    if (obs.emergencyAxis !== null) {
      if (obs.emergencyAxis === currentAxis) {
        this.lastReason = `Holding ${currentAxis} green for Ambulance`;
        return; // Hold green safely until ambulance clears!
      }
      // Emergency is on the conflicting axis! Transition safely after brief minimum (1.6s)
      if (this.phaseElapsed >= Math.min(minGreen, 1.6)) {
        this.transition(
          yellowPhase,
          `Preempting ${currentAxis} for approaching Ambulance`
        );
      } else {
        this.lastReason = `Preparing safe preemption for Ambulance`;
      }
      return;
    }

    // 4b. Minimum green protection (prevents flickering)
    if (this.phaseElapsed < minGreen) {
      return;
    }

    // 4c. Dynamic max green extension under heavy demand on current axis
    const heavyQueue = currentQueue >= 3 || (isNS ? obs.nsDensity : obs.ewDensity) > 0.45;
    const dynamicMaxGreen =
      heavyQueue && otherMaxWait < 18
        ? Math.min(extendedMaxGreen, baseMaxGreen + currentQueue * 1.1)
        : baseMaxGreen;

    // 4d. Hard max green reached when anything else needs service
    if (this.phaseElapsed >= dynamicMaxGreen) {
      if (otherScore > 0.2 || pedNeed) {
        this.transition(
          yellowPhase,
          pedNeed
            ? `Max green reached · serving ${obs.pedWaiting} ped(s)`
            : `Max green (${dynamicMaxGreen.toFixed(1)}s) · switching to ${isNS ? 'EW' : 'NS'}`
        );
        return;
      }
    }

    // 4e. Gap-out: current lane is empty while opposing lane or pedestrians are waiting
    if (currentQueue === 0 && currentApproaching === 0 && (otherQueue > 0 || otherApproaching > 0 || pedNeed)) {
      this.transition(
        yellowPhase,
        pedNeed
          ? `Gap-out · safe pedestrian crossing`
          : `Gap-out · switching to waiting ${isNS ? 'EW' : 'NS'} queue (${otherQueue})`
      );
      return;
    }

    // 4f. Adaptive priority switch: opposing queue & wait significantly outweigh current
    if (otherScore > currentScore * 1.45 + 3.5 && (otherMaxWait >= 6.5 || otherQueue >= 3)) {
      this.transition(
        yellowPhase,
        `Adaptive switch (${isNS ? 'EW' : 'NS'} priority ${otherScore.toFixed(1)} > ${currentScore.toFixed(1)})`
      );
      return;
    }

    // 4g. Pedestrian request during light current traffic
    if (pedNeed && currentQueue <= 1 && this.phaseElapsed >= minGreen + 2.0) {
      this.transition(
        yellowPhase,
        `Serving pedestrian crossing request (${obs.pedWaiting} waiting)`
      );
      return;
    }

    // Otherwise extend current green
    if (currentQueue >= 2 && this.phaseElapsed > baseMaxGreen * 0.75) {
      this.lastReason = `Extending ${currentAxis} green for queue (${currentQueue} queued)`;
    } else {
      this.lastReason = `Serving ${currentAxis} flow (Q:${currentQueue}, W:${(isNS ? obs.nsMaxWait : obs.ewMaxWait).toFixed(1)}s)`;
    }
  }

  private transition(next: IntersectionPhase, reason: string): void {
    this.phase = next;
    this.phaseElapsed = 0;
    this.lastReason = reason;
  }

  getSnapshot(): IntersectionAgentSnapshot {
    return {
      id: this.id,
      gx: this.gx,
      gz: this.gz,
      phase: this.phase,
      nsColor: this.getSignalForDirection('N'),
      ewColor: this.getSignalForDirection('E'),
      pedWalk: this.isPedestrianWalk(),
      nsQueue: this.lastObs.nsQueue,
      ewQueue: this.lastObs.ewQueue,
      pedWaiting: this.lastObs.pedWaiting,
      emergencyPreempt: this.lastObs.emergencyAxis !== null,
      reason: this.lastReason,
    };
  }
}
