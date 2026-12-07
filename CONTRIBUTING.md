# Contributing to Wand Awakening

Thanks for taking a look. This is a small, dependency-light browser game; the
most useful contributions are camera/tracking robustness, gesture recognition,
accessibility, and visual polish.

## Setup

    pnpm install
    pnpm dev

Open the URL printed by Vite (default http://127.0.0.1:5188). A camera is not
required: click "没有摄像头？用鼠标演示" to use the pointer fallback.

## Build and test

    pnpm test
    pnpm build

The test suite runs in Node and does not need a browser or camera. It covers
the 8 gesture templates, smoothing, the two-hand gate, and the current-page
assist.

## Where things live

- src/vision/ — camera input, MediaPipe hands, two-hand gate, stroke segmentation
- src/recognition/ — path smoothing, resampling, DTW matching, current-page assist
- src/fx/ — Three.js stage, 8 spell effects, procedural parchment
- src/ui/ — trail, ghost guide, spell icons
- src/main.js — game flow, HUD, settings, parchment unlock
- qa/edge-qa.mjs — optional Edge CDP screenshot / mouse-mode verification
- screenshots/ — curated images used by the README

## Style

- Plain JavaScript with JSDoc types; no framework.
- Keep new visual/audio assets procedural (Canvas, shaders, Web Audio). Do not
  add copyrighted film images, music, logos, maps, or UI art.
- Keep tracking/recognition tuning values in the named constants near the
  relevant module, with a short comment explaining the tradeoff.
- Add a Node test when changing recognition, smoothing, or gate behavior.

## Pull requests

Please describe the problem, the behavior change, and how you tested it.
For camera changes, mention the camera, lighting, and distance you used. For
visual changes, attach a screenshot or short clip.

## License and fan-project note

By contributing you agree that your code is released under the MIT license in
LICENSE. This is an unofficial, non-commercial fan project; third-party
Wizarding World names and trademarks are not covered by the MIT license.
