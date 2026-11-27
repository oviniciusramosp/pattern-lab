const clamp = value => Math.max(0, Math.min(1, value));
const smooth = value => value * value * (3 - 2 * value);
const ENTRANCE_EXTENT = .35;
const IMAGE_REVEAL_EXTENT = .5;
const IMAGE_EXIT_START = .8;
const isImageRotation = config => config.animationModel === 'image' && Boolean(config.rotateAfter);

function imageRotationLayout(config = {}) {
  const looping = config.loop === true;
  const entranceEnd = config.entrance !== false ? ENTRANCE_EXTENT : 0;
  const rotationEnd = !looping && config.exit === true ? IMAGE_EXIT_START : 1;
  const rotationStart = looping ? entranceEnd + IMAGE_REVEAL_EXTENT
    : entranceEnd + (rotationEnd - entranceEnd) / 2;
  return { looping, entranceEnd, rotationStart, rotationEnd };
}

/** Elapsed-progress origin of the first fully revealed image rotation.
 * Looping: optional .35 entrance + .5 reveal, then each spin takes one unit.
 * Finite: reveal and spin share the time before an optional .8..1 exit equally.
 */
export function imageRotationStart(config = {}) {
  return imageRotationLayout(config).rotationStart;
}

/** One eased journey across every pattern; internal joins keep their velocity. */
export function patternScene(sequence, finalField, config, progress) {
  if (config.motion === 'fixed' || config.motion === 'magnetic' || config.motion === 'magnetic-ring' || config.motion === 'graph' || config.motion === 'symbols-loop' || config.pattern === 'symbols' || !config.evolve || sequence.length < 2 || progress >= .86) {
    return { target: finalField, previous: null, morph: 1 };
  }
  const position = smooth(clamp((progress - .10) / .76)) * (sequence.length - 1);
  const next = Math.min(sequence.length - 1, Math.floor(position) + 1);
  return {
    target: sequence[next], previous: sequence[next - 1],
    before: sequence[Math.max(0, next - 2)], after: sequence[Math.min(sequence.length - 1, next + 1)],
    morph: position - (next - 1), morphCurve: 'spline',
  };
}

/** Visible elapsed time must advance in full, even after a slow frame. */
export function advancePlayback(progress, deltaMs, durationSeconds) {
  if (!(durationSeconds > 0)) return 1;
  return clamp(progress + Math.max(0, deltaMs) / (durationSeconds * 1000));
}

/** A cycle has no terminal frame. Fractions also survive duration changes. */
export function normalizeCyclePhase(value) {
  if (!Number.isFinite(Number(value))) return 0;
  const phase = ((Number(value) % 1) + 1) % 1;
  return phase < 1e-12 || phase > 1 - 1e-12 ? 0 : phase;
}

export function advanceSymbolLoop(phase, deltaMs, durationSeconds) {
  if (!(durationSeconds > 0)) return normalizeCyclePhase(phase);
  return normalizeCyclePhase(normalizeCyclePhase(phase) + Math.max(0, deltaMs) / (durationSeconds * 1000));
}

/** One finite journey, or the one-time entrance followed by a full loop. */
export function animationSpan(config = {}) {
  if (isImageRotation(config) && config.loop === true) return imageRotationStart(config) + 1;
  return config.loop === true && config.entrance !== false ? 1 + ENTRANCE_EXTENT : 1;
}

/** Seek inside the visible cycle without returning to the one-time entrance. */
export function seekAnimationProgress(config = {}, currentProgress = 0, value = 0) {
  const position = Number.isFinite(Number(value)) ? clamp(Number(value)) : 0;
  const current = Number.isFinite(Number(currentProgress)) ? Math.max(0, Number(currentProgress)) : 0;
  if (isImageRotation(config)) {
    const { looping, entranceEnd, rotationStart, rotationEnd } = imageRotationLayout(config);
    if (current < entranceEnd) return position * entranceEnd;
    if (current < rotationStart) return entranceEnd + position * (rotationStart - entranceEnd);
    if (looping) {
      const cycle = Math.floor(Math.max(0, current - rotationStart) + 1e-9);
      return rotationStart + cycle + position;
    }
    if (config.exit === true && current >= rotationEnd) return rotationEnd + position * (1 - rotationEnd);
    return rotationStart + position * (rotationEnd - rotationStart);
  }
  if (config.loop !== true) return position;
  const entranceEnd = config.entrance !== false ? ENTRANCE_EXTENT : 0;
  if (current < entranceEnd) return position * entranceEnd;
  const cycle = Math.floor(Math.max(0, current - entranceEnd) + 1e-9);
  return entranceEnd + cycle + position;
}

/** Compose optional entrance, sustained motion and exit on one shared clock.
 * `progress` is elapsed time / duration and remains unbounded for looping.
 * A loop enters once, then keeps its anchors instead of replaying formation.
 */
export function animationFrame(config = {}, progress = 0) {
  const elapsed = Number.isFinite(Number(progress)) ? Math.max(0, Number(progress)) : 0;
  const looping = config.loop === true;
  const entrance = config.entrance !== false;
  const exit = !looping && config.exit === true;
  const image = config.animationModel === 'image';
  const p = looping ? elapsed : clamp(elapsed);
  const initialPhase = normalizeCyclePhase(config.symbolPhase);
  const result = {
    formation: 1,
    // Share of the duration the current formation ramp takes, so a movement
    // can keep real-time speeds whatever the chosen duration.
    formationSpan: 1,
    symbolPhase: initialPhase,
    symbolLoop: false,
    symbolMix: 0,
    imageReveal: 0,
    opacity: 1,
    rotation: 0,
    finished: !looping && elapsed >= 1,
    phase: 'hold',
    timelineProgress: looping
      ? entrance && p < ENTRANCE_EXTENT ? p / ENTRANCE_EXTENT : normalizeCyclePhase(p - (entrance ? ENTRANCE_EXTENT : 0))
      : p,
  };

  if (image) {
    if (config.rotateAfter) {
      const { entranceEnd, rotationStart, rotationEnd } = imageRotationLayout(config);
      result.formation = entranceEnd ? clamp(p / entranceEnd) : 1; result.formationSpan = entranceEnd || 1;
      result.imageReveal = clamp((p - entranceEnd) / (rotationStart - entranceEnd));
      if (p < entranceEnd) {
        result.phase = 'entrance';
        result.timelineProgress = p / entranceEnd;
      } else if (p < rotationStart) {
        result.phase = 'image';
        result.timelineProgress = result.imageReveal;
      } else if (looping) {
        const cycle = Math.max(0, p - rotationStart);
        result.rotation = normalizeCyclePhase(cycle);
        result.timelineProgress = result.rotation;
        result.symbolPhase = normalizeCyclePhase(initialPhase + cycle);
        result.phase = 'loop';
      } else {
        result.rotation = clamp((p - rotationStart) / (rotationEnd - rotationStart));
        if (exit && p >= rotationEnd) {
          const exitProgress = clamp((p - rotationEnd) / (1 - rotationEnd));
          result.opacity = 1 - smooth(exitProgress);
          result.timelineProgress = exitProgress;
          result.phase = 'exit';
        } else {
          result.timelineProgress = result.rotation;
          result.phase = result.finished ? 'hold' : 'rotation';
        }
      }
      if (entranceEnd && p < entranceEnd) result.opacity *= smooth(clamp(result.formation / .08));
      return result;
    }
    const entranceEnd = entrance ? ENTRANCE_EXTENT : 0;
    result.formation = entranceEnd ? clamp(p / entranceEnd) : 1; result.formationSpan = entranceEnd || 1;
    if (p < entranceEnd) result.phase = 'entrance';
    else if (looping) {
      const cycle = p - entranceEnd;
      // Density follows time at a constant rate in both directions.
      const phase = normalizeCyclePhase(cycle);
      result.imageReveal = phase < .5 ? phase * 2 : (1 - phase) * 2;
      result.phase = 'loop';
      result.symbolPhase = normalizeCyclePhase(initialPhase + cycle);
    } else {
      const revealEnd = exit ? .75 : 1;
      result.imageReveal = clamp((p - entranceEnd) / (revealEnd - entranceEnd));
      result.phase = exit && p >= .8 ? 'exit' : result.imageReveal >= 1 ? 'hold' : 'image';
      if (exit) result.opacity = 1 - smooth(clamp((p - .8) / .2));
    }
    if (entranceEnd && p < entranceEnd) result.opacity *= smooth(clamp(result.formation / .08));
    return result;
  }

  const sustainedSymbols = looping || config.motion === 'symbols-loop';
  if (sustainedSymbols) {
    const entranceEnd = entrance ? ENTRANCE_EXTENT : 0;
    const exitStart = exit ? .7 : 1;
    result.formation = p < entranceEnd ? clamp(p / entranceEnd)
      : exit && p >= exitStart ? 1 - clamp((p - exitStart) / (1 - exitStart)) : 1;
    result.formationSpan = (p < entranceEnd ? entranceEnd : 1 - exitStart) || 1;
    const cycle = Math.max(0, p - entranceEnd);
    result.symbolPhase = normalizeCyclePhase(initialPhase + cycle);
    // The entrance already targets the exact first loop snapshot. Start the
    // running phase at the join, with no second conversion after formation.
    const intoLoop = 1;
    const outOfLoop = exit ? 1 - smooth(clamp((p - (exitStart - .12)) / .12)) : 1;
    result.symbolMix = intoLoop * outOfLoop;
    result.symbolLoop = p >= entranceEnd && result.symbolMix > 0;
    result.phase = p < entranceEnd ? 'entrance'
      : exit && p >= exitStart ? 'exit'
        : looping ? 'loop' : 'hold';
    result.opacity = smooth(clamp(result.formation / .08));
    if (config.rotateAfter) result.rotation = looping ? normalizeCyclePhase(cycle)
      : clamp(cycle / Math.max(.001, exitStart - entranceEnd));
    return result;
  }

  const entranceEnd = entrance ? exit ? .4 : config.rotateAfter ? .64 : 1 : 0;
  const exitStart = exit ? entrance ? .6 : 0 : 1;
  result.formation = entrance && p < entranceEnd ? clamp(p / entranceEnd)
    : exit && p >= exitStart ? 1 - clamp((p - exitStart) / (1 - exitStart)) : 1;
  result.formationSpan = (p < entranceEnd ? entranceEnd : 1 - exitStart) || 1;
  result.phase = entrance && p < entranceEnd ? 'entrance'
    : exit && p >= exitStart ? 'exit' : 'hold';
  result.opacity = smooth(clamp(result.formation / .08));
  if (config.rotateAfter) result.rotation = clamp((p - entranceEnd) / Math.max(.001, exitStart - entranceEnd));
  return result;
}
