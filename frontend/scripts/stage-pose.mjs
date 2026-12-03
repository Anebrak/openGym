#!/usr/bin/env node
/* Copies the MediaPipe Pose runtime and models (npm @mediapipe/pose, Apache-2.0) into
 * public/mediapipe/pose/, where the camera rep counter (components/RepCam.jsx) loads them from
 * the app itself. Nothing is fetched from a CDN at run time, so counting works offline and no
 * frame leaves the phone. The files are build output: public/mediapipe/ is git-ignored.
 *
 * Only the lite and full models go in (the heavy one is 26 MB and too slow on a phone).
 *
 * Usage: node scripts/stage-pose.mjs   (run by npm run dev, build and build:mobile) */
import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const from = join(root, 'node_modules', '@mediapipe', 'pose')
const to = join(root, 'public', 'mediapipe', 'pose')

export const POSE_FILES = [
  'pose.js',
  'pose_web.binarypb',
  'pose_solution_packed_assets_loader.js',
  'pose_solution_packed_assets.data',
  'pose_solution_simd_wasm_bin.js',
  'pose_solution_simd_wasm_bin.wasm',
  'pose_solution_wasm_bin.js',
  'pose_solution_wasm_bin.wasm',
  'pose_landmark_lite.tflite',
  'pose_landmark_full.tflite',
]

if (!existsSync(from)) {
  console.error('✗ @mediapipe/pose is not installed. Run npm install in frontend/.')
  process.exit(1)
}
mkdirSync(to, { recursive: true })
let copied = 0
for (const f of POSE_FILES) {
  const src = join(from, f), dst = join(to, f)
  if (!existsSync(src)) { console.error('✗ missing ' + src); process.exit(1) }
  if (existsSync(dst) && statSync(dst).size === statSync(src).size) continue
  copyFileSync(src, dst)
  copied++
}
console.log(`Pose files ready in public/mediapipe/pose (${copied} copied).`)
