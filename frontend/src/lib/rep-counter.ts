// Counting reps from the camera (components/RepCam.jsx): the pure part. The camera sheet runs a
// pose model on each frame and hands this file the body's landmarks; this file turns them into
// one joint angle (the elbow or the knee) and counts a rep each time that angle closes past the
// "bottom" line and opens back past the "top" line.
//
// Counting on the way back open covers both kinds of start: a bench press or a hack squat starts
// open (arms or legs straight), goes down and comes back; a triceps pushdown starts bent and the
// first push to straight is already a rep. Two lines with a gap between them (hysteresis) keep a
// wobble at either end from counting twice, and a rep faster than MIN_REP_MS is ignored.

export type Joint = 'elbow' | 'knee'

export interface Landmark { x: number; y: number; z?: number; visibility?: number }

export interface Lines { open: number; closed: number }

export type Phase = 'idle' | 'open' | 'closed'

export interface CounterState {
  reps: number
  phase: Phase
  /** The smoothed angle, degrees; null until a body is seen. */
  angle: number | null
  lastRepAt: number
}

// MediaPipe Pose's landmark numbers: shoulder, elbow, wrist / hip, knee, ankle, per side.
export const JOINT_POINTS: Record<Joint, { L: [number, number, number]; R: [number, number, number] }> = {
  elbow: { L: [11, 13, 15], R: [12, 14, 16] },
  knee: { L: [23, 25, 27], R: [24, 26, 28] },
}

// Straight is near 180°. A bench press bottoms out around 80 to 90° at the elbow, a pushdown
// starts around 70 to 90°, a hack squat reaches 90° or less at the knee. The bottom line sits a
// little above that so a rep that is nearly deep enough still counts; the sheet lets you move it.
export const DEFAULT_LINES: Record<Joint, Lines> = {
  elbow: { open: 150, closed: 100 },
  knee: { open: 155, closed: 115 },
}

/** The bottom line can move this far; it always stays at least GAP below the top line. */
export const CLOSED_MIN = 50
export const CLOSED_MAX = 140
export const GAP = 15
export const MIN_REP_MS = 350
export const MIN_VISIBILITY = 0.5
// How much of each new reading goes into the smoothed angle.
const SMOOTH = 0.45

/** The angle at b between a and c, in degrees (0 to 180). */
export function angleAt (a: Landmark, b: Landmark, c: Landmark): number {
  const v1x = a.x - b.x, v1y = a.y - b.y
  const v2x = c.x - b.x, v2y = c.y - b.y
  const n = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y)
  if (!n) return 0
  const cos = Math.min(1, Math.max(-1, (v1x * v2x + v1y * v2y) / n))
  return Math.acos(cos) * 180 / Math.PI
}

const seen = (p: Landmark | undefined): number => (p ? (p.visibility ?? 1) : 0)

/**
 * The joint's angle on whichever side the camera sees better, or null when neither side has
 * all three points in view. Filmed from the side, the far arm or leg is hidden behind the body,
 * which is why the side is picked per frame rather than fixed.
 */
export function jointAngle (lms: readonly Landmark[] | null | undefined, joint: Joint, minVis: number = MIN_VISIBILITY): { angle: number; side: 'L' | 'R'; points: [Landmark, Landmark, Landmark] } | null {
  if (!lms || !lms.length) return null
  let best: { angle: number; side: 'L' | 'R'; points: [Landmark, Landmark, Landmark]; vis: number } | null = null
  for (const side of ['L', 'R'] as const) {
    const [ia, ib, ic] = JOINT_POINTS[joint][side]
    const a = lms[ia], b = lms[ib], c = lms[ic]
    if (!a || !b || !c) continue
    const vis = Math.min(seen(a), seen(b), seen(c))
    if (vis < minVis) continue
    if (!best || vis > best.vis) best = { angle: angleAt(a, b, c), side, points: [a, b, c], vis }
  }
  return best ? { angle: best.angle, side: best.side, points: best.points } : null
}

/** Which joint to watch for an exercise: the knee for legs, the elbow for everything else. */
export function jointFor (ex: { n?: string; bp?: string; tg?: string } | null | undefined): Joint {
  if (!ex) return 'elbow'
  if (ex.bp === 'upper legs' || ex.bp === 'lower legs') return 'knee'
  if (/squat|lunge|leg press|leg extension|leg curl|step[- ]?up|sentadilla|prensa/i.test(ex.n || '')) return 'knee'
  return 'elbow'
}

/** Lines for a joint with the bottom line moved, kept in range and below the top line. */
export function linesFor (joint: Joint, closed?: number | null): Lines {
  const d = DEFAULT_LINES[joint]
  if (closed == null || !Number.isFinite(closed)) return { ...d }
  const c = Math.round(Math.min(Math.min(CLOSED_MAX, d.open - GAP), Math.max(CLOSED_MIN, closed)))
  return { open: d.open, closed: c }
}

export function createCounter (): CounterState {
  return { reps: 0, phase: 'idle', angle: null, lastRepAt: -Infinity }
}

/**
 * One frame. `angle` is null when the joint is out of view: the count and the phase wait for it
 * to come back rather than guessing. Answers the next state and whether this frame was a rep.
 */
export function stepCounter (st: CounterState, angle: number | null, now: number, lines: Lines): { state: CounterState; counted: boolean } {
  if (angle == null || !Number.isFinite(angle)) return { state: st, counted: false }
  const a = st.angle == null ? angle : st.angle + (angle - st.angle) * SMOOTH
  const next: CounterState = { ...st, angle: a }
  let counted = false
  if (st.phase === 'idle') {
    if (a >= lines.open) next.phase = 'open'
    else if (a <= lines.closed) next.phase = 'closed'
  } else if (st.phase === 'open') {
    if (a <= lines.closed) next.phase = 'closed'
  } else if (a >= lines.open) {
    next.phase = 'open'
    if (now - st.lastRepAt >= MIN_REP_MS) {
      next.reps = st.reps + 1
      next.lastRepAt = now
      counted = true
    }
  }
  return { state: next, counted }
}

/** How far into the rep the joint is: 0 at the top line, 1 at the bottom line (for the meter). */
export function depthOf (angle: number | null, lines: Lines): number {
  if (angle == null) return 0
  const f = (lines.open - angle) / (lines.open - lines.closed)
  return Math.min(1, Math.max(0, f))
}
