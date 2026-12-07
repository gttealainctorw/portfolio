# Visual references — what was studied and what was used

Both TikTok videos were opened with ordinary browser access (no download, no bypass) and inspected by pausing and
seeking the `<video>` element and magnifying frames. Neither was inaccessible.

## Reference A — `@wearebrand.io/video/7667214018985135393` (“Future of webdesign”, 12 s)

A phone recording of an iMac showing two studio websites.

| Time | Technique observed | Used here? |
|---|---|---|
| 0:00 | Extruded 3D wordmark with a triangle logo inside a dark tiled room | Not copied. The dark “lab” stage with a grid floor and rim light comes from the same idea |
| 0:01 | Project carousel on curved (bent) image planes | No: would hurt legibility of project text |
| 0:03 | Giant kinetic type with a stretched reflection (“SERV…”) | Adapted as the **manifesto**: words light up as you read, no distortion |
| 0:04 | Vertical-line wipe between sections | **Yes**: page transitions are a 12-column vertical wipe (`.curtain`) |
| 0:05–0:12 | 3D products on an arc; the selected one comes forward onto a glowing pedestal; the page colour changes to the product's identity | **Yes, as the core idea for the robots**: each robot is an object on a lit pedestal, with its own identity colour (amber for the balancing robot, from its gearboxes and rims; crimson for PerPetro, from its printed red) that recolours the page |

## Reference B — `@atlasweb.pe/video/7704722280282213639` (typography)

See `TYPOGRAPHY.md` for the frame log. Beyond the typeface, the video contributed:

- **Selection frames with corner handles and dimension tags** (“760 × 158”) → live bounding-box frames on every 3D
  viewer, labelled with the model's real size in millimetres, and on the robot cards.
- **Highlight box behind one word** → `.mark` (crimson on the home page, the robot's identity colour on its page).
- **Two-tone headlines** (white + grey).
- **Monochrome 3D renders + a single signal colour** → the overall dark palette with one accent per context.

## Original reference images (supplied in chat)

1. **Two dot-matrix hands reaching toward a luminous object** (Creation-of-Adam composition): kept as the mandatory
   hero concept, rebuilt from scratch. The hands are procedural 3D models (a mechanical one and a human one)
   rendered live into a tiny buffer and redrawn as halftone particles, so they shade, breathe, react to the cursor,
   assemble on load and dissolve on scroll. The luminous object is a three-ring **gimbal**, a reference to the
   IMU both robots depend on, instead of the reference's glyph. Copy is original.
2. **Dark SEO landing page** (glass cards, pricing, FAQ): used for spacing rhythm, card density and the dark
   surface palette only.

## Rejected on purpose

- Endless scroll-jacking or pinned sections that hide navigation: the site keeps a fixed nav, an in-hero quick
  index (Robots · Control · Work · Documents · Contact) and normal scrolling.
- Decorative 3D with no content behind it: every 3D element is either a real CAD model, the simulation, or the
  hero concept.

## Redesign (December 2026): what high-end 3D sites do, and what was adopted

Sources studied: Awwwards Three.js listings; Utsubo, *8 Best Three.js Websites of 2026*; Codrops, *Surface Sampling
in Three.js* (MeshSurfaceSampler) and the GSAP free-plugins demos; the pmndrs `postprocessing` and N8AO READMEs.

| Technique seen on studio sites | Adopted here |
|---|---|
| One persistent WebGL world; scroll moves the camera through depth, each section is a beat (entrance, hold, exit) | `src/js/world/world.js`: hero → morph → robot 01 → robot 02 → ternary network → exit, driven by ScrollTrigger progress with inertial camera damping |
| Particles that disperse and re-form into objects | 44k points (20k on phones) sampled with MeshSurfaceSampler from the hands and from both CAD models; one shader morphs between pairs with a staggered swirl |
| A single physically lit hero object | Robots rendered with MeshPhysicalMaterial (clearcoat on PLA) in a code-built studio environment (soft boxes, strip lights), plus soft contact shadows |
| Cinematic post-processing | pmndrs `postprocessing` 6.39.6: mipmap bloom, AgX tone mapping, vignette, film grain, SMAA |
| Object "appears" with a meaningful effect | A layer-by-layer print reveal: points above the layer, solid CAD below, a glowing band at the layer (PerPetro is printed in PLA, so the reveal mirrors how it was made) |
| Editorial typography, few UI chrome elements | Huge Funnel Display with weight contrast (500/300), hairlines instead of cards, an index list for projects, mono only for metadata |
| Line-by-line text reveals | GSAP SplitText (free since 3.13) with masked lines |
| Preloader, custom cursor, page transitions | Real-progress preloader (models, sampling, shader compile), dot-and-ring cursor for mouse users, vertical-blind page transition |
| HTML first, 3D deferred | All content is HTML; the 3D world loads after first paint and falls back to a normal page without WebGL |

Rejected: N8AO ambient occlusion (about 121 kB gzip for a small gain once contact shadows were in place); WebGPU/TSL
(not needed for this scene size; WebGL2 keeps the widest support).
