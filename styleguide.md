# Pact Design System — Style Guide

> **Design philosophy:** Google Docs chrome + Pact overlays. Users already know how to use Google Docs. We reduce their learning curve to zero and differentiate through Pact-specific layers (redlines, AI memory, comment threads). Every design decision should serve that principle.

---

## 1. Color tokens

All colors live in `apps/web/app/globals.css` as CSS custom properties and are mapped to Tailwind utilities via the `@theme inline` block. **Never use hardcoded hex or `gray-*` Tailwind classes — always use token-based classes.**

### Primary palette

| Token | Value | Tailwind class | Used for |
|---|---|---|---|
| `--primary` | `oklch(0.32 0.10 145)` | `bg-primary`, `text-primary` | Forest green — CTAs, logo, active states, connection dot |
| `--primary-foreground` | `oklch(0.985 0 0)` | `text-primary-foreground` | Text/icons on green backgrounds |
| `--background` | `oklch(0.97 0.004 85)` | `bg-background` | Warm paper — page/app background everywhere |
| `--foreground` | `oklch(0.145 0 0)` | `text-foreground` | Primary body text (near-black) |

### Surface palette

| Token | Value | Tailwind class | Used for |
|---|---|---|---|
| `--card` | `oklch(1 0 0)` | `bg-card` | Elevated surfaces (tables, dialogs) |
| `--muted` | `oklch(0.97 0 0)` | `bg-muted` | Subtle fill for inactive/secondary areas |
| `--muted-foreground` | `oklch(0.556 0 0)` | `text-muted-foreground` | Secondary/helper text |
| `--border` | `oklch(0.922 0 0)` | `border-border` | Dividers, input borders |
| `--ring` | `oklch(0.50 0.12 145)` | (focus ring) | Green-tinted keyboard focus indicator |

### Semantic palette

| Token | Value | Tailwind class | Used for |
|---|---|---|---|
| `--destructive` | `oklch(0.577 0.245 27.325)` | `text-destructive`, `bg-destructive` | Error text, delete actions |

### Editor-specific tokens (not mapped to Tailwind — use CSS `var()`)

| Token | Value | Used for |
|---|---|---|
| `--editor-canvas` | `oklch(97% 0.004 85)` | Warm gray background behind the document |
| `--editor-surface` | `oklch(100% 0 0)` | The white document card |
| `--editor-max-width` | `680px` | Document width cap |
| `--comment-internal` | `oklch(59% 0.2 250)` | Blue — internal team comments |
| `--comment-external` | `oklch(70% 0.18 60)` | Amber — counterparty comments |
| `--comment-group` | `oklch(55% 0.2 295)` | Violet — group/thread comments |
| `--redline-insert-bg` | `oklch(95% 0.1 145)` | Light green highlight for insertions |
| `--redline-insert-fg` | `oklch(30% 0.15 145)` | Dark green text for insertions |
| `--redline-delete-bg` | `oklch(95% 0.1 25)` | Light red highlight for deletions |
| `--redline-delete-fg` | `oklch(30% 0.15 25)` | Dark red text for deletions |

### Color rules

- **Warm paper is the canvas.** `bg-background` everywhere. White (`bg-white` / `bg-card`) for elevated surfaces only (headers, cards, dialogs, the document itself).
- **Green is the single accent.** It appears on: primary buttons, the Pact wordmark, the active connection dot, user avatar circles, focus rings. Never use blue or purple as a functional accent.
- **Error states use `--destructive`**, not raw `red-*` classes. Pattern: `bg-destructive/10 border border-destructive/20 text-destructive`.
- **Dark mode tokens exist** (`.dark` block in globals.css). In dark mode `--primary` flips to near-white — do not hardcode green hex values anywhere.

---

## 2. Typography

### Font families

Two fonts are in use. Both are loaded via `next/font/google` in `apps/web/app/layout.tsx` and exposed as CSS variables on `<html>`.

| Font | CSS variable | Tailwind class | Role |
|---|---|---|---|
| Inter | `--font-inter` | `font-sans` | All UI chrome — labels, buttons, nav, tooltips, table data |
| Lora | `--font-lora` | `font-serif` | Pact wordmark, document body content |

### Usage rules

- **`font-serif`** is used in exactly two places:
  1. The Pact wordmark in every header (paired with `italic font-semibold`).
  2. The contract document body (via the `.editor-content` CSS class).
  Do not use Lora elsewhere — it's load-bearing for the brand identity.
- **`font-sans`** is the default body font (set on `body` in globals.css). You rarely need to write it explicitly.

### Wordmark pattern

Every instance of the Pact logo follows this exact pattern:

```tsx
<span className="font-serif text-xl font-semibold italic text-primary">
  Pact
</span>
```

Adjust `text-xl` to `text-2xl` or `text-lg` to fit context. On a green background, swap `text-primary` for `text-primary-foreground`.

### Type scale

Use Tailwind's default scale. Common usages:

| Class | Usage |
|---|---|
| `text-2xl font-semibold` | Page headings (e.g. "All contracts") |
| `text-xl font-semibold` | Section headings |
| `text-sm font-medium` | Table column headers, button labels |
| `text-sm text-muted-foreground` | Helper text, secondary labels |
| `text-xs text-muted-foreground` | Timestamps, metadata, captions |

---

## 3. Layout patterns

### App shell — Dashboard and general app pages

```
┌──────────────────────────────────────────────────────┐
│  [Pact]                 [New contract]  [Avatar ▼]   │  ← AppHeader (h-14, bg-white, border-b)
├──────────────────────────────────────────────────────┤
│                                                      │
│   Page content (bg-background / warm paper)          │
│                                                      │
└──────────────────────────────────────────────────────┘
```

- Use `<AppHeader email={...} orgId={...} />` from `components/layout/AppHeader.tsx`.
- Outer page div: `min-h-screen bg-background`.
- Content area: `mx-auto max-w-5xl px-6 py-10`.

### App shell — Contract editor

```
┌──────────────────────────────────────────────────────┐
│  [Pact] › Document Title              ● Saved        │  ← editor header (h-14, bg-white, border-b)
├──────────────────────────────────────────────────────┤
│  B  I  S │ H1 H2 H3 │ • ¶  " │ ↩ ↪   Import Export │  ← EditorToolbar (bg-white, sticky, border-b)
├──────────────────────────────────────────────────────┤
│                                                      │
│                  [warm paper canvas]                 │
│         ┌─────────────────────────────┐             │
│         │                             │             │
│         │   White document surface    │             │
│         │   (max-width: 680px)        │             │
│         │   Lora serif, 16px/1.75     │             │
│         │                             │             │
│         └─────────────────────────────┘             │
└──────────────────────────────────────────────────────┘
```

- Outer container: `flex flex-col min-h-screen bg-white` (entire chrome is white).
- Canvas: `class="editor-canvas"` (warm paper with padding).
- Document card: `class="editor-surface"` (white card, max-width 680px, subtle shadow).
- Content: `class="editor-content"` (Lora serif typography).

### Auth pages — Split screen

```
┌──────────────────┬────────────────────────────────────┐
│                  │                                    │
│  Pact            │   [Mobile: Pact logo shown here]  │
│  (white,         │                                    │
│   Lora italic)   │   Form heading                     │
│                  │   Form subtitle                    │
│  Tagline text    │                                    │
│  (white/80)      │   [Input]                          │
│                  │   [Input]                          │
│  Secondary line  │   [Primary Button]                 │
│  (white/40)      │                                    │
│                  │   — or —                          │
│  © 2026 Pact     │   [Outline Button]                 │
│  (white/25)      │                                    │
└──────────────────┴────────────────────────────────────┘
  480px fixed         flex-1, bg-white, centered
  bg-primary          max-w-sm form content
  hidden on mobile
```

- Layout file: `app/(auth)/layout.tsx` — wraps all routes in `app/(auth)/`.
- Pages render form content only — no outer wrapper, no centering, no background.
- On mobile: left panel hidden, right panel fills full screen, mobile logo shown.

---

## 4. Auth form conventions

- All inputs use `h-11` (44px) — taller than shadcn default, feels more premium.
- All labels use `space-y-2` with their input (not `space-y-1.5`).
- Error banners: `rounded-lg border border-destructive/20 bg-destructive/8 px-4 py-3 text-sm text-destructive` — shown above the form (not inside it).
- "or" divider: `text-[11px] uppercase tracking-widest text-muted-foreground/50` with `bg-white px-3`.
- Google button: `h-11 w-full gap-2.5 border-border` with `<GoogleIcon />` from `components/icons/GoogleIcon.tsx`.
- Page heading: `text-[1.75rem] font-semibold leading-none tracking-tight` + `mt-2 text-sm text-muted-foreground` subtitle, `mb-8` below the heading block.
- Google OAuth uses `signIn.social` on both login **and** signup pages — `signUp.social` does not exist.

---

## 5. Component patterns

### Button

Use the shadcn `Button` from `@/components/ui/button`. Never style a `<button>` tag directly for primary actions.

| Variant | When to use |
|---|---|
| `default` (no variant) | Primary CTA (New contract, Sign in, Continue). Renders in `--primary` green. |
| `outline` | Secondary actions (Cancel, Import .docx, Google sign-in). |
| `ghost` | Toolbar icon buttons, low-emphasis actions. |
| `destructive` | Irreversible destructive actions only. |

```tsx
// ✅ Correct
<Button>New contract</Button>
<Button variant="outline">Cancel</Button>
<Button variant="ghost" size="icon">...</Button>

// ❌ Wrong — never hardcode colors on Button
<Button className="bg-gray-900 hover:bg-gray-700 text-white">New contract</Button>
```

### Form fields

Always use the shadcn `Input`, `Label`, and `Select` components from `@/components/ui/`. Never use raw `<input>`, `<label>`, or `<select>` for user-facing forms.

```tsx
// ✅ Correct
<div className="space-y-1.5">
  <Label htmlFor="field-id">Field label</Label>
  <Input id="field-id" type="text" value={...} onChange={...} />
  <p className="text-xs text-muted-foreground">Helper text</p>
</div>

// ❌ Wrong
<label className="block text-sm font-medium text-gray-700">...</label>
<input className="w-full rounded-md border border-gray-300 px-3 py-2 ..." />
```

### Error messages

Inline form errors and alert messages follow this pattern consistently:

```tsx
<div className="rounded-md bg-destructive/10 border border-destructive/20 px-4 py-3 text-sm text-destructive">
  {errorMessage}
</div>
```

### Status badges (contract status)

Contract status badges are in `ContractList.tsx` and use semantic color classes directly (not design tokens) because they represent distinct status meanings, not UI states:

| Status | Classes |
|---|---|
| `draft` | `bg-gray-100 text-gray-600` |
| `in_review` | `bg-blue-100 text-blue-700` |
| `negotiating` | `bg-amber-100 text-amber-700` |
| `executed` | `bg-green-100 text-green-700` |
| `archived` | `bg-gray-50 text-gray-400` |

These are intentional semantic choices, not hardcoded design debt.

### User avatar

The user avatar is a circle with the email initial, using `--primary` as the background:

```tsx
<div className="flex h-8 w-8 items-center justify-center rounded-full bg-primary text-sm font-medium text-primary-foreground">
  {email[0]?.toUpperCase()}
</div>
```

### Connection status indicator (editor)

The collab connection dot appears in the editor header:

```tsx
<span
  className={`h-2 w-2 rounded-full ${
    status === "connected" ? "bg-primary" : "bg-amber-400 animate-pulse"
  }`}
  aria-hidden
/>
<span className="text-xs text-muted-foreground">
  {status === "connected" ? "Saved" : "Connecting…"}
</span>
```

- Connected: solid green dot (`bg-primary`).
- Connecting: amber pulsing dot (`bg-amber-400 animate-pulse`).
- Error: handled separately with a full error state component.

---

## 5. Spacing and radius

### Border radius

| Token | Value | Tailwind class |
|---|---|---|
| `--radius-sm` | `calc(0.625rem - 4px)` | `rounded-sm` |
| `--radius-md` | `calc(0.625rem - 2px)` | `rounded-md` |
| `--radius-lg` | `0.625rem` | `rounded-lg` |
| `--radius-xl` | `calc(0.625rem + 4px)` | `rounded-xl` |

Use `rounded-md` for inputs, buttons, and small cards. Use `rounded-lg` for larger surfaces.

### Header heights

| Surface | Height | Class |
|---|---|---|
| AppHeader | 56px | `h-14` |
| EditorToolbar | auto (min ~40px) | `py-2` |
| Editor header | 56px | `h-14` |

Consistent `h-14` headers means every context has the same top chrome height — this is intentional.

---

## 6. Document surface (editor-specific)

These CSS classes are defined in `globals.css` and should only be applied inside the contract editor.

```tsx
// The warm gray page background
<div className="editor-canvas">
  // The white document card
  <div className="editor-surface">
    // The Lora serif content area
    <div className="editor-content">
      ...
    </div>
  </div>
</div>
```

Document typography inside `.editor-content`:
- Font: Lora serif, 16px, line-height 1.75
- `h1`: 24px / semibold
- `h2`: 20px / semibold
- `h3`: 18px / semibold
- `p`: 16px with 12px bottom margin
- `ul`, `ol`: 24px left padding

---

## 7. Overlay patterns (Phase 2 — to be built)

Comment and redline overlays appear **inline**, anchored to the specific text they reference. They float to the right of the document surface, not in a side panel.

Design intent:
- Highlighted text in the document body.
- A connector line or anchor indicator.
- A floating card to the right with the comment/redline content.

Use `--comment-internal`, `--comment-external`, `--comment-group` tokens for comment thread types. Use `--redline-insert-*` and `--redline-delete-*` for tracked changes highlighting.

---

## 8. Dark mode

Dark mode tokens are defined in `globals.css` under `.dark`. Key differences:
- Background goes very dark (`oklch(0.145 0 0)`)
- Primary flips to near-white (design intent: primary is always "the most prominent" color, not always green)
- Borders become low-opacity white (`oklch(1 0 0 / 10%)`)

Dark mode is not a priority for v1 — do not build UI specifically for it, but do not break it either. Avoid hardcoded `bg-white` or `text-black` — use token classes so dark mode gets the right values automatically.

---

## 9. Anti-patterns

These are the most common mistakes to avoid:

```tsx
// ❌ Hardcoded gray palette — doesn't respond to theme changes
className="text-gray-900 bg-gray-50 border-gray-200"

// ✅ Use token classes
className="text-foreground bg-background border-border"

// ❌ Hardcoded button color — bypasses primary token
<Button className="bg-gray-900 hover:bg-gray-700 text-white">

// ✅ Let Button default variant handle it
<Button>

// ❌ Raw HTML form elements
<input className="border border-gray-300 rounded-md px-3 py-2" />

// ✅ shadcn Input
<Input />

// ❌ Using Lora (font-serif) for body UI text
<p className="font-serif text-sm">Helper text</p>

// ✅ Lora only for wordmark and document content
<span className="font-serif italic font-semibold text-primary">Pact</span>

// ❌ Auth page with its own outer wrapper (ignores the layout)
<div className="min-h-screen flex items-center justify-center bg-gray-50">
  <div className="bg-white rounded-lg shadow p-8">
    {/* form */}
  </div>
</div>

// ✅ Auth page renders form content only — layout.tsx handles the chrome
<div className="space-y-6">
  {/* form */}
</div>
```

---

## 10. File locations

| What | File |
|---|---|
| All design tokens | `apps/web/app/globals.css` |
| Font loading | `apps/web/app/layout.tsx` |
| App header (dashboard) | `apps/web/components/layout/AppHeader.tsx` |
| Auth split-screen layout | `apps/web/app/(auth)/layout.tsx` |
| shadcn UI primitives | `apps/web/components/ui/` |
| Editor canvas/surface CSS | `apps/web/app/globals.css` (`.editor-canvas`, `.editor-surface`, `.editor-content`) |
| Contract status badge logic | `apps/web/app/(app)/dashboard/_components/ContractList.tsx` |
