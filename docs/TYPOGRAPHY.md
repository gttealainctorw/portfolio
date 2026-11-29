# Typography — research and system

## 1. Reference B: what the video shows

Source: TikTok `@atlasweb.pe/video/7704722280282213639` (31 s, 576 × 1024). Inspected frame by frame in the
browser (paused, seeked every ~2 s, magnified up to 7× on the lettering).

| Time | What is on screen | Typographic observation |
|---|---|---|
| 0:00–0:05 | “ANTES DE CONTRATAR”, “TU PÁGINA WEB,” over B&W 3D keycaps | Heavy uppercase grotesque, tight tracking; keycaps carry a dot-matrix pixel font (“web”, “visitas”) |
| 0:02 | Red tag “TU PRÓXIMA WEB” under a selection frame with corner handles | Uppercase monospace label inside a crimson tag; design-tool frame language |
| 0:06 | “PÁGINAS **LEGALES.**” over an engraved portrait with torn paper | One word reversed out of a crimson box; mono caption “¿QUIÉN VE TUS DATOS?” with wide tracking |
| 0:12 | “CARGUE **RÁPIDO.**”, Lighthouse rings “100”, “0,8 s” | Numerals in a geometric sans; highlight box again |
| 0:14 | “GOOGLE SEARCH CONSOLE” | Two-tone headline: first word white, rest grey |
| **0:24** | **“204 PX · FUNNEL DISPLAY 800”** label, cap-height and baseline guides around “¿por qué?” | **The video names its typeface** |
| 0:26 | Card “4 cosas que tu web debe tener.” | Same display face, lowercase, tight leading |
| 0:29–0:31 | “Atlas®” wordmark in a frame tagged “760 × 158”, mono line “WEBS · APPS · SOFTWARE · IA” | Dimension tags as a graphic device |

Anatomy checked against the label: straight-legged **R**, **G** with a flat bar and vertical spur, near-horizontal
terminals on **C** and **S**, compact bowls in **a / e / g**, open numerals. These match Funnel Display at 800.

**Identification: Funnel Display (NORD ID, Kristian Möller), weight 800.** Confidence is high because the video
prints the name and size next to the specimen. License: SIL Open Font License 1.1 (Google Fonts / Fontsource).

The monospace labels are **not** named in the video. Their wide uppercase, right-tailed `l` and double-storey `a`
are consistent with several neo-grotesque monos; the site uses **JetBrains Mono** as the closest licensed
alternative. This is a choice, not an identification.

## 2. Candidates compared

Rendered side by side (`docs/type-compare.html`, served by `npm run dev`) with the same strings as the video.

| Role | Candidate | Licence | Verdict |
|---|---|---|---|
| Display | **Funnel Display** | OFL | Chosen: it is the reference typeface; shifted stems give movement |
| Display | Inter Tight | OFL | Very clean, but neutral; loses the reference's character |
| Display | Hanken Grotesk | OFL | Already used in the robot's web app; rounder and softer than the reference |
| Display/Text | Funnel Sans | OFL | Same designers, calmer forms: chosen for body text |
| Mono | **JetBrains Mono** | OFL | Chosen: wide caps, clear numerals, tabular figures, variable weight |
| Mono | Geist Mono | OFL | Close, slightly narrower; fine alternative |
| Mono | IBM Plex Mono | OFL | Good, but static weights only (more files) |

## 3. The system

| Token | Family / weight | Size | Leading | Tracking | Use |
|---|---|---|---|---|---|
| `display` | Funnel Display 800 | clamp(3.1 → 8.4rem) | 0.90 | −0.035em | Section statements, contact |
| hero title | Funnel Display 800 | clamp(2.2 → 4.4rem) | 0.98 | −0.035em | Two-tone hero (white + grey, as in the video) |
| `h1` / `h2` | Funnel Display 800 | clamp(2.5 → 5.6rem) / (2 → 4rem) | 0.94 / 0.98 | −0.035 / −0.025em | Page and section titles |
| `h3` | Funnel Display 700 | clamp(1.35 → 2rem) | 1.08 | −0.015em | Card titles |
| body | Funnel Sans 400 | 17px | 1.6 | 0 | Reading, ≤ 66ch measure |
| lead | Funnel Sans 400 | clamp(1.12 → 1.38rem) | 1.5 | 0 | Intro paragraphs |
| label | JetBrains Mono 500 | 11.5px | 1.4 | 0.14em, UPPERCASE | Section numbers, specs, tags |
| data | JetBrains Mono, tabular | 13–15px | — | 0 | Gains, pins, measurements |

Devices taken from the reference: the **highlight box** behind one word (`.mark`), **two-tone headlines**,
**selection frames with corner handles and dimension tags** (reused on the 3D viewers as live bounding boxes in mm),
and **mono captions with wide tracking**.

## 4. Files

Self-hosted variable WOFF2 from the pinned `@fontsource` packages (`npm run fonts`), with `unicode-range` so the
Latin Extended file only downloads when needed. Spanish (á é í ó ú ñ ¿ ¡ ü) is in the base Latin subset.

| File | Size |
|---|---|
| funnel-display-latin-wght-normal.woff2 | 17.7 kB |
| funnel-display-latin-ext-wght-normal.woff2 | 9.5 kB |
| funnel-sans-latin-wght-normal.woff2 | 17.4 kB |
| funnel-sans-latin-ext-wght-normal.woff2 | 9.5 kB |
| funnel-sans-latin-wght-italic.woff2 | 19.0 kB |
| jetbrains-mono-latin-wght-normal.woff2 | 40.4 kB |
| jetbrains-mono-latin-ext-wght-normal.woff2 | 15.2 kB |

Licences are shipped next to the fonts (`public/fonts/OFL-*.txt`). The specimen page is `/typography/`.
