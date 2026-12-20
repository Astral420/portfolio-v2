# Adding Diagrams to Project Case Studies

This guide covers how to author, theme, scale, and register architecture or sequence diagrams for projects in this portfolio.

## Why Inline React SVGs (Not Raw draw.io Exports)

Do **not** embed raw exported SVGs from draw.io / diagrams.net via `<img>`, `next/image`, or `dangerouslySetInnerHTML`:

1. **Broken theming:** External SVGs loaded inside `<img>` cannot read the page's CSS custom properties (`var(--surface-card)`, `var(--accent)`, etc.), so toggling light/dark mode leaves them mismatched.
2. **Hardcoded colors:** draw.io exports bake light fills (`#F7F8FA`, `#EEF4FF`) and `light-dark(...)` CSS rules directly onto nodes.
3. **Broken scaling & bloat:** draw.io exports wrap text in `<foreignObject>` HTML divs, embed `<mxfile>` XML metadata, and append base64 PNG fallbacks (hundreds of KB each). Those scale inconsistently across browsers and zoom levels.
4. **Bundle safety:** Keeping diagrams as pure React SVG components in `frontend/src/components/diagrams.tsx` lets both server components (case studies) and client components (home bento collage cards) share the exact same diagram without `node:fs`.

## Where Diagrams Live

All theme-aware diagrams live in:

- [diagrams.tsx](file:///Volumes/Storage/DevShit/portfolio-v2/frontend/src/components/diagrams.tsx)

There are three registries in `diagrams.tsx`:

| Registry | Purpose | Where it renders |
| --- | --- | --- |
| `DIAGRAM_MAP` | Architecture flow diagram shown under a project's `architecture-decisions` section | Case study page (`/projects/[slug]`) |
| `HERO_DIAGRAM_MAP` | Hero visual for diagram-first projects (replaces a screenshot) | Home bento collage, `/projects`, `/about`, and case study hero |
| `ILLUSTRATION_DIAGRAM_MAP` | Additional inline diagrams attached to any specific case study section via `section.illustration` | Case study page (`/projects/[slug]`) |

## Theme Tokens

Always use the shared `v` token map in `diagrams.tsx` rather than hardcoded hex colors:

| Token | CSS Variable | Intended Use |
| --- | --- | --- |
| `v.box` | `var(--surface-card)` | Standard node fill |
| `v.boxStroke` | `var(--surface-border-hover)` | Standard node border |
| `v.zoneBg` | `var(--surface-muted)` | Dashed zone / frame fill |
| `v.zoneStroke` | `var(--stroke-edge)` | Zone border, lifeline, frame divider |
| `v.text` | `var(--text-primary)` | Primary node labels & message text |
| `v.secondary` | `var(--text-secondary)` | Subtitles & edge labels (better contrast than `faint`) |
| `v.muted` | `var(--text-muted)` | Zone headers & alt-branch conditions |
| `v.accent` | `var(--accent)` | Highlighted node border/fill (at `0.14` opacity) & primary arrows |
| `v.accentText` | `var(--accent-strong)` | Highlighted node/arrow text (strong contrast in both light & dark modes) |
| `v.arrow` | `var(--text-muted)` | Default connector stroke & arrowhead |
| `v.labelBg` | `var(--surface-card)` | Pill background behind labels crossing dashed lines |

> **Contrast tip:** Use `v.accentText` (`--accent-strong`) instead of `v.accent` for text, and `v.secondary` instead of `v.faint` for subtitles so labels remain readable in both light mode (`#f6f4ec` linen) and dark mode (`#171718` charcoal).

## Shared Primitives

Reuse the helpers already defined in `diagrams.tsx`:

- **Architecture / flow diagrams:** `Zone`, `Box`, `ArrowH`, `ArrowV`, `BiArrowH`, `EdgeLabel`
- **Sequence diagrams:** `SeqFrame`, `SeqMsg`, `SeqSelfMsg` (plus `Box` for participant headers)

Keep `<svg>` attributes consistent:

```tsx
<svg
  viewBox="0 0 680 184"
  className="w-full h-auto"
  role="img"
  aria-label="Short, descriptive diagram title"
>
```

### Sizing & Scaling Guidelines

- **Never** set fixed `width="...px"` or `height="...px"` attributes on `<svg>`. Always rely on `viewBox` + `className="w-full h-auto"`.
- Keep architecture diagrams near **`680–940` wide** in `viewBox` units so text sizes (`9.5`–`12`) render cleanly 1:1 with the `760px` case study reading column.
- Aim for a reasonable aspect ratio:
  - Flow / hero diagrams: **`~1.8:1` to `3.7:1`** (fits nicely inside `16:10` preview cards on Home, `/projects`, and `/about`).
  - Vertical sequence diagrams: tighten row spacing so height stays close to width (around **`0.8:1` to `1:1.25`**) instead of towering above the viewport.
- Leave extra horizontal room for arrow labels and wrap them in `<EdgeLabel>` pills when crossing dashed borders or lifelines so lines never strike through text.

## Step-by-Step: Adding a New Diagram

### 1. Build the React SVG component

If you drafted the diagram in draw.io, Mermaid, or Excalidraw, extract only the **nodes, zones, edges, and labels**, then rebuild it with the primitives in `frontend/src/components/diagrams.tsx`:

```tsx
export function MyProjectDiagram() {
  return (
    <svg
      viewBox="0 0 680 184"
      className="w-full h-auto"
      role="img"
      aria-label="MyProject architecture diagram"
    >
      <Zone x={6} y={10} w={204} h={164} label="CLIENT" />
      <Box x={22} y={38} w={172} h={46} label="Web App" sub="Next.js" />
      {/* ... */}
    </svg>
  );
}
```

### 2. Register it in `diagrams.tsx`

Choose the registry matching where the diagram should appear:

- **Under `Architecture decisions`:** add `[slug]: MyProjectDiagram` to `DIAGRAM_MAP`, and set `hasDiagram: true` on the project in `frontend/src/lib/projects.ts`.
- **As the project's hero/card preview:** add `[slug]: { full: MyProjectDiagram, compact: MyProjectCompactDiagram }` to `HERO_DIAGRAM_MAP`. `ProjectMock` (`frontend/src/components/mocks.tsx`) renders `compact` inside the Home bento collage tile (avoiding tiny shrunk strips for wide landscape diagrams) and `full` everywhere else (`/projects`, `/about`, and the case study hero). `compact` is optional—omit it if `full` already fits nicely inside small square/portrait cards.
- **Inline inside a specific section:** add `myDiagramKey: MyProjectDiagram` to `ILLUSTRATION_DIAGRAM_MAP`, then attach it in `frontend/src/lib/projects.ts`:

```ts
illustration: {
  diagram: "myDiagramKey",
  alt: "Accessible description of the diagram",
  caption: "Concise caption explaining the takeaway.",
},
```

### 3. Avoid nested `role="img"`

Put `role="img"` and `aria-label` on the `<svg>` itself—do **not** also put `role="img"` on a wrapping `<div>`.

### 4. Keep standalone assets clean (optional)

If a project also stores standalone `.svg` files inside `frontend/public/projects/` for external links or READMEs:

- Strip `<mxfile>` `content="..."` attributes, `<foreignObject>` HTML nodes, and base64 `<image>` fallbacks.
- Use `<style>` with `@media (prefers-color-scheme: dark)` custom properties so the standalone file respects OS dark mode.
- Remove fixed pixel `width`/`height` attributes (keep only `viewBox`).

## Verification Checklist

Before shipping a new diagram, verify:

- [ ] **Dark mode:** zones, boxes, arrows, labels, and accent highlights match `#171718` charcoal + `#e85a5a` / `#ef7777` red accents with crisp contrast.
- [ ] **Light mode:** zones, boxes, arrows, labels, and accent highlights match `#eae7dc` / `#f6f4ec` linen + `#4b9cd3` / `#2e6f9e` UNC blue accents with crisp contrast.
- [ ] **Text fit:** no label overflows its box, clips at the `viewBox` edge, or collides with an arrow or dashed line.
- [ ] **Responsive scaling:** scales cleanly at desktop (`1440px`, `1280px`) and mobile (`390px`) with zero horizontal overflow.
- [ ] **Hero placement (if in `HERO_DIAGRAM_MAP`):** looks balanced on Home bento collage, `/projects`, `/about`, and `/projects/[slug]`.
- [ ] **Build & lint:** `npm run lint` and `npm run build` pass inside `frontend/`.
