# alain.lab — engineering portfolio

A bilingual (EN/ES) portfolio presented as an engineering lab: a particle-hands hero, two robots you can inspect
in 3D from their original CAD files, the ternary digit recognizer drawn from its real weights, a live port of the balancing robot's MATLAB controller, and case studies
written only from what the repositories document.

```
npm install
npm run dev        # http://localhost:5173  (append ?motion=1 to force animations on a reduce-motion machine)
npm run build      # static site in dist/
npm run preview    # serve dist/
```

Deploy `dist/` to any static host. For GitHub Pages as a **user site** (`gttealainctorw.github.io`) the default base
`/` works. For a **project site**, build with `BASE=/<repo>/ npm run build`.

## Pages
| Path | What |
|---|---|
| `/` | A single 3D world under the scroll: particle hands and a gimbal, which dissolve and re-form as the balancing robot, which prints itself layer by layer, explodes with callouts, then becomes PerPetro, which walks with its firmware keyframes, then becomes the Ternary Digit Recognizer: two real camera frames go through its real weights (input, 256 ternary neurons, 10 scores). Then the control lab (live simulation), work index, documents, about, contact |
| `/robots/balance/` | Self-balancing robot: 10 chapters, 3D twin with simulated push, gain-tuning simulation lab |
| `/robots/perpetro/` | PerPetro XIAO: 10 chapters, 3D model that plays the six firmware routines, latency and recognition results |
| `/typography/` | Type specimen and the evidence behind the typeface |

## Things to fill in
- `src/js/site.config.js` — email, LinkedIn, CV. Left empty on purpose; nothing personal is published by default.

## Structure
```
index.html, robots/*/index.html, typography/index.html
src/styles/     tokens.css (fonts, colours, type scale), base.css, main.css, project.css, viewer.css
src/js/core/    language, navigation, Lenis + GSAP scroll, reveals, page transitions
src/js/world/   world.js (renderer, post-processing, camera choreography), particles.js (morphing points),
                handShapes.js / sample.js (surface sampling), robots.js (print reveal, explode, poses), studio.js (environment, contact shadows),
                network.js (the ternary network scene, from public/data/ternary.json)
src/js/hero/    hands.js (procedural hand rigs), gimbal.js
src/js/ui/      cursor.js
src/js/viewer/  viewer.js (three.js engineering viewer), configs.js (per-robot identity, callouts, routines)
src/js/sim/     balance-sim.js (port of the MATLAB model + firmware controller), sim-view.js (scope + side view)
public/models/  optimised GLB + licence; public/fonts/ WOFF2 + OFL; public/img/ posters and figures
public/data/    ternary.json: two camera frames run through the recognizer's model (see tools/export_ternary.mjs)
models-src/     original STL files, untouched
tools/          stl_to_gltf.py, optimize_models.mjs, inspect_stl.py, find_openings.py, prepare_images.py,
                copy_fonts.mjs, test_sim.mjs, export_ternary.mjs, capture.html and og.html (+ vite-plugin-capture.js, dev only), vendor/build_twin.py
docs/           TYPOGRAPHY.md, REFERENCES.md, 3D-PIPELINE.md, stl-inspection.json, type-compare.html
```

## Stack and why
- **Vite 8** multi-page build, vanilla ES modules. No framework: the site is content first.
- **three.js 0.187** for the world and viewers (one lazy chunk), **pmndrs postprocessing 6.39** (bloom, AgX, vignette,
  grain, SMAA), **GSAP 3.15 + ScrollTrigger + SplitText** for scroll-linked motion and text reveals, **Lenis 1.3** for
  smooth wheel scrolling (disabled with reduced motion).
- **glTF-Transform + meshoptimizer** for model delivery. Python stdlib for STL parsing and assembly.
- Fonts: **Funnel Display / Funnel Sans** (identified in the reference video) and **JetBrains Mono**, all OFL.

## Validation done
- `node tools/test_sim.mjs`: the JS port reproduces the MATLAB README's stated results (≈ 0.14 m/s at 60 %
  joystick; push recovery < 4.5°, measured 2.39°), and falls without the speed loop, as the README explains.
- `node tools/export_ternary.mjs <dir>` runs the recognizer's own bit-exact `digits.js` and `model.json`
  (github.com/gttealainctorw/ternary-digit-recognizer, `docs/demo/`) on two of its real camera frames: it predicts
  4 (margin 3 749) and 8 (margin 3 344), the labels of both frames. The scene draws those exact values.
- Checked in the browser at 1440×900 and 375×812: layout without horizontal overflow, both viewers, explode,
  callouts, poses, simulated push, language switch, reduced-motion paths.
- `npm run build` passes. Initial JS on the home page ≈ 53 kB gzip; three.js ≈ 147 kB gzip loaded lazily.

## Acceptance criteria (addendum §7)
| Criterion | Status |
|---|---|
| Both TikTok references studied | Done; both were accessible. Frame logs in `docs/TYPOGRAPHY.md` and `docs/REFERENCES.md` |
| Typography from reference B, documented | Done. Funnel Display is named on screen in the video (0:24); mono is a documented alternative |
| Works in English and Spanish | Done. One source, two languages, per-visitor choice remembered |
| Animated hands remain the hero | Done. Procedural 3D hands as halftone particles; assemble, breathe, react to the cursor, dissolve on scroll |
| Inverted-pendulum STL located and integrated | Done. Decks from `self-balancing-robot-pid` (third-party MIT, see 3D-PIPELINE §1); assembled with the project's own twin builder |
| PerPetro STL located and integrated | Done. All six files; three missing legs placed from measured servo slots |
| Original geometry retained | Done. No decimation, no edits; stand-ins labelled and toggleable |
| Interactive viewer for each robot | Done |
| Professional project presentations | Done. Ten chapters each, as specified |
| Additional meaningful 3D | Done. Hero hands + gimbal, live twin driven by the controller model, firmware routines on PerPetro |
| Smooth, controlled scroll and transitions | Done. Lenis, scroll-scrubbed hero dissolve and manifesto, vertical-wipe page transitions; navigation always visible |
| 3D assets optimised | Done. 132 kB and 96 kB meshopt GLBs, 25–35 kB posters |
| Mobile alternatives | Done. Portrait hero layout, lower DPR, no dust particles, pan-y touch, posters before 3D |
| Accessible, performant, easy to navigate | Mostly. Semantic HTML, skip link, focus styles, reduced-motion paths. Not yet audited with a screen reader or Lighthouse |
| No private files or unauthorised assets | Done. Public repos only; licences shipped; no personal contact data published |

## Multi-agent roles (addendum §5)
The research ran as parallel agents: one wrote verified dossiers of both robots (every claim cited to a
file, page or line), one verified the other repositories. Those working notes are kept out of this repository. Typography research (Agent 7), 3D
engineering visualisation (Agent 8) and the creative web experience (Agent 9) were done in the main session so
their decisions could share one design system.

## Assumption
No “original portfolio project” or earlier master prompt could be found (no portfolio repo, local folder or
previous session), so the site was built fresh from the addendum and the two reference images, as agreed.
