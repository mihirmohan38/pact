# Pact Design System v2

**Read this before writing any UI component, page, or CSS in `apps/web/`.**

This is not a suggestion document. Every rule here is a hard constraint. The system has two modes: **Landing Page** (personality HIGH) and **Product App** (personality TARGETED). Rules are labeled accordingly.

---

## Philosophy

**Friendly & Dependable** — personality you can trust.

Five principles guide every decision:

1. **Dependability through craft, not austerity.** Clean lines, precise alignment, consistent spacing = trust. You don't need to be boring to be dependable.
2. **Personality in details, not structure.** Layout, grid, spacing = serious and precise. Copy, micro-interactions, illustrations = warm and human.
3. **Static = professional, motion = soul.** The UI earns trust at rest, then surprises when things move.
4. **Warm materials.** Paper textures, ink-inspired accents, natural tones. Not cold corporate blue.
5. **The mascot is a subtle guide, not a coworker.** Appears in empty states, loading, and onboarding. Never in the editor or data-dense contexts.

When in doubt, remove an element. Subtract until it hurts, then add back one thing.

---

## Color System

### Foundation tokens

| Token | CSS Variable | Value | Use |
|---|---|---|---|
| Paper background | `--bg-paper` | `oklch(0.97 0.004 85)` / `#F4F0EB` | Global page background |
| Surface | `--bg-surface` | `#FDFBF7` | Cards, elevated surfaces |
| White | (literal) | `#FFFFFF` | Alternating section backgrounds |

### Brand tokens

| Token | CSS Variable | Value | Use |
|---|---|---|---|
| Primary | `--primary` | `oklch(0.32 0.10 145)` / `#1B4332` | Forest green — CTAs, logo, active states |
| Primary hover | `--primary-hover` | `#15372a` | Hover/pressed state for primary |
| Sage | `--color-sage` | `#A3B18A` | Success states, gentle highlights, active toolbar |
| Sage light | `--color-sage-light` | `#DAE4D0` | Subtle sage backgrounds |

### Personality tokens (use sparingly)

| Token | CSS Variable | Value | Use |
|---|---|---|---|
| Coral | `--color-coral` | `#E8725C` | Risk badges, danger buttons, personality highlights |
| Coral light | `--color-coral-light` | `#FDE8E4` | Coral tint backgrounds |
| Gold | `--color-gold` | `#B8860B` | Premium moments, achievements, warning states |
| Gold light | `--color-gold-light` | `#FDF6E3` | Gold tint backgrounds |
| Lavender | `--color-lavender` | `#9B97D4` | AI-related elements ONLY |
| Lavender light | `--color-lavender-light` | `#EEEDF7` | AI tint backgrounds |

### Text hierarchy — four tiers

| Tier | CSS Variable | Value | Use |
|---|---|---|---|
| Primary | `--text-primary` | `#1C1917` (stone-900) | Headlines, labels, anything commanding attention |
| Secondary | `--text-secondary` | `#78716C` (stone-500) | Body copy, descriptions |
| Tertiary | `--text-tertiary` | `#A8A29E` (stone-400) | Metadata, timestamps, helper text |
| Quaternary | `--text-quaternary` | `#D6D3D1` (stone-300) | System info, IDs, version numbers |

One component → max two text tiers. Three in exceptional cases.

### Borders & shadows

| Token | Value | Use |
|---|---|---|
| `--border-default` | `#E7E5E4` (stone-200) | Standard borders |
| `--border-subtle` | `#F4F4F5` (zinc-100) | Table row dividers, faint separators |

Shadows are ALWAYS warm-tinted (never gray):

| Level | Value | Use |
|---|---|---|
| `--shadow-warm-sm` | `0 1px 3px rgba(120, 100, 80, 0.08)` | Cards at rest |
| `--shadow-warm-md` | `0 4px 12px rgba(120, 100, 80, 0.10)` | Cards on hover |
| `--shadow-warm-lg` | `0 8px 30px rgba(120, 100, 80, 0.12)` | Modals, popovers |
| `--shadow-warm-xl` | `0 16px 50px rgba(120, 100, 80, 0.14)` | Hero mockups |

### Color usage rules

**Green (`--primary`) is allowed in:**
- Logo wordmark
- Primary CTA button fill
- Eyebrow label text
- Active/focus states
- One full-bleed section background per page (stats bar or footer CTA — not both)
- Status dots (active/success)

**Green is NOT allowed in:**
- `bg-primary/5` or `bg-primary/10` tint backgrounds — they look like mistakes
- Card borders or icon backgrounds
- More than one full-bleed green section per page

**Personality color rules:**
- Coral: risk indicators, danger actions, personality accents. NEVER as section backgrounds.
- Gold: warnings, premium badges, achievements. NEVER as primary CTAs.
- Lavender: AI badges, AI highlights, AI-related UI ONLY. NEVER for non-AI elements.
- Sage: success states, active toolbar items, gentle highlights. Can be used as subtle backgrounds.

### Section alternation

```
Section 1: bg-paper (warm paper)
Section 2: bg-white
Section 3: bg-paper
Section 4: bg-white
...
Exception: one section can use bg-primary (green) as a bold CTA moment
```

---

## Typography

### Type scale — never deviate

| Level | Font | Size | Weight | Line-height | Tracking | Use |
|---|---|---|---|---|---|---|
| Display | Lora (`font-serif`) | 72px / `text-7xl` | 600 | `leading-[1.05]` | `-0.03em` | Landing page hero ONLY |
| H1 | Lora | 48px / `text-5xl` | 600 | `leading-[1.1]` | `-0.02em` | Page/section titles |
| H2 | Lora | 36px / `text-4xl` | 600 | `leading-[1.15]` | `-0.015em` | Sub-sections |
| H3 | Lora | 28px / `text-[28px]` | 600 | `leading-[1.2]` | `-0.01em` | Feature titles, card headers |
| H4 | Lora | 22px / `text-[22px]` | 600 | `leading-[1.25]` | `-0.005em` | Small headings |
| Body | Inter (`font-sans`) | 16px / `text-base` | 400 | `leading-[1.7]` | default | Main body copy |
| Body small | Inter | 14px / `text-sm` | 400 | `leading-relaxed` | default | Secondary body |
| Caption | Inter | 12px / `text-xs` | 400 | `leading-relaxed` | default | Helper text, timestamps |
| Eyebrow | Inter | 11px / `text-[11px]` | 500 | 1 | `tracking-[0.1em]` | Section labels (uppercase, primary green) |
| Mono | JetBrains Mono (`font-mono`) | 13px / `text-[13px]` | 400 | `leading-relaxed` | default | Clause refs, stats, IDs |
| Handwritten | Caveat | 16-20px | 400 | `leading-[1.4]` | default | SEE BELOW — 3 places only |

### Caveat (handwriting font) — strict budget

Caveat appears in **exactly** these places:
1. Handwritten annotation hints in empty states
2. Onboarding step helper text
3. Landing page personality callouts

Caveat is **NEVER** used for: button labels, form labels, headings, navigation, data display, or any core product UI.

### Font pairing

- **Lora**: all headings, hero text, pull quotes, editorial moments
- **Inter**: body copy, UI chrome, labels, buttons, navigation
- **JetBrains Mono**: stats, clause references (`§ 7.2`), version numbers (`v2.4`), document IDs
- **Caveat**: personality moments only (3 places above)

---

## Spacing

8px grid. These are the only vertical rhythm values:

| Use | Value | Tailwind |
|---|---|---|
| Icon internal spacing | 4px | `gap-1` |
| Tight internal gaps | 8px | `gap-2` |
| Badge padding | 12px | `p-3` or `px-3 py-1.5` |
| Standard gap | 16px | `gap-4` |
| Card internal padding | 24px | `p-6` |
| Between headline and body | 24px | `mt-6` |
| Component internal padding | 32px | `p-8` |
| Between body and CTA | 40px | `mt-10` |
| Between related sections | 48px | `gap-12` |
| Section header → content | 64px | `mt-16` |
| Minimum section padding | 96px | `py-24` |
| Between page sections | 120px | `py-[120px]` |

Max content width: `max-w-6xl` (1200px). Always centered with `mx-auto px-6`.

---

## Layout Patterns

### Hero (two-column) — Landing page
```
[Left col — 45% width]          [Right col — 55% width]
  Eyebrow pill (green)           Product mockup
  H1 (Lora 72px)                 (with warm shadow, slight 3D tilt)
  Body (Inter 18px, secondary)
  CTA buttons
  Trust line (caption)
```
- Left text is always left-aligned (never centered in the hero)
- Gap: `gap-16` or `gap-20`

### Alternating feature rows
```
[Text col — 45%]    [Visual col — 55%]    ← even index
[Visual col — 55%]  [Text col — 45%]      ← odd index
```
Text col: eyebrow → H3 → body → bullet list
Visual col: contained illustration or product mockup

### Centered sections (How it works, Testimonials, FAQ)
Max width `max-w-3xl` or `max-w-4xl` centered within `max-w-6xl` outer container.

---

## Components

### Buttons

| Type | Style | Classes |
|---|---|---|
| Primary | Forest green fill, white text | `bg-primary text-primary-foreground hover:bg-primary-hover rounded-lg px-5 py-2.5 text-sm font-medium transition-all duration-150` |
| Secondary | Green outline, fill on hover | `border-[1.5px] border-primary text-primary hover:bg-primary hover:text-white rounded-lg px-5 py-2.5 text-sm font-medium transition-all duration-150` |
| Ghost | Text only, underline on hover | `text-muted-foreground hover:text-foreground hover:underline text-sm transition-colors duration-150` |
| Danger | Coral fill, white text | `bg-coral text-white hover:bg-coral/90 rounded-lg px-5 py-2.5 text-sm font-medium transition-all duration-150` |
| Icon | Circle, transparent bg | `h-9 w-9 rounded-full hover:bg-paper transition-colors duration-150` |

**Hover:** scale(1.01) + shadow-warm-sm. **Active:** scale(0.98). **Disabled:** opacity-50.
**Transition:** 150ms ease-out on all interactive states.

### Cards

| Type | Style |
|---|---|
| Default | `bg-white border border-border-default rounded-xl p-6 shadow-warm-sm hover:shadow-warm-md transition-shadow duration-200` |
| Feature | Left border accent: `border-l-[3px] border-l-primary` (or coral). No other border. `bg-surface p-6` |
| Stat | Large number in JetBrains Mono + label below. `bg-white border rounded-xl p-6` |
| Glassmorphic | **Landing page only.** `bg-white/60 backdrop-blur-[12px] border border-white/30 rounded-xl` |

Never put a card inside a card. Never wrap content in a card just to "contain" it.

### Badges & status indicators

| Type | Style |
|---|---|
| Status dot | 8px colored circle + Inter 13px text. Green=Active, Gold=Pending, Coral=Needs Review, Gray=Draft |
| Eyebrow | `text-[11px] font-medium uppercase tracking-[0.1em] text-primary` |
| AI badge | `bg-lavender-light text-[#7C78B8] text-xs font-medium rounded-md px-2 py-0.5` |
| Risk: Low | `bg-sage-light text-primary` + green dot |
| Risk: Medium | `bg-gold-light text-[#92680B]` + gold dot |
| Risk: High | `bg-coral-light text-[#C4523C]` + coral dot |

### Inputs

- Border: `border border-border-default rounded-lg px-3 py-2.5 text-[15px]`
- Focus: `border-primary ring-[3px] ring-primary/10`
- Error: `border-coral ring-[3px] ring-coral/10`
- Label: `Inter 14px font-medium text-primary mb-1.5` above
- Helper: `Inter 12px text-tertiary mt-1` below
- Error text: `Inter 12px text-coral mt-1` below

### Data tables

- Header: `Inter 11px uppercase tracking-[0.08em] text-tertiary border-b border-border-default py-3 px-4`
- Rows: `border-b border-border-subtle py-3 px-4 hover:bg-paper`
- Use 4-tier text hierarchy: name (primary), status (secondary), metadata (tertiary), IDs (quaternary in mono)

### Toast notifications

- Container: `bg-surface rounded-xl shadow-warm-md p-4 border border-border-default`
- Left accent bar: 4px wide — green (success), coral (error), gold (warning), sage (info)
- Enter animation: `translateY(20px) → 0`, 350ms, spring easing
- Auto-dismiss: thin progress bar at bottom

### Modals

- Backdrop: `bg-black/40 backdrop-blur-[2px]`
- Dialog: `bg-white rounded-2xl shadow-warm-xl max-w-[420px] p-6`
- Enter: `scale(0.95) → 1 + opacity`, 200ms ease-out

### Section eyebrow labels

```tsx
<p className="text-[11px] font-medium uppercase tracking-[0.1em] text-primary mb-3">
  Features
</p>
```

### Dividers

`1px border-b border-border-default` only. No decorative rules except wavy SVG dividers on landing page.

---

## The Mascot

The Pact mascot is a simple contract document character with a face (two dot eyes, subtle smile).

### 5 states:
1. **Default** — standing, gentle smile, holding a green pen
2. **Searching** — leaning, magnifying glass
3. **Thinking** — thought bubble (lavender for AI processing)
4. **Success** — checkmark badge
5. **Empty/Shrug** — arms out, questioning expression

### Where it appears:
- Empty states (no contracts, no search results)
- Loading screens (AI processing)
- Onboarding steps
- Error pages (404, 500)
- Landing page illustrations

### Where it NEVER appears:
- Inside the contract editor
- In data tables or lists
- In settings/admin pages
- In toasts or navigation
- During active document work

Max size: 120px in product UI, 200px on landing page.

---

## Animation System

### Timing tiers

| Tier | Duration | Use | Easing |
|---|---|---|---|
| Instant | 0ms | Button clicks, toggles, dropdown opens | — |
| Swift | 150ms | Hover states, focus rings, tooltip appears | `ease-out` |
| Smooth | 300ms | Card transitions, toast enters, mode changes | `cubic-bezier(0.34, 1.56, 0.64, 1)` (spring) |
| Deliberate | 500ms+ | Page transitions, AI results, onboarding | `cubic-bezier(0.16, 1, 0.3, 1)` (decelerate) |

### Key animations

| Element | Animation | Duration | Easing |
|---|---|---|---|
| Button hover | shadow bloom + scale(1.01) | 150ms | ease-out |
| Button press | scale(0.98) | 100ms | ease-in |
| Card hover | shadow deepens | 200ms | ease-out |
| AI findings | stagger reveal (translateY 12px + fade) | 300ms + 120ms stagger | spring |
| Redline accept | text fade + scaleX shrink | 300ms | ease-in-out |
| Toast enter | slide up + fade | 350ms | spring overshoot |
| Toggle switch | knob slide + track color | 250ms | spring |
| Scroll reveal | translateY(20px) + fade | 500ms + 80ms stagger | decelerate |
| AI sparkle button (loading) | icon rotation + orbiting dots | 1.5s loop | ease-in-out |
| Save indicator | dot → spinner → checkmark morph | 200ms per phase | ease |

### Ink drop effect (landing page only)

On click: forest green circle at click point, 40px radius, 300ms fade. NOT in product app.

---

## Personality Framework

### Landing Page (personality: HIGH)
- Paper grain texture visible (8% opacity SVG filter)
- Glassmorphic cards allowed
- Mascot appears freely
- Caveat font for hints/callouts
- Coral/gold/lavender accents used as personality colors
- Scroll reveal animations throughout
- Generous spacing (120px between sections)
- Display typography (72px hero)
- Ink drop effect active

### Product App (personality: TARGETED)
- Subtle paper grain (or none in editor)
- Standard cards only — no glassmorphism
- Mascot in empty states and loading ONLY
- No Caveat in core UI
- Coral/gold for data meaning only (risk, status)
- Lavender for AI elements only
- Animations only on state changes (not decorative)
- Tighter spacing (efficiency matters)
- Max heading: H3 at 28px

### Context-specific levels

| Context | Level | Allowed | Not allowed |
|---|---|---|---|
| Landing hero | HIGH | Mascot, bold animations, gradients, conversational copy | — |
| Empty states | HIGH | Mascot, Caveat, friendly copy | Complex animations |
| Onboarding | HIGH | Illustrations, warm copy, Caveat | Excessive animation |
| AI loading | MEDIUM | Rotating messages, sparkle animation | Jokes, mascot |
| Toasts | MEDIUM | Friendly copy, warm colors, spring animation | Emoji, exclamation marks |
| Dashboard | LOW | Status dots, clean layout, warm shadows | Mascot, Caveat, illustrations |
| Editor | MINIMAL | Spring easing on state transitions only | Mascot, decorations, personality copy |
| AI findings | LOW | Staggered reveal, risk colors for data meaning | Casual language, humor |
| Settings | MINIMAL | Clean forms, standard buttons | Any personality elements |
| Data loss errors | CAREFUL | Empathetic tone, clear language | Humor, mascot, casual tone |

---

## Anti-Patterns (never do these)

1. **Gray shadows** — always use warm-tinted rgba(120, 100, 80, a). Never rgba(0, 0, 0, a).
2. **Opacity soup** — mixing `/60`, `/55`, `/45`, `/40` in one section. Use the 4-tier text hierarchy.
3. **Card everything** — wrapping every item in a bordered white card. Use typography and whitespace.
4. **Green tint backgrounds** — `bg-primary/5`, `bg-primary/10`. They look like mistakes.
5. **Centered hero on desktop** — hero headline is always left-aligned on desktop.
6. **Linear easing on UI** — always use spring or ease-out. Linear feels robotic.
7. **Mascot in the editor** — personality lives outside the workspace.
8. **Caveat for labels** — handwriting font is for hints and personality only.
9. **Coral as decoration** — coral is for data meaning (risk, danger). Not for decoration.
10. **Four+ font sizes in one component** — max two sizes, three in extreme cases.
11. **Decorative connector lines** — dashed lines connecting step bubbles look cheap.
12. **Shadow on everything** — reserve shadows for elements that lift off the background.
13. **Pill overload** — max one eyebrow pill in the hero.

---

## Product Mockups

When illustrating the product with a CSS mockup:

- Realistic browser chrome (three-dot buttons + URL bar)
- Document content uses `font-serif` (Lora) — matching the real app
- Sidebar uses `font-sans` (Inter) — matching the real app
- Real contract clauses, not lorem ipsum
- `shadow-warm-xl` and `border border-border-default`
- Never a mockup inside a card (double-borders)

---

## Reference

Visual targets:
- **Craft.do** — warm paper textures, glassmorphic treatments
- **Mercury** — premium regulated product that still looks beautiful
- **Daylight Computer** — radical calm, deliberate motion
- **Linear** — systematic precision, 4-tier text hierarchy

The test: if you removed all the CSS and looked at the HTML structure and copy, would the page still communicate clearly? If yes, the design is working.

---

## Visual Reference

Interactive mood boards with live specimens (open in browser):

- `mood-boards/final-1-foundations.html` — colors, typography, spacing, grid
- `mood-boards/final-2-components.html` — full component library with hover/click states
- `mood-boards/final-3-patterns.html` — mascot states, animation demos, do's/don'ts
- `mood-boards/final-voice-and-tone.html` — copy examples, three-column tone test, Pact dictionary
