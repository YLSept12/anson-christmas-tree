export const SANTA_PHASES = [
  'idle',
  'herald',
  'approach',
  'cruise',
  'interactive',
  'depart',
  'cooldown',
] as const;

export type SantaPhase = (typeof SANTA_PHASES)[number];
export type SantaMode = 'regular' | 'holiday';

export const SANTA_MAX_DT_SEC = 0.25;

export interface SantaModeConfig {
  readonly mode: SantaMode;
  readonly idleRangeSec: readonly [number, number];
  readonly heraldSec: number;
  readonly approachSec: number;
  readonly cruiseSec: number;
  readonly interactiveSec: number;
  readonly departSec: number;
  readonly cooldownRangeSec: readonly [number, number];
  readonly cruiseZ: number;
  readonly cruiseY: number;
  readonly scale: number;
  readonly treetopPulseEnabled: boolean;
  readonly treetopPulseAt: number;
}

export const SANTA_MODE_CONFIGS: Readonly<Record<SantaMode, SantaModeConfig>> = {
  regular: {
    mode: 'regular',
    idleRangeSec: [14, 18],
    heraldSec: 2.4,
    approachSec: 3.4,
    cruiseSec: 2.2,
    interactiveSec: 9.5,
    departSec: 3.8,
    cooldownRangeSec: [32, 42],
    cruiseZ: -20.0,
    cruiseY: 7.4,
    scale: 1.0,
    treetopPulseEnabled: false,
    treetopPulseAt: 0.48,
  },
  holiday: {
    mode: 'holiday',
    idleRangeSec: [14, 18],
    heraldSec: 3.0,
    approachSec: 4.2,
    cruiseSec: 2.8,
    interactiveSec: 13.0,
    departSec: 4.4,
    cooldownRangeSec: [32, 42],
    cruiseZ: -13.0,
    cruiseY: 6.45,
    scale: 1.12,
    treetopPulseEnabled: true,
    treetopPulseAt: 0.48,
  },
};

export interface SantaMachineState {
  readonly phase: SantaPhase;
  readonly mode: SantaMode;
  readonly phaseElapsed: number;
  readonly phaseDuration: number;
  readonly flightCount: number;
  readonly blessingClaimed: boolean;
  readonly treetopPulseTriggered: boolean;
}

export interface SantaStepEvents {
  readonly phaseChanged: boolean;
  readonly prevPhase: SantaPhase;
  readonly phase: SantaPhase;
  readonly enteredHerald: boolean;
  readonly enteredApproach: boolean;
  readonly enteredCruise: boolean;
  readonly enteredInteractive: boolean;
  readonly enteredDepart: boolean;
  readonly enteredCooldown: boolean;
  readonly treetopPulse: boolean;
}

export interface SantaStepResult {
  readonly state: SantaMachineState;
  readonly events: SantaStepEvents;
}

export interface SantaStepOptions {
  /** Must be true (e.g. main view entered) for idle countdown to advance into herald. */
  readonly active?: boolean;
  /** When true (e.g. tab hidden), time does not advance at all. */
  readonly paused?: boolean;
  /** True on Dec 24-25 (Asia/Shanghai, including authorized simTime preview). */
  readonly isHolidayWindow?: boolean;
  /** Optional deterministic RNG in [0, 1) for idle/cooldown range sampling. */
  readonly random?: () => number;
}

export interface SantaLaunchOptions {
  readonly holiday?: boolean;
  readonly isHolidayWindow?: boolean;
}

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function sampleRange(range: readonly [number, number], random?: () => number): number {
  const [min, max] = range;
  const r = random ? clamp01(random()) : 0.5;
  return min + (max - min) * r;
}

export function resolveSantaMode(isHolidayWindow: boolean): SantaMode {
  return isHolidayWindow ? 'holiday' : 'regular';
}

export function getSantaModeConfig(mode: SantaMode): SantaModeConfig {
  return SANTA_MODE_CONFIGS[mode];
}

export function isSantaVisiblePhase(phase: SantaPhase): boolean {
  return (
    phase === 'approach' || phase === 'cruise' || phase === 'interactive' || phase === 'depart'
  );
}

export function isSantaInteractivePhase(phase: SantaPhase): boolean {
  return phase === 'interactive';
}

export function isSantaActiveFlight(phase: SantaPhase): boolean {
  return phase !== 'idle' && phase !== 'cooldown';
}

export function getSantaPhaseProgress(state: SantaMachineState): number {
  if (state.phaseDuration <= 0) return 0;
  return clamp01(state.phaseElapsed / state.phaseDuration);
}

/**
 * Normalized progress [0, 1] across the 4 visible flight phases
 * (approach -> cruise -> interactive -> depart) for smooth spline sampling.
 */
export function getSantaFlightProgress(state: SantaMachineState): number {
  if (state.phase === 'idle' || state.phase === 'herald') return 0;
  if (state.phase === 'cooldown') return 1;
  const cfg = SANTA_MODE_CONFIGS[state.mode];
  const total = cfg.approachSec + cfg.cruiseSec + cfg.interactiveSec + cfg.departSec;
  if (total <= 0) return 0;
  let elapsed = 0;
  if (state.phase === 'approach') {
    elapsed = state.phaseElapsed;
  } else if (state.phase === 'cruise') {
    elapsed = cfg.approachSec + state.phaseElapsed;
  } else if (state.phase === 'interactive') {
    elapsed = cfg.approachSec + cfg.cruiseSec + state.phaseElapsed;
  } else if (state.phase === 'depart') {
    elapsed = cfg.approachSec + cfg.cruiseSec + cfg.interactiveSec + state.phaseElapsed;
  }
  return clamp01(elapsed / total);
}

function makeNoOpEvents(phase: SantaPhase): SantaStepEvents {
  return {
    phaseChanged: false,
    prevPhase: phase,
    phase,
    enteredHerald: false,
    enteredApproach: false,
    enteredCruise: false,
    enteredInteractive: false,
    enteredDepart: false,
    enteredCooldown: false,
    treetopPulse: false,
  };
}

export function createSantaState(
  options: { readonly isHolidayWindow?: boolean; readonly random?: () => number } = {},
): SantaMachineState {
  const mode = resolveSantaMode(Boolean(options.isHolidayWindow));
  const cfg = SANTA_MODE_CONFIGS[mode];
  return {
    phase: 'idle',
    mode,
    phaseElapsed: 0,
    phaseDuration: sampleRange(cfg.idleRangeSec, options.random),
    flightCount: 0,
    blessingClaimed: false,
    treetopPulseTriggered: false,
  };
}

/**
 * Explicitly starts a Santa tour from `idle` or `cooldown`, entering `herald`
 * first so assets preload and the herald starlight appears cleanly.
 * No-op if a tour is already in progress.
 */
export function launchSantaState(
  state: SantaMachineState,
  options: SantaLaunchOptions = {},
): SantaStepResult {
  if (isSantaActiveFlight(state.phase)) {
    return { state, events: makeNoOpEvents(state.phase) };
  }
  const holiday =
    options.holiday !== undefined ? Boolean(options.holiday) : Boolean(options.isHolidayWindow);
  const mode = resolveSantaMode(holiday);
  const cfg = SANTA_MODE_CONFIGS[mode];
  const next: SantaMachineState = {
    phase: 'herald',
    mode,
    phaseElapsed: 0,
    phaseDuration: cfg.heraldSec,
    flightCount: state.flightCount + 1,
    blessingClaimed: false,
    treetopPulseTriggered: false,
  };
  return {
    state: next,
    events: {
      phaseChanged: true,
      prevPhase: state.phase,
      phase: 'herald',
      enteredHerald: true,
      enteredApproach: false,
      enteredCruise: false,
      enteredInteractive: false,
      enteredDepart: false,
      enteredCooldown: false,
      treetopPulse: false,
    },
  };
}

function nextPhaseOf(phase: SantaPhase): SantaPhase {
  switch (phase) {
    case 'idle':
      return 'herald';
    case 'herald':
      return 'approach';
    case 'approach':
      return 'cruise';
    case 'cruise':
      return 'interactive';
    case 'interactive':
      return 'depart';
    case 'depart':
      return 'cooldown';
    case 'cooldown':
      return 'idle';
  }
}

export function stepSantaState(
  state: SantaMachineState,
  rawDtSec: number,
  options: SantaStepOptions = {},
): SantaStepResult {
  if (options.paused) {
    return { state, events: makeNoOpEvents(state.phase) };
  }
  const active = options.active ?? true;
  // Before entering the main view (entryMode), stay parked in idle and never preload or launch.
  if (!active && state.phase === 'idle') {
    const syncMode =
      options.isHolidayWindow !== undefined
        ? resolveSantaMode(options.isHolidayWindow)
        : state.mode;
    if (syncMode === state.mode) {
      return { state, events: makeNoOpEvents(state.phase) };
    }
    return {
      state: { ...state, mode: syncMode },
      events: makeNoOpEvents(state.phase),
    };
  }

  const dt = Number.isFinite(rawDtSec) ? Math.max(0, Math.min(rawDtSec, SANTA_MAX_DT_SEC)) : 0;
  if (dt <= 0) {
    return { state, events: makeNoOpEvents(state.phase) };
  }

  const elapsed = state.phaseElapsed + dt;
  const cfg = SANTA_MODE_CONFIGS[state.mode];

  if (elapsed < state.phaseDuration) {
    let treetopPulse = false;
    let treetopPulseTriggered = state.treetopPulseTriggered;
    if (
      state.phase === 'interactive' &&
      cfg.treetopPulseEnabled &&
      !treetopPulseTriggered &&
      state.phaseDuration > 0 &&
      elapsed / state.phaseDuration >= cfg.treetopPulseAt
    ) {
      treetopPulse = true;
      treetopPulseTriggered = true;
    }
    const next: SantaMachineState = {
      ...state,
      phaseElapsed: elapsed,
      treetopPulseTriggered,
    };
    return {
      state: next,
      events: {
        ...makeNoOpEvents(state.phase),
        treetopPulse,
      },
    };
  }

  // Advance by at most one phase per step (dt <= SANTA_MAX_DT_SEC < min phase duration)
  const carry = Math.max(0, elapsed - state.phaseDuration);
  const prevPhase = state.phase;
  const nextPhase = nextPhaseOf(prevPhase);

  const nextMode =
    nextPhase === 'herald' && options.isHolidayWindow !== undefined
      ? resolveSantaMode(options.isHolidayWindow)
      : nextPhase === 'idle' && options.isHolidayWindow !== undefined
        ? resolveSantaMode(options.isHolidayWindow)
        : state.mode;
  const nextCfg = SANTA_MODE_CONFIGS[nextMode];

  let nextDuration: number;
  switch (nextPhase) {
    case 'idle':
      nextDuration = sampleRange(nextCfg.idleRangeSec, options.random);
      break;
    case 'herald':
      nextDuration = nextCfg.heraldSec;
      break;
    case 'approach':
      nextDuration = nextCfg.approachSec;
      break;
    case 'cruise':
      nextDuration = nextCfg.cruiseSec;
      break;
    case 'interactive':
      nextDuration = nextCfg.interactiveSec;
      break;
    case 'depart':
      nextDuration = nextCfg.departSec;
      break;
    case 'cooldown':
      nextDuration = sampleRange(nextCfg.cooldownRangeSec, options.random);
      break;
  }

  const enteringHerald = nextPhase === 'herald';
  const clampedCarry = Math.min(carry, nextDuration * 0.5);

  const next: SantaMachineState = {
    phase: nextPhase,
    mode: nextMode,
    phaseElapsed: clampedCarry,
    phaseDuration: nextDuration,
    flightCount: enteringHerald ? state.flightCount + 1 : state.flightCount,
    blessingClaimed: enteringHerald ? false : state.blessingClaimed,
    treetopPulseTriggered: enteringHerald ? false : state.treetopPulseTriggered,
  };

  return {
    state: next,
    events: {
      phaseChanged: true,
      prevPhase,
      phase: nextPhase,
      enteredHerald: enteringHerald,
      enteredApproach: nextPhase === 'approach',
      enteredCruise: nextPhase === 'cruise',
      enteredInteractive: nextPhase === 'interactive',
      enteredDepart: nextPhase === 'depart',
      enteredCooldown: nextPhase === 'cooldown',
      treetopPulse: false,
    },
  };
}

/**
 * Atomically claims the per-flight blessing. Only succeeds once per flight
 * and only while the state machine is in the `interactive` phase.
 */
export function claimSantaBlessing(state: SantaMachineState): {
  readonly state: SantaMachineState;
  readonly claimed: boolean;
} {
  if (state.phase !== 'interactive' || state.blessingClaimed) {
    return { state, claimed: false };
  }
  return {
    state: {
      ...state,
      blessingClaimed: true,
    },
    claimed: true,
  };
}
