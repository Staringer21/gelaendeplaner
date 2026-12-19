# Festival-Geländeplaner

Web app for planning a festival site on an aerial map: tents/stands, pitches, stages,
special structures, power and water networks, construction fences. Full spec: `docs/PLAN.md`.
Decisions are recorded in the spec, including the answered questions at its end
(answers follow "->"). If the spec and code disagree, ask before changing either.

## Stack
- TypeScript, Vite, React
- OpenLayers, view projection EPSG:25832 (metres), proj4 for registration
- JSTS for planar geometry (do NOT use Turf.js: it assumes WGS84)
- Zustand + Immer (undo/redo via patches)
- Supabase (auth, Postgres, RLS, Realtime) from stage 4 on
- jsPDF for the permit plan PDFs (stage 11), loaded only when exporting
- Hosting: GitHub Pages via GitHub Actions
- Tests: Vitest (domain), Playwright (flows)

## Conventions
- Code, identifiers, comments and docstrings in English; UI texts in German.
- `src/domain` is pure TypeScript: no OpenLayers, no React, no Supabase imports.
  All business rules (snapping, stand grouping, networks, fence counting, validation,
  reports) live there and get unit tests.
- Store only source data in the project document; derive polygons, lengths, loads,
  feet/weights/clamps on demand.
- Every project document carries `schemaVersion`; any model change adds a migration.
- Map tools are small state machines that translate pointer events into store commands.
- Tolerances (touch 0.02 m, snap radius 12 px, angle snap 8°) live in one config module.

## UI / Design
All UI work follows docs/DESIGN.md (design system "Nachtschicht").
Use only tokens and component classes from src/styles/design-tokens.css.
No hard-coded colors, font sizes, radii or spacing. UI copy stays German.
Open docs/reference/app-shell.html to see the target layout.

## Working mode
- Implement one stage from "Etappenplan" at a time; do not start the next stage unasked.
- At the start of a stage, list the concrete tasks and confirm open points with me.
- Finish a stage with: tests green, `npm run build` passes, short summary of what changed.

## Commands
- `npm run dev` – dev server
- `npm run test` – Vitest
- `npm run build` – production build
