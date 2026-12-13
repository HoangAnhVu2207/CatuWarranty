# RoadGuard Web Design System — Master (`ui-ux-pro-max`)

## 1. Design Direction
- **Pattern:** Real-Time Operations & Civil Infrastructure Monitoring Dashboard (`shadcn dashboard-01` hierarchy)
- **Theme:** Warm Architectural Light (default) + Dark Mode toggle (`data-theme="dark"`)
- **Typography:** `Be Vietnam Pro` (UI/Headings, full Vietnamese diacritics) + `IBM Plex Mono` (tabular numerals, stationing, IDs)

## 2. Color Tokens (WCAG AA ≥ 4.5:1)
- **Primary Action:** `#c2410c` (hover `#9a3412`) with `#ffffff` ink (contrast `5.18:1` / `7.2:1`)
- **Primary Soft Tint:** `#fff7ed` with `#fed7aa` border
- **Canvas:** `#f8f5f0` / Surface: `#ffffff` / Elevated Soft: `#faf7f2`
- **Primary Ink:** `#1c1917` / Muted Ink: `#57534e` / Hairline Border: `#e7dfd5`
- **Semantic Status Tones:**
  - `ok` (Confirmed / Active): `#10b981`
  - `wait` (Pending / Warning): `#f59e0b`
  - `issue` (Overdue / Action Required): `#e11d48`

## 3. Elevation, Motion & Interaction Rules
- **Cards & Tables:** `0 1px 2px rgba(28,25,23,0.04), 0 4px 12px -4px rgba(28,25,23,0.06)`
- **Topbar:** Subtle frosted glass `rgba(255,255,255,0.9)` + `backdrop-filter: blur(10px)`
- **Transitions:** `150ms–200ms ease` on color/border/shadow only (never `scale` transforms that shift layout); respect `prefers-reduced-motion: reduce`.
- **Icons:** Lucide SVG only (zero emojis as UI icons), `cursor: pointer` on every clickable surface.
- **Navigation:** Grouped sidebar micro-sections with smooth thin scrolling (`overflow-y: auto`), active left accent indicator (`inset 3px 0 0 #c2410c`), breadcrumb `← Hồ sơ dự án` on every project-scoped view.
