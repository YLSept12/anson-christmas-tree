import { describe, expect, it } from 'vitest';
import {
  SANTA_MAX_DT_SEC,
  SANTA_MODE_CONFIGS,
  SANTA_PHASES,
  type SantaMachineState,
  type SantaPhase,
  claimSantaBlessing,
  createSantaState,
  getSantaFlightProgress,
  getSantaPhaseProgress,
  isSantaInteractivePhase,
  isSantaVisiblePhase,
  launchSantaState,
  resolveSantaMode,
  stepSantaState,
} from '../src/santa.js';

function advanceSeconds(
  initial: SantaMachineState,
  seconds: number,
  stepDt = 0.2,
  options: Parameters<typeof stepSantaState>[2] = {},
) {
  let state = initial;
  const phases: SantaPhase[] = [state.phase];
  let treetopPulses = 0;
  let heraldEntries = 0;
  let remaining = seconds;
  while (remaining > 1e-6) {
    const dt = Math.min(stepDt, remaining);
    const res = stepSantaState(state, dt, options);
    state = res.state;
    if (res.events.phaseChanged) phases.push(state.phase);
    if (res.events.treetopPulse) treetopPulses += 1;
    if (res.events.enteredHerald) heraldEntries += 1;
    remaining -= dt;
  }
  return { state, phases, treetopPulses, heraldEntries };
}

describe('Santa 7-state cruise state machine', () => {
  it('walks through all 7 ordered phases and loops back to idle', () => {
    const rng = () => 0.5;
    const init = createSantaState({ isHolidayWindow: false, random: rng });
    expect(init.phase).toBe('idle');
    expect(init.mode).toBe('regular');
    expect(init.phaseDuration).toBeGreaterThanOrEqual(14);
    expect(init.phaseDuration).toBeLessThanOrEqual(18);
    expect(init.flightCount).toBe(0);

    const cfg = SANTA_MODE_CONFIGS.regular;
    const totalCycle =
      init.phaseDuration +
      cfg.heraldSec +
      cfg.approachSec +
      cfg.cruiseSec +
      cfg.interactiveSec +
      cfg.departSec +
      37.0 + // cooldown midpoint
      1.0;

    const { state, phases, treetopPulses, heraldEntries } = advanceSeconds(init, totalCycle, 0.2, {
      active: true,
      isHolidayWindow: false,
      random: rng,
    });

    expect(phases).toEqual([...SANTA_PHASES, 'idle']);
    expect(state.phase).toBe('idle');
    expect(state.flightCount).toBe(1);
    expect(heraldEntries).toBe(1);
    expect(treetopPulses).toBe(0);
  });

  it('differentiates regular vs holiday modes solely through mode config and triggers treetop pulse once in holiday', () => {
    expect(resolveSantaMode(false)).toBe('regular');
    expect(resolveSantaMode(true)).toBe('holiday');

    const reg = SANTA_MODE_CONFIGS.regular;
    const hol = SANTA_MODE_CONFIGS.holiday;
    expect(hol.heraldSec).toBeGreaterThan(reg.heraldSec);
    expect(hol.approachSec).toBeGreaterThan(reg.approachSec);
    expect(hol.cruiseSec).toBeGreaterThan(reg.cruiseSec);
    expect(hol.interactiveSec).toBeGreaterThan(reg.interactiveSec);
    expect(hol.departSec).toBeGreaterThan(reg.departSec);
    expect(hol.cruiseZ).toBeGreaterThan(reg.cruiseZ); // closer to camera (-13 vs -20)
    expect(hol.treetopPulseEnabled).toBe(true);
    expect(reg.treetopPulseEnabled).toBe(false);

    const launched = launchSantaState(createSantaState({ isHolidayWindow: true }), {
      isHolidayWindow: true,
    });
    expect(launched.state.phase).toBe('herald');
    expect(launched.state.mode).toBe('holiday');
    expect(launched.events.enteredHerald).toBe(true);

    const run = advanceSeconds(
      launched.state,
      hol.heraldSec + hol.approachSec + hol.cruiseSec + hol.interactiveSec + hol.departSec + 0.5,
      0.2,
      { active: true, isHolidayWindow: true, random: () => 0.5 },
    );
    expect(run.phases).toEqual([
      'herald',
      'approach',
      'cruise',
      'interactive',
      'depart',
      'cooldown',
    ]);
    expect(run.treetopPulses).toBe(1);
    expect(run.state.treetopPulseTriggered).toBe(true);
  });

  it('allows interaction and blessing claim exclusively once during interactive phase', () => {
    const start = launchSantaState(createSantaState(), { holiday: false }).state;
    const cfg = SANTA_MODE_CONFIGS.regular;

    // Not interactive in herald, approach, or cruise
    expect(isSantaInteractivePhase('idle')).toBe(false);
    expect(isSantaInteractivePhase('herald')).toBe(false);
    expect(isSantaInteractivePhase('approach')).toBe(false);
    expect(isSantaInteractivePhase('cruise')).toBe(false);
    expect(isSantaInteractivePhase('interactive')).toBe(true);
    expect(isSantaInteractivePhase('depart')).toBe(false);
    expect(isSantaInteractivePhase('cooldown')).toBe(false);

    expect(isSantaVisiblePhase('idle')).toBe(false);
    expect(isSantaVisiblePhase('herald')).toBe(false);
    expect(isSantaVisiblePhase('approach')).toBe(true);
    expect(isSantaVisiblePhase('cruise')).toBe(true);
    expect(isSantaVisiblePhase('interactive')).toBe(true);
    expect(isSantaVisiblePhase('depart')).toBe(true);
    expect(isSantaVisiblePhase('cooldown')).toBe(false);

    expect(claimSantaBlessing(start).claimed).toBe(false);

    // Advance into interactive
    const toInteractive = advanceSeconds(
      start,
      cfg.heraldSec + cfg.approachSec + cfg.cruiseSec + 0.5,
      0.2,
      { active: true },
    ).state;
    expect(toInteractive.phase).toBe('interactive');
    expect(getSantaFlightProgress(toInteractive)).toBeGreaterThan(0.2);
    expect(getSantaFlightProgress(toInteractive)).toBeLessThan(0.9);
    expect(getSantaPhaseProgress(toInteractive)).toBeGreaterThan(0);

    // First claim succeeds, second claim in same flight is rejected
    const first = claimSantaBlessing(toInteractive);
    expect(first.claimed).toBe(true);
    expect(first.state.blessingClaimed).toBe(true);

    const second = claimSantaBlessing(first.state);
    expect(second.claimed).toBe(false);
    expect(second.state.blessingClaimed).toBe(true);

    // Advance into depart -> claim still blocked
    const toDepart = advanceSeconds(first.state, cfg.interactiveSec, 0.2, { active: true }).state;
    expect(toDepart.phase).toBe('depart');
    expect(claimSantaBlessing(toDepart).claimed).toBe(false);

    // After cooldown, a new launch resets blessingClaimed
    const toCooldown = advanceSeconds(toDepart, cfg.departSec + 0.2, 0.2, { active: true }).state;
    expect(toCooldown.phase).toBe('cooldown');
    const relaunched = launchSantaState(toCooldown, { holiday: false });
    expect(relaunched.state.phase).toBe('herald');
    expect(relaunched.state.blessingClaimed).toBe(false);
    expect(relaunched.state.treetopPulseTriggered).toBe(false);
    expect(relaunched.state.flightCount).toBe(2);
  });

  it('freezes completely when paused or inactive in idle, and clamps large dt jumps', () => {
    const idle = createSantaState({ isHolidayWindow: false, random: () => 0.5 });

    // Inactive in entryMode never advances out of idle
    const stayedIdle = advanceSeconds(idle, 30, 0.2, { active: false, isHolidayWindow: true });
    expect(stayedIdle.state.phase).toBe('idle');
    expect(stayedIdle.state.phaseElapsed).toBe(0);
    expect(stayedIdle.state.mode).toBe('holiday');
    expect(stayedIdle.state.flightCount).toBe(0);

    // Launch and pause mid-interactive: 60s of paused time causes zero progression
    const cfg = SANTA_MODE_CONFIGS.regular;
    const mid = advanceSeconds(
      launchSantaState(idle, { holiday: false }).state,
      cfg.heraldSec + cfg.approachSec + cfg.cruiseSec + 1.0,
      0.2,
      { active: true },
    ).state;
    expect(mid.phase).toBe('interactive');

    const pausedRes = stepSantaState(mid, 60, { active: true, paused: true });
    expect(pausedRes.state).toEqual(mid);
    expect(pausedRes.events.phaseChanged).toBe(false);

    // Even a single unpaused huge dt (e.g. 99s) is clamped to SANTA_MAX_DT_SEC so flight never skips
    const bigDtRes = stepSantaState(mid, 99, { active: true, paused: false });
    expect(bigDtRes.state.phase).toBe('interactive');
    expect(bigDtRes.state.phaseElapsed).toBeCloseTo(mid.phaseElapsed + SANTA_MAX_DT_SEC, 5);
  });

  it('never relaunches mid-flight or auto-spawns during cooldown', () => {
    const launched = launchSantaState(createSantaState(), { holiday: false });
    expect(launched.state.phase).toBe('herald');
    expect(launched.state.flightCount).toBe(1);

    // Duplicate launch while flying is a no-op
    const dup = launchSantaState(launched.state, { holiday: true });
    expect(dup.state).toBe(launched.state);
    expect(dup.events.phaseChanged).toBe(false);
    expect(dup.state.flightCount).toBe(1);

    // Enter cooldown and verify it stays in cooldown for at least 32s
    const cfg = SANTA_MODE_CONFIGS.regular;
    const inCooldown = advanceSeconds(
      launched.state,
      cfg.heraldSec + cfg.approachSec + cfg.cruiseSec + cfg.interactiveSec + cfg.departSec + 0.1,
      0.2,
      { active: true, random: () => 0.0 },
    ).state;
    expect(inCooldown.phase).toBe('cooldown');
    expect(inCooldown.phaseDuration).toBeGreaterThanOrEqual(32);

    const duringCooldown = advanceSeconds(inCooldown, 30, 0.2, { active: true, random: () => 0.0 });
    expect(duringCooldown.state.phase).toBe('cooldown');
    expect(duringCooldown.state.flightCount).toBe(1);
    expect(duringCooldown.heraldEntries).toBe(0);
  });
});
