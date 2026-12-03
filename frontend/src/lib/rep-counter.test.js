// Counting reps from joint angles (lib/rep-counter.ts): the angle maths, picking the side the
// camera sees, the exercise-to-joint guess and the counter's state machine.
import { describe, it, expect } from 'vitest'
import { angleAt, jointAngle, jointFor, linesFor, createCounter, stepCounter, depthOf, DEFAULT_LINES, MIN_REP_MS, CLOSED_MIN, GAP } from './rep-counter.ts'

// Feeds a run of angles, one frame every `ms`, through a fresh counter.
const run = (angles, lines = DEFAULT_LINES.elbow, ms = 50) => {
  let st = createCounter(), counted = 0
  angles.forEach((a, i) => { const r = stepCounter(st, a, i * ms, lines); st = r.state; if (r.counted) counted++ })
  return { st, counted }
}
// A smooth sweep between two angles over n frames.
const sweep = (from, to, n = 12) => Array.from({ length: n }, (_, i) => from + (to - from) * (i / (n - 1)))
const rep = (top, bottom) => [...sweep(top, bottom), ...sweep(bottom, top)]
const still = (a, n = 8) => Array(n).fill(a)

describe('angleAt', () => {
  it('reads a straight line as 180 and a right angle as 90', () => {
    expect(angleAt({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 })).toBeCloseTo(180)
    expect(angleAt({ x: 0, y: 1 }, { x: 0, y: 0 }, { x: 1, y: 0 })).toBeCloseTo(90)
  })
  it('answers 0 rather than NaN when two points coincide', () => {
    expect(angleAt({ x: 1, y: 1 }, { x: 1, y: 1 }, { x: 2, y: 0 })).toBe(0)
  })
})

describe('jointAngle', () => {
  const body = (visL, visR) => {
    const lms = Array.from({ length: 33 }, () => ({ x: 0, y: 0, visibility: 0 }))
    lms[11] = { x: 0, y: 0, visibility: visL }; lms[13] = { x: 0, y: 1, visibility: visL }; lms[15] = { x: 1, y: 1, visibility: visL }
    lms[12] = { x: 0, y: 0, visibility: visR }; lms[14] = { x: 0, y: 1, visibility: visR }; lms[16] = { x: 0, y: 2, visibility: visR }
    return lms
  }
  it('uses the side the camera sees better', () => {
    expect(jointAngle(body(0.9, 0.6), 'elbow')).toMatchObject({ side: 'L', angle: expect.closeTo(90, 3) })
    expect(jointAngle(body(0.6, 0.9), 'elbow')).toMatchObject({ side: 'R', angle: expect.closeTo(180, 3) })
  })
  it('gives nothing when neither side is in view, or no body at all', () => {
    expect(jointAngle(body(0.2, 0.3), 'elbow')).toBeNull()
    expect(jointAngle([], 'knee')).toBeNull()
    expect(jointAngle(null, 'knee')).toBeNull()
  })
})

describe('jointFor', () => {
  it('watches the knee for leg work and the elbow for the rest', () => {
    expect(jointFor({ n: 'lever hack squat', bp: 'upper legs', tg: 'quads' })).toBe('knee')
    expect(jointFor({ n: 'Sentadilla hack' })).toBe('knee')
    expect(jointFor({ n: 'barbell bench press', bp: 'chest', tg: 'pectorals' })).toBe('elbow')
    expect(jointFor({ n: 'cable triceps pushdown (sz bar)', bp: 'upper arms', tg: 'triceps' })).toBe('elbow')
    expect(jointFor(null)).toBe('elbow')
  })
})

describe('linesFor', () => {
  it('keeps the bottom line in range and below the top line', () => {
    expect(linesFor('elbow')).toEqual(DEFAULT_LINES.elbow)
    expect(linesFor('elbow', 10).closed).toBe(CLOSED_MIN)
    expect(linesFor('knee', 179).closed).toBeLessThanOrEqual(DEFAULT_LINES.knee.open - GAP)
    expect(linesFor('knee', 92.4).closed).toBe(92)
  })
})

describe('stepCounter', () => {
  it('counts a bench press that starts with straight arms', () => {
    const { st, counted } = run([...still(170), ...rep(170, 80), ...rep(170, 80), ...rep(170, 80)])
    expect(st.reps).toBe(3)
    expect(counted).toBe(3)
  })
  it('counts the first push of a pushdown that starts bent', () => {
    const { st } = run([...still(80), ...sweep(80, 170), ...rep(170, 80), ...rep(170, 80)])
    expect(st.reps).toBe(3)
  })
  it('does not count a half rep that never reaches the bottom line', () => {
    const { st } = run([...still(170), ...rep(170, 125), ...rep(170, 80)])
    expect(st.reps).toBe(1)
  })
  it('does not count a lockout that never comes back up past the top line', () => {
    const { st } = run([...still(170), ...sweep(170, 80), ...sweep(80, 140), ...still(140)])
    expect(st.reps).toBe(0)
  })
  it('lets a deeper bottom line turn the same movement into no rep', () => {
    const lines = linesFor('knee', 85)
    expect(run([...still(175), ...rep(175, 100)], lines).st.reps).toBe(0)
    expect(run([...still(175), ...rep(175, 100)], DEFAULT_LINES.knee).st.reps).toBe(1)
  })
  it('ignores jitter at the bottom and frames with the joint out of view', () => {
    const frames = [...still(170), ...sweep(170, 80), 105, 85, 108, 82, null, null, ...sweep(80, 170), null, ...still(170)]
    expect(run(frames).st.reps).toBe(1)
  })
  it('ignores a "rep" faster than the minimum', () => {
    let st = createCounter()
    const L = DEFAULT_LINES.elbow
    for (const [a, t] of [[170, 0], [170, 10], [60, 20], [60, 30], [60, 40], [180, 50], [180, 60], [180, 70], [60, 80], [60, 90], [60, 100], [180, 110], [180, 120], [180, 130]]) st = stepCounter(st, a, t, L).state
    expect(st.reps).toBe(1)
    st = stepCounter(stepCounter(stepCounter(st, 60, 200, L).state, 60, 210, L).state, 60, 220, L).state
    for (const t of [MIN_REP_MS + 400, MIN_REP_MS + 410, MIN_REP_MS + 420]) st = stepCounter(st, 180, t, L).state
    expect(st.reps).toBe(2)
  })
})

describe('depthOf', () => {
  it('runs from 0 at the top line to 1 at the bottom line', () => {
    const L = { open: 150, closed: 100 }
    expect(depthOf(170, L)).toBe(0)
    expect(depthOf(125, L)).toBeCloseTo(0.5)
    expect(depthOf(60, L)).toBe(1)
    expect(depthOf(null, L)).toBe(0)
  })
})
