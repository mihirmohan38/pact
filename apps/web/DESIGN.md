# Pact Frontend Design System

**Read this before writing any UI component, page, or CSS.**

This is not a suggestion document. Every rule here is a hard constraint.
Violations look like amateur work. Following it produces pages that feel designed.

---

## Visual Philosophy

**Linear.app principles applied to Pact's identity.**

Linear's lesson: whitespace and typography carry all the visual weight.
Pact's identity: warm paper, forest green, Lora serif.

The combination: editorial restraint with one strong brand moment (the green) used sparingly.

When in doubt, remove an element. Subtract until it hurts, then add back one thing.

---

## Typography

### Fixed type scale — never deviate

| Use case | Font | Size | Weight | Line-height | Tracking |
|---|---|---|---|---|---|
| Hero H1 | Lora (font-serif) | 72px / `text-7xl` | 600 | `leading-[1.05]` | `tracking-[-0.025em]` |
| Section H2 | Lora (font-serif) | 48px / `text-5xl` | 600 | `leading-[1.1]` | `tracking-[-0.02em]` |
| Feature H3 | Lora (font-serif) | 28px / `text-[28px]` | 600 | `leading-[1.2]` | `tracking-[-0.01em]` |
| Body | Inter (font-sans) | 16px / `text-base` | 400 | `leading-[1.7]` | default |
| Body small | Inter (font-sans) | 14px / `text-sm` | 400 | `leading-relaxed` | default |
| Eyebrow / label | Inter (font-sans) | 11px / `text-[11px]` | 500 | 1 | `tracking-[0.1em]` |
| Caption | Inter (font-sans) | 12px / `text-xs` | 400 | `leading-relaxed` | default |

### Text color — three levels only

Never use `/60`, `/55`, `/45`, `/40`, `/35` opacity shortcuts. Pick one of:

| Level | Token | Use |
|---|---|---|
| Primary | `text-foreground` (`oklch(0.145 0 0)`) | Headlines, labels, anything that needs to command attention |
| Secondary | `text-muted-foreground` (`oklch(0.556 0 0)`) | Body copy, descriptions, sub-headlines |
| Disabled/hint | `text-foreground/30` | Placeholders, timestamps, copyright — truly background information |

One section → one text color level for body copy. Do not mix secondary and disabled in the same paragraph block.

---

## Color

### Palette

| Token | Value | Use |
|---|---|---|
| `--background` | `oklch(0.97 0.004 85)` | Global page background — warm paper |
| `white` | `oklch(1 0 0)` | Sections that lift off the background. Used in alternating section pattern. |
| `--primary` | `oklch(0.32 0.10 145)` | Forest green — brand accent |
| `--foreground` | `oklch(0.145 0 0)` | Near-black — primary text |
| `--muted-foreground` | `oklch(0.556 0 0)` | Medium gray — secondary text |
| `--border` | `oklch(0.922 0 0)` | Borders, dividers — use sparingly |

### Green usage — strict budget

Forest green (`--primary`) is allowed in exactly these places:

✓ Logo wordmark
✓ Primary CTA button (fill)
✓ Accent dots / bullet points
✓ Section eyebrow labels (text color only)
✓ One full-bleed section background per page (stats bar or footer CTA — not both)
✓ Active/focus states

Forest green is NOT allowed in:

✗ `bg-primary/5`, `bg-primary/10` tint backgrounds — they look like mistakes
✗ Card borders or icon backgrounds
✗ Inline text emphasis beyond eyebrow labels
✗ More than one full-bleed green section per page

### Section alternation

Alternate between two backgrounds to create rhythm without decoration:

```
Section 1: bg-background (warm paper)
Section 2: bg-white
Section 3: bg-background
Section 4: bg-white
...
Exception: one section can use bg-primary (green) as a bold CTA moment
```

---

## Spacing

Work on an 8px grid. These are the only vertical rhythm values:

| Use | Value | Tailwind |
|---|---|---|
| Between page sections | 120px | `py-[120px]` |
| Inside a section (header → content) | 64px | `mt-16` |
| Between headline and body | 24px | `mt-6` |
| Between body and CTA/form | 40px | `mt-10` |
| Component internal padding | 32px | `p-8` |
| Card internal padding | 24px | `p-6` |

Minimum section vertical padding: `py-24` (96px). Never less.

Max content width: `max-w-6xl` (1200px). Always centered with `mx-auto px-6`.

---

## Layout Patterns

### Hero (two-column)
```
[Left col — 45% width]          [Right col — 55% width]
  Eyebrow pill                    Product mockup
  H1 (Lora 72px)                  (large, prominent)
  Body (Inter 16px, secondary)
  Form / CTA
  Trust line (caption)
```
- Left text is always left-aligned (never centered in the hero)
- Right mockup fills its column — no max-width constraint on the visual
- Gap between columns: `gap-16` or `gap-20`

### Alternating feature rows
```
[Text col — 45%]    [Visual col — 55%]    ← even index
[Visual col — 55%]  [Text col — 45%]      ← odd index
```
Text col contains: eyebrow label → H3 → body → bullet list
Visual col contains: a contained illustration, never a card-within-a-card

### Centered sections (Problem, How it works, Testimonials, FAQ)
Max width `max-w-3xl` or `max-w-4xl` centered within `max-w-6xl` outer container.

---

## Component Rules

### Cards — anti-pattern by default

Only use a white card (background + border) when content genuinely requires a visual boundary — e.g., multiple distinct items the eye needs to separate.

**Never** wrap content in a card just to "contain" it. If content floats on the section background, that is correct — it should breathe.

When a card IS appropriate:
- Background: `bg-white` (on paper background) or `bg-background` (on white section)
- Border: `border border-border` only — never a colored border
- Shadow: `shadow-sm` — one level only, never `shadow-md` or higher
- Radius: `rounded-xl`

### Buttons

| Type | Classes |
|---|---|
| Primary | `bg-primary text-primary-foreground hover:bg-primary/90 rounded-md px-5 py-2.5 text-sm font-medium` |
| Editor action pill (e.g. Share) | `bg-[var(--toolbar-btn-active)] text-primary hover:bg-[var(--toolbar-btn-hover)] rounded-lg px-8 py-2.5 text-sm font-medium` |
| Ghost / nav | `text-muted-foreground hover:text-foreground text-sm` — no background, no border |

**Which green to use:**
- `--primary` (`oklch(0.32 0.10 145)`, dark forest green): Heavy CTAs — hero buttons, form submits, logo. Use when the button must dominate the viewport.
- `--toolbar-btn-active` (`oklch(0.87 0.04 145)`, sage chip): Editor header action pills (Share, Invite). Light background — must pair with `text-primary` (dark green), not white. Hover reverts to `--toolbar-btn-hover` (barely-there tint).

**Button padding rules:**
- Rectangular (`rounded-md`): `px-5 py-2.5`
- Editor action pill (`rounded-lg`, NOT `rounded-full`): `px-8 py-2.5` — generous horizontal padding so text/icon don't hug the boundary. Never use `rounded-full` for labeled buttons — it reads as a badge, not an action.
- Icon-only circle: fixed `h-10 w-10 rounded-full`, no padding — never arbitrary padding on icon buttons

**Icon + text buttons:**
- Icon size: 13–14px, `strokeWidth={2.5}` for crispness
- Gap: `gap-2` between icon and label
- Icon always leads (left of text)

### Section eyebrow labels

```tsx
<p className="text-[11px] font-medium uppercase tracking-[0.1em] text-primary mb-3">
  Features
</p>
```

Always: `text-primary`, `uppercase`, `tracking-[0.1em]`, below H2.

### Dividers

A `1px border-b border-border` is the only divider. No decorative horizontal rules, connector lines, or dot patterns.

---

## Product Mockups

When illustrating the product with a CSS mockup:

- Use a realistic browser chrome (three-dot buttons + URL bar)
- Document content uses `font-serif` (Lora) for contract text — matching the real app
- The sidebar uses `font-sans` (Inter) — matching the real app
- Actual contract text: render real clauses, not lorem ipsum
- The mockup has `shadow-2xl` and a subtle border: `border border-border`
- Never put a mockup inside a card that itself has a border — double-borders look bad

---

## Anti-Patterns (never do these)

1. **Opacity soup** — mixing `text-foreground/60`, `/55`, `/45`, `/40` in the same section. One secondary level per section: use `text-muted-foreground`.

2. **Card everything** — wrapping every list item, feature, or step in a bordered white card. This is the #1 cause of cluttered landing pages. Use typography and whitespace.

3. **Green tint backgrounds** — `bg-primary/5`, `bg-primary/10` behind sections or cards. These look like a color mistake, not a design choice.

4. **Four+ font sizes in one component** — max two sizes per component, three in extreme cases.

5. **Decorative connector lines** — the dashed/solid line "connecting" step bubbles. It looks cheap. Use numbered labels instead.

6. **Sub-section borders** — a bordered container inside a section that's also bordered. Never double-box content.

7. **Pill overload** — more than one eyebrow pill in the hero. One signal badge maximum.

8. **Feature pills that wrap** — inline feature tags wrapping onto multiple lines looks broken. Remove or restructure as a proper list.

9. **Shadow on everything** — shadows create visual weight. Reserve `shadow-sm` for cards that lift off the background. Not every element needs a shadow.

10. **Centered hero text on desktop** — hero headline should always be left-aligned on desktop. Centered hero text reads as generic.

---

## Reference

Visual target: [linear.app](https://linear.app) — specifically its use of whitespace, type scale, and restraint with accent color.

Applied to Pact's identity: warm paper background, Lora serif for all headings, forest green as the single accent.

The test: if you removed all the CSS and looked at the HTML structure and copy, would the page still communicate clearly? If yes, the design is working. If the page collapses into a mess without the decoration, the decoration is doing too much work.
