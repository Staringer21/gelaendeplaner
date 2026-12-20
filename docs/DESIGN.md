# Geländeplaner – Design Guide "Nachtschicht"

This file is the binding design spec for the Geländeplaner UI. Read it before
changing or adding any UI. `design-tokens.css` is the single source of truth for
values; `reference/app-shell.html` shows the target layout as plain HTML.

> Added to the repo's `CLAUDE.md` (done):
>
> ```
> ## UI / Design
> All UI work follows docs/DESIGN.md (design system "Nachtschicht").
> Use only tokens and component classes from src/styles/design-tokens.css.
> No hard-coded colors, font sizes, radii or spacing. UI copy stays German.
> Open docs/reference/app-shell.html to see the target layout.
> ```

---

## 1. Principles

1. **The map is the hero.** Chrome is dark, flat and quiet so the aerial image
   and planned objects stand out.
2. **One accent.** Amber (`--accent`) means *action or selection*. Nothing else
   is amber, except the power network on the map and warnings.
3. **Flat, no shadows.** Layers separate through surface color + a 1px
   `--border`. No gradients, no glassmorphism, no drop shadows.
4. **Numbers are first-class.** Dimensions, areas, amperes and coordinates use
   `--font-display` (metrics) or tabular numbers (`.num`).
5. **German UI copy, English code.** Labels, tooltips and messages in German;
   identifiers, comments and commit messages in English.

## 2. Layout

```
┌──────┬──────────────────────────────────────────────────────────────┐
│      │ Header (56px): project name ▾ · undo/redo · save status ·     │
│ Rail │ Datei · Auswertungen · [Anmelden]                             │
│ 72px ├────────────┬──────────────────────────────┬──────────────────┤
│      │ Library    │ Map (OpenLayers)             │ Inspector        │
│ Zelte│ 268px      │  scale/coords chip  top-left │ 296px            │
│Bühnen│ section    │                              │ selected object  │
│Bauten│ title,     │                              │ metrics 2×2      │
│ Zaun │ search,    │                  zoom ± ─────│ Prüfliste        │
│Strom │ tile grid; │   ┌ Werkzeugleiste ┐  bottom │ project meta     │
│Wasser│ layers at  │   └────────────────┘  right  │ (bottom)         │
│Setup │ bottom     │      bottom-center           │                  │
└──────┴────────────┴──────────────────────────────┴──────────────────┘
```

| Region | Spec | Current class → change |
|---|---|---|
| Rail | `.rail`, `--rail-w` 72px, `--bg-rail`. Logo tile (36px, accent) on top; one `.rail__item` per category (icon 20px + 10px caption); "Setup" (Einstellungen) pinned to the bottom. Active item: `aria-current="page"`. | `.tabs`/`.tab` in `.sidebar--left` → move into the rail |
| Header | `.header`, 56px. Left: small "Geländeplaner" (12px muted) above project name (15px display, 600) + chevron button for "Projekte". Then divider + undo/redo ghost icon buttons. Right: save status (12px muted), `Datei` (secondary, opens menu with "Als Datei sichern" / "Aus Datei laden"), `Auswertungen` (secondary), `Anmelden` (primary). | `.header`, `.app-title`, `.project-name`, `.save-status`, `.account-button` |
| Library | `.panel.panel--left`. Section title (`.h-section`) + count, search `.input`, `.tile-grid` of templates, dashed "Neue Vorlage" tile last. Layers block pinned to bottom, above a divider: base map as `.pill-group`, overlays as `.tag` toggles. | `.catalog`, `.catalog-list`, `.catalog-entry` → `.tile` |
| Map | `--map-bg` behind tiles. Floating controls sit `--map-inset` (16px) from the edges, all `.map-overlay`: scale + coordinates chip top-left, zoom bottom-right, **Werkzeugleiste bottom-center**. | `.map-buttons` → `.toolbar`; `.statusbar` → removed, its content moves to the chip + tooltips |
| Inspector | `.panel.panel--right`. `.label` "AUSGEWÄHLT", `.h-title` object name, muted type line ("Zelt 4 × 8 · 32 m²"), `.metric-grid`, then "Prüfliste" with `.alert`s; project meta (Koordinaten, Objekte, Format) pinned to the bottom as a 2-col grid. With nothing selected: show project meta + hint text. | `.sidebar--right`, `.props` |

### Werkzeugleiste (bottom-center)

Order: **Auswahl · Mehrfach · Messen** | separator | **Vor Ort · Startansicht · Als Bild**.
Left group = modes (exactly one `aria-pressed="true"`, filled amber). Right group =
one-shot actions (never pressed). Icons 16px + label. "Als Startansicht setzen"
lives in the Startansicht button's menu or context menu, not as its own button.
Keyboard shortcuts: V = Auswahl, M = Mehrfach, D = Messen (show in `title`).

### Responsive

- **≥ 1280px:** full layout as above.
- **1024–1279px:** inspector becomes an overlay drawer from the right (opens on
  selection, close button top-right); library stays.
- **< 1024px / "Vor-Ort-Ansicht" (tablet):** library collapses; tapping a rail item
  opens it as an overlay panel. Toolbar stays bottom-center; buttons min 44×44px,
  labels may hide below 600px (keep `aria-label`).

## 3. Tokens (summary – values live in `design-tokens.css`)

| Group | Tokens |
|---|---|
| Surfaces | `--bg-rail` #0D0C0B · `--bg-app` #121110 · `--surface` #1B1A18 · `--surface-hover` #24221F · `--border` #2C2A26 · `--border-strong` #4A463F |
| Text | `--text` #EDE9E3 · `--text-secondary` #CFC9BF · `--text-muted` #A39E95 · `--text-disabled` #6E6A63 |
| Accent | `--accent` #F2A93B · `--accent-hover` · `--accent-on` · `--accent-soft` / `-border` / `-text` |
| Semantic | `--success` #8CC98A · `--danger` #EF7A64 (+ `-soft` variants). Warnings = accent-soft. |
| Map | `--map-tent` · `--map-selected` · `--map-stellplatz` · `--map-buehne` · `--map-sonderbau` · `--map-strom` · `--map-wasser` · `--map-zaun` · `--map-area` |
| Type | `--font-ui` Inter · `--font-display` Space Grotesk · sizes 11/12/13/18/20 |
| Spacing | 4px grid: `--sp-1`…`--sp-8` (4, 8, 12, 16, 20, 24, 32) |
| Radii | `--r-tag` 6 · `--r-control` 8 · `--r-tile` 10 · `--r-bar` 12 · `--r-pill` |

**Type roles:** title 20/600 display · section 18/600 display · metric 18/500
display tabular · body 13/400 · small 12 · label 11/500 uppercase +.04em muted ·
rail caption 10.

## 4. Components

| Component | Class | Use | States |
|---|---|---|---|
| Button primary | `.btn.btn--primary` | max. one per view region (Anmelden, Speichern in dialogs) | hover `--accent-hover`, disabled |
| Button secondary | `.btn` | normal actions | hover `--surface-hover` |
| Button ghost | `.btn.btn--ghost` | low-emphasis, icon buttons in header | hover |
| Button danger | `.btn.btn--danger` | destructive confirm only (inside dialogs) | – |
| Icon button | `.btn.btn--icon` (+ ghost) | always with `aria-label` | – |
| Input | `.field` > `.input` | every text/number field, label above | focus: amber border + 3px `--focus-ring` |
| Pill group | `.pill-group` > `.pill` | pick exactly one (Luftbild / OSM / Ohne) | `aria-checked="true"` → inverted (light fill) |
| Tag | `.tag` | on/off toggles (map layers) | `aria-pressed="true"` → accent-soft |
| Tile | `.tile-grid` > `.tile` | catalog templates; `.tile__shape` drawn to the template's aspect ratio (max 44×28px) | hover border-strong; `aria-pressed="true"` = armed for placing |
| Metric | `.metric-grid` > `.metric` | numeric properties in inspector | editable metric: click turns it into `.input` |
| Alert | `.alert--ok` / `--warn` / `--error` | Prüfliste entries; one sentence, names the object | – |
| Rail item | `.rail__item` | categories | `aria-current="page"` |
| Toolbar | `.toolbar` > `.toolbar__btn`, `.toolbar__sep` | map tools | `aria-pressed` for modes |
| Map overlay | `.map-overlay` | any floating chip/panel on the map | – |

Dialogs/menus (Projekte, Datei, Auswertungen, Neu …): `--surface` background,
1px `--border`, `--r-tile` radius, 16–20px padding, title `.h-section`,
buttons right-aligned (secondary left of primary). Backdrop `rgba(13,12,11,.7)`.

Icons: **Lucide** (`lucide` or `lucide-react`), stroke 1.8, 16px inline,
20px in the rail. No emoji, no filled icon sets.

## 5. Map styling (OpenLayers)

Read map colors from CSS once at startup so the map follows the tokens:

```js
// src/map/theme.js
const css = getComputedStyle(document.documentElement);
const v = (name) => css.getPropertyValue(name).trim();

export const mapTheme = {
  tent:       { stroke: v('--map-tent'),       width: 1.5, fill: null },
  selected:   { stroke: v('--map-selected'),   width: 2,   fill: hexA(v('--map-selected'), 0.25) },
  stellplatz: { stroke: v('--map-stellplatz'), width: 1.5, fill: null },
  buehne:     { stroke: v('--map-buehne'),     width: 1.5, fill: hexA(v('--map-buehne'), 0.12) },
  sonderbau:  { stroke: v('--map-sonderbau'),  width: 1.5, fill: null },
  strom:      { stroke: v('--map-strom'),  width: 2,   lineDash: [6, 5] },
  wasser:     { stroke: v('--map-wasser'), width: 2,   lineDash: [2, 4] },
  zaun:       { stroke: v('--map-zaun'),   width: 1.5, lineDash: [2, 4] },
  label:      { font: '500 12px Inter, sans-serif', fill: v('--text'), halo: v('--bg-app') },
};
```

- Objects are **outlines**, not filled blocks; only the selection and stages get a fill.
- Selection = amber outline 2px + 25% fill + small square handles in `--accent`.
- Labels: Inter 12/500, `--text` with a 3px `--bg-app` halo.
- With base map "Ohne", the map background is `--map-bg`.
- OSM base map: apply `filter: grayscale(1) invert(1) brightness(.85) contrast(.9)`
  to the OSM tile layer's canvas only, so it blends into the dark UI.
- OL default controls are restyled in `design-tokens.css` (`.ol-zoom`, `.ol-attribution`, `.ol-scale-line`).

## 6. Accessibility (must hold for every change)

- Text contrast ≥ 4.5:1 – all text tokens pass on `--surface` and `--bg-app`. Never put `--text-muted` on `--surface-hover` for body text.
- Real `<button>`, `<a>`, `<input>` + `<label>`; no click handlers on `div`.
- Icon-only buttons need `aria-label`; toggles use `aria-pressed`; mode toolbar is a `<nav aria-label="Werkzeuge">`.
- Visible focus: the global `:focus-visible` amber outline must never be removed.
- Touch targets ≥ 44px in the tablet / Vor-Ort view.
- Respect `prefers-reduced-motion` (handled via `--dur`).

## 7. Do / Don't

**Do:** use tokens and component classes · keep panels flat · one primary button per
region · German, short labels ("Als Bild", not "Sichtbaren Kartenausschnitt als PNG speichern") –
put long explanations behind the „Info“ button (`InfoHint`, `.info-hint`) or in `title` tooltips · align everything to the 4px grid.

**Don't:** hard-code hex values or px sizes in components · add new accent colors ·
add shadows, gradients or blur · use amber for decoration · use emoji · introduce
new font families · put a status bar back under the map.

## 8. Migration plan (do in this order, one commit per step)

1. **Tokens.** Add `src/styles/design-tokens.css`, import it first in `main.jsx`/`main.tsx`.
   The legacy aliases (`--bg`, `--panel`, `--muted`, `--error`, …) keep the old CSS working.
   ✅ App runs, now dark, nothing broken.
2. **Replace hard-coded values** in the existing CSS with tokens. Then delete the old `:root` block.
   ✅ `grep -E "#[0-9a-fA-F]{3,6}" src --include=*.css` finds hex values only in `design-tokens.css`.
3. **Rail.** Move the category tabs out of `.sidebar--left` into a new `Rail` component.
4. **Library.** Replace `.catalog-entry` list items with `.tile`s; add search; move layer controls (pills + tags) to the bottom of the library.
5. **Header.** Project name as title + chevron, merge "Als Datei sichern"/"Aus Datei laden" into a `Datei` menu, primary `Anmelden`.
6. **Werkzeugleiste.** Replace `.map-buttons` with the bottom-center `.toolbar` (modes + actions as in §2). Move zoom to bottom-right, scale/coordinates chip to top-left. Remove `.statusbar`; its hint text becomes toolbar tooltips.
7. **Inspector.** Selected object header, `.metric-grid`, Prüfliste as `.alert`s, project meta at the bottom.
8. **Map theme.** Add `src/map/theme.ts` (§5) and use it in all OL style functions.
9. **Responsive + Vor-Ort view** per §2.
10. **Cleanup.** Remove legacy aliases from `design-tokens.css` once unused.

After each step: run the app, compare against `reference/app-shell.html`, check keyboard focus.

## 9. Checklist for every new feature

- [ ] Uses only tokens and existing component classes (new class only if no existing one fits – then add it to `design-tokens.css` and §4 of this file).
- [ ] Fits an existing region (rail, library, inspector, toolbar, dialog). No new floating UI without reason.
- [ ] New map object type gets a `--map-*` token + entry in `mapTheme`.
- [ ] German copy, short; long text behind the „Info“ button or in a tooltip.
- [ ] Keyboard + screen-reader check (§6), works at 1024px and in the tablet view.

## 10. Decisions made while implementing (December 2026)

These refine or deviate from the sections above; they were agreed during the migration.

- **Fonts are self-hosted** via `@fontsource/inter` and `@fontsource/space-grotesk`
  (imported in `src/main.tsx`), no Google Fonts request. The app works offline.
- **Map colours ("Mischform").** Outlines, light fills and amber selection as in §5, but
  stands keep their own (user-chosen) colour as outline + light fill, and cables keep
  their utilisation colour (green/amber/red). Power is dashed `[6, 5]`, water `[2, 4]`.
  Fences are drawn **solid** in `--map-zaun`, because dashed fence segments already mark
  movable elements. Stand/template colours are project data, not tokens.
- **`mapTheme()`** in `src/map/theme.ts` is a function that reads the CSS variables
  lazily (CSS must load before the map modules; `main.tsx` imports styles first).
  Extra map tokens: `--map-label-halo`, `--map-path`, `--map-snap`, `--map-location`,
  `--map-item-*`, `--map-north`, and `--backdrop` for dialogs.
- **Tool hint chip.** The status bar's hint text did not fit into tooltips alone: it is a
  `.map-overlay.map-hint` chip above the toolbar, shown only when the active tool has
  something to say. Scale + coordinate are a chip top-left.
- **Messen** is a real tool (`src/map/tools/MeasureTool.ts`): click points, live segment
  lengths and total, Shift snaps to 15°, Enter/double click finishes, Esc clears. Nothing
  is stored.
- **Vor Ort** appears in the toolbar only on touch devices (PLAN: the field view is for
  tablets). The Startansicht button carries a small menu with "Als Startansicht setzen".
- **Rail** is a `role="tablist"`; the active item uses `aria-selected="true"` (styled
  like `aria-current`), because the rail controls the library panel.
- **Notices** (file loaded, errors) are a one-line bar in the layout flow under the
  header, not a floating overlay, so they never cover controls.
- **Extra component classes:** `.alert--info`; `.info-hint` (ghost button „Info“ with the
  info icon that folds out a `.hint` text, component `InfoHint`); the toolbar turns icon-only
  via a container query when the map is ≤ 700 px wide.
- **Responsive:** inspector drawer (`.inspector--main.is-open`) below 1280 px, library
  overlay (`.library--main.is-open`, opened from the rail) below 1024 px. The stand editor
  keeps both panels. Touch targets ≥ 44 px under `(pointer: coarse)`.
- **Pläne (stage 11):** an eighth rail item "Pläne" (FileText icon) above Setup. Its library
  panel lists the plan sheets (`.plans__sheet`, pressed = open sheet) with the sheet form below.
  The `.plans*` classes live in `src/ui/styles.css` and only use tokens. On the map, the open
  sheet's frame is drawn in `--map-selected`, other sheets dashed in `--text-muted`.
- **Kataster** is a fourth background pill; the cadastre tiles get a CSS filter
  (`.kataster-layer`) so the black parcel lines turn light on the dark map.
- **Printed plans are not UI:** the PDF uses its own print palette (white paper, red fences,
  orange stages) from docs/Genehmigungsplan.md, defined once in `src/io/export/permitPdf.ts`.
- **Sicherheit (stage 12):** a rail item "Sicherheit" (ShieldAlert icon) before "Pläne". New
  map tokens: `--map-rettungsweg` (escape routes, exits, rescue signs), `--map-sign-fire`,
  `--map-sign-info`, `--map-sign-hazard`. Fire lanes use `--danger`, no-parking zones
  `--accent`, visitor areas `--text-muted`. Signs are small plates with a short code
  (`.sign--fire|rescue|info|hazard` in the panel, the same shapes on the map); escape routes are
  a translucent green band with arrows in escape direction. The PDF keeps its own print colours
  (safety green, sign red/blue/yellow, hatched fire lanes).
