// Count a set's reps with the camera. The phone stands to your side, a pose model (MediaPipe
// Pose, shipped inside the app by scripts/stage-pose.mjs) finds the elbow or the knee in every
// frame, and lib/rep-counter.ts counts a rep each time that joint bends past the bottom line and
// straightens past the top one. When the set is over, Save puts the number in the set's reps.
//
// Everything runs on the phone: frames go from the camera to the model and nowhere else, and
// nothing is recorded. The model files are the app's own (no CDN), so it works offline too.
//
// The count starts after a short countdown, so getting into position does not count, and the
// − / + buttons fix a rep the camera missed or added. The joint and the bottom line are kept per
// exercise on this device, so a hack squat set up once stays set up.
import { useEffect, useRef, useState } from 'react'
import { useUI } from '../store/useUI.js'
import { t, tn } from '../lib/i18n.js'
import { beep, vibrate, unlock } from '../lib/sound.js'
import { jointAngle, linesFor, createCounter, stepCounter, depthOf, DEFAULT_LINES, CLOSED_MIN, CLOSED_MAX } from '../lib/rep-counter.ts'
import { Button, Segmented } from './ui.jsx'
import Icon from './Icon.jsx'

const COUNTDOWN_SEC = 5
const prefKey = id => 'opengym.repcam.' + id
const readPref = id => { try { return JSON.parse(localStorage.getItem(prefKey(id)) || 'null') } catch { return null } }
const writePref = (id, v) => { try { localStorage.setItem(prefKey(id), JSON.stringify(v)) } catch { /* private mode */ } }

// pose.js is a classic script that defines window.Pose; it is loaded once, on first use.
let poseScript = null
const poseBase = () => new URL('mediapipe/pose/', document.baseURI).href
function loadPoseScript () {
  if (window.Pose) return Promise.resolve(window.Pose)
  if (!poseScript) poseScript = new Promise((resolve, reject) => {
    const s = document.createElement('script')
    s.src = poseBase() + 'pose.js'
    s.crossOrigin = 'anonymous'
    s.onload = () => window.Pose ? resolve(window.Pose) : reject(new Error('Pose missing'))
    s.onerror = () => { poseScript = null; reject(new Error('pose.js did not load')) }
    document.head.appendChild(s)
  })
  return poseScript
}

/** Opens the counter. `onUse(n)` gets the count when you save it. Call it from the tap itself:
 *  that is what lets the rep beeps play. */
export function repCamSheet ({ exId, joint, title, onUse }) {
  unlock(true)
  useUI.getState().openSheet(close => <RepCam exId={exId} defaultJoint={joint} title={title} onUse={onUse} close={close} />)
}

function RepCam ({ exId, defaultJoint, title, onUse, close }) {
  const saved = readPref(exId)
  const [joint, setJoint] = useState(saved?.joint || defaultJoint || 'elbow')
  const [closed, setClosed] = useState(saved?.closed ?? null)
  const [facing, setFacing] = useState(saved?.facing || 'user')
  const [status, setStatus] = useState('loading')   // loading | ready | denied | unavailable | failed
  const [running, setRunning] = useState(false)
  const [countdown, setCountdown] = useState(0)
  const [reps, setReps] = useState(0)
  const [view, setView] = useState({ angle: null, seen: false })
  const videoRef = useRef(null)
  const canvasRef = useRef(null)
  const counter = useRef(createCounter())
  const live = useRef({ running: false, lines: linesFor(joint, closed), joint })
  const lines = linesFor(joint, closed)
  live.current.lines = lines
  live.current.joint = joint
  live.current.running = running

  useEffect(() => { writePref(exId, { joint, closed, facing }) }, [exId, joint, closed, facing])

  // Camera and model. A new camera (front/back) restarts both; the count is kept.
  useEffect(() => {
    let stream = null, pose = null, done = false, raf = 0
    const stop = () => {
      done = true
      cancelAnimationFrame(raf)
      if (stream) stream.getTracks().forEach(tr => tr.stop())
      if (pose) { try { pose.close() } catch { /* already closed */ } }
    }
    ;(async () => {
      setStatus('loading')
      if (!navigator.mediaDevices?.getUserMedia) { setStatus('unavailable'); return }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facing }, width: { ideal: 640 }, height: { ideal: 480 } }, audio: false })
      } catch (e) {
        setStatus(e && (e.name === 'NotAllowedError' || e.name === 'SecurityError') ? 'denied' : 'unavailable')
        return
      }
      if (done) { stream.getTracks().forEach(tr => tr.stop()); return }
      const v = videoRef.current
      if (!v) return
      v.srcObject = stream
      try { await v.play() } catch { /* autoplay rules: frames still arrive */ }
      try {
        const Pose = await loadPoseScript()
        if (done) return
        const base = poseBase()
        pose = new Pose({ locateFile: f => base + f })
        pose.setOptions({ modelComplexity: 1, smoothLandmarks: true, enableSegmentation: false, minDetectionConfidence: 0.5, minTrackingConfidence: 0.5 })
        pose.onResults(onResults)
        await pose.initialize()
      } catch (e) {
        if (!done) setStatus('failed')
        return
      }
      if (done) return
      setStatus('ready')
      const loop = async () => {
        if (done) return
        if (v.readyState >= 2) { try { await pose.send({ image: v }) } catch { /* a dropped frame */ } }
        if (!done) raf = requestAnimationFrame(loop)
      }
      loop()
    })()
    return stop
  }, [facing])   // onResults reads everything else through refs

  function onResults (res) {
    const { lines, joint, running } = live.current
    const hit = jointAngle(res.poseLandmarks, joint)
    draw(res.poseLandmarks, hit)
    if (running) {
      const r = stepCounter(counter.current, hit ? hit.angle : null, performance.now(), lines)
      counter.current = r.state
      if (r.counted) {
        setReps(n => n + 1)
        beep(true, 1046, 0.12)
        vibrate(40)
      }
    }
    setView({ angle: hit ? hit.angle : null, seen: !!hit })
  }

  function draw (lms, hit) {
    const c = canvasRef.current, v = videoRef.current
    if (!c || !v || !v.videoWidth) return
    if (c.width !== v.videoWidth) c.width = v.videoWidth
    if (c.height !== v.videoHeight) c.height = v.videoHeight
    const g = c.getContext('2d')
    if (!g) return
    g.clearRect(0, 0, c.width, c.height)
    if (!lms) return
    const W = c.width, H = c.height
    // The body, faint: so you can see you are in frame at all.
    g.fillStyle = 'rgba(255,255,255,.55)'
    for (const p of lms) if ((p.visibility ?? 1) > 0.5) { g.beginPath(); g.arc(p.x * W, p.y * H, 3, 0, Math.PI * 2); g.fill() }
    if (!hit) return
    // The joint being counted, bold, green at the bottom of the rep.
    const [a, b, d] = hit.points
    const deep = depthOf(hit.angle, live.current.lines) >= 1
    g.strokeStyle = deep ? '#34c759' : '#ffd60a'
    g.lineWidth = Math.max(4, W / 90)
    g.lineCap = 'round'
    g.beginPath(); g.moveTo(a.x * W, a.y * H); g.lineTo(b.x * W, b.y * H); g.lineTo(d.x * W, d.y * H); g.stroke()
    g.fillStyle = g.strokeStyle
    g.beginPath(); g.arc(b.x * W, b.y * H, Math.max(7, W / 50), 0, Math.PI * 2); g.fill()
  }

  // The countdown before counting starts: a beep a second, a higher one on go.
  useEffect(() => {
    if (countdown <= 0) return
    const id = setTimeout(() => {
      if (countdown === 1) { beep(true, 1318, 0.25); setRunning(true) } else beep(true, 660, 0.1)
      setCountdown(countdown - 1)
    }, 1000)
    return () => clearTimeout(id)
  }, [countdown])

  const start = () => { unlock(true); counter.current = { ...createCounter(), reps: counter.current.reps }; beep(true, 660, 0.1); setCountdown(COUNTDOWN_SEC) }
  const pause = () => { setRunning(false); setCountdown(0) }
  const reset = () => { pause(); counter.current = createCounter(); setReps(0) }
  const bump = d => setReps(n => Math.max(0, n + d))
  const pickJoint = j => { setJoint(j); setClosed(null); counter.current = { ...createCounter(), reps: counter.current.reps } }
  const save = () => { pause(); onUse(reps); close() }

  const jointName = joint === 'knee' ? t('knee') : t('elbow')
  const mirrored = facing === 'user'
  const depth = depthOf(view.angle, lines)
  const hint = status === 'loading' ? t('Getting the camera ready…')
    : !view.seen ? t('Stand side-on so the camera sees your {0}', jointName)
    : countdown > 0 ? t('Get in position')
    : running ? t('Counting. Bend past the line, then straighten.')
    : t('Tap Start, then get in position')

  if (status === 'denied' || status === 'unavailable' || status === 'failed') {
    return <>
      <h3>{t('Count reps')}</h3>
      <div className="muted small" style={{ marginBottom: 16, lineHeight: 1.5 }}>
        {status === 'denied' ? t('Camera access was denied. Allow it for openGym and try again.')
          : status === 'failed' ? t('The rep counter could not start on this phone.')
          : t('No camera available here.')}
      </div>
      <Button variant="tinted" onClick={close}>{t('Close')}</Button>
    </>
  }

  return <div className="repcam">
    <h3 style={{ marginBottom: 2 }}>{t('Count reps')}</h3>
    {title && <div className="muted small" style={{ marginBottom: 10 }}>{title}</div>}
    <div className={'repcam-wrap' + (mirrored ? ' mirror' : '')}>
      <video ref={videoRef} playsInline muted autoPlay />
      <canvas ref={canvasRef} aria-hidden="true" />
      <div className="repcam-count" aria-live="polite">{countdown > 0 ? countdown : reps}</div>
      <div className="repcam-meter" aria-hidden="true"><span style={{ height: Math.round(depth * 100) + '%' }} /></div>
      <button type="button" className="iconbtn repcam-flip" aria-label={t('Switch camera')} title={t('Switch camera')}
        onClick={() => setFacing(f => f === 'user' ? 'environment' : 'user')}><Icon name="swap" /></button>
    </div>
    <div className="muted small" style={{ textAlign: 'center', margin: '8px 0 10px', minHeight: '1.4em' }}>{hint}</div>

    <div className="row" style={{ gap: 8, justifyContent: 'center', marginBottom: 12 }}>
      <button type="button" className="iconbtn" aria-label={t('One rep less')} onClick={() => bump(-1)}><Icon name="minus" /></button>
      {running || countdown > 0
        ? <Button variant="tinted" icon="pause" onClick={pause}>{t('Pause')}</Button>
        : <Button variant="tinted" icon="play" disabled={status !== 'ready'} onClick={start}>{reps ? t('Resume') : t('Start')}</Button>}
      <Button variant="plain" onClick={reset} disabled={!reps && !running}>{t('Reset')}</Button>
      <button type="button" className="iconbtn" aria-label={t('One rep more')} onClick={() => bump(1)}><Icon name="plus" /></button>
    </div>

    <div className="small dim" style={{ marginBottom: 6 }}>{t('Joint to watch')}</div>
    <Segmented value={joint} onChange={pickJoint} options={[{ value: 'elbow', label: t('Elbow') }, { value: 'knee', label: t('Knee') }]} />
    <label className="small dim repcam-depth">
      <span>{t('Bottom of the rep: {0}°', lines.closed)}{view.angle != null && <> · {t('now {0}°', Math.round(view.angle))}</>}</span>
      <input type="range" min={CLOSED_MIN} max={Math.min(CLOSED_MAX, DEFAULT_LINES[joint].open - 15)} step={1} value={lines.closed}
        onChange={e => setClosed(Number(e.target.value))} aria-label={t('Bottom of the rep')} />
      <span className="repcam-scale"><span>{t('Deeper')}</span><span>{t('Easier to count')}</span></span>
    </label>

    <Button variant="primary" onClick={save} disabled={!reps} style={{ marginTop: 14, marginBottom: 8 }}>
      {tn('Save {0} rep', 'Save {0} reps', reps)}
    </Button>
    <Button variant="tinted" onClick={close}>{t('Cancel')}</Button>
  </div>
}
