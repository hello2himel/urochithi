# Urochithi UI direction — "the letter desk"

Status: design brief for the UI modernization. Read this before touching CSS or HTML.

## 1. What we are keeping

The product is a paper letter, not a SaaS dashboard.

- Warm paper, faint grid, red margin line, torn edge, postage stamp, ruled lines.
- Special Elite as the typewriter voice, Caveat/Atma as the handwriting, Amatic SC for large display type.
- Brown ink, not blue/purple. Small, quiet details over big decorative gestures.
- A public letter page that feels like writing on paper, and a private dashboard that feels like opening a letterbox.

## 2. What "AI slop" means here (and is banned)

AI slop is low-signal, statistically averaged output: it looks polished at a glance and interchangeable everywhere. For this project the banned patterns are:

| Banned | Why |
|---|---|
| Indigo→purple→pink gradients, gradient text | Generic AI SaaS signature; fails contrast |
| Glow blobs, `blur-3xl` orbs, neon rings | Decoration with no information |
| Pill soup: 7+ rounded badges per card | Noise; one status should win |
| Box-in-box: card inside card inside card | Eats mobile width; repetitive borders |
| Emoji as UI icons (🔗 ↻ ⚙ 🚪 📥) | Cross-platform mismatch, reads as generated template |
| Three identical 01/02/03 feature cards with the same weight | The default scaffold; no hierarchy |
| "AI-powered", "seamless", "elevate", "unlock" copy | Prompt-echo marketing language |
| Dead `href="#"`, buttons that do nothing, placeholder controls | Functional slop |
| Excessive roundness (pill buttons everywhere) and huge shadows | 2021 template residue |
| Random new fonts, illustrations, or stock photos | Breaks the letter-desk voice |

The test: remove the logo and ask whether this could be any anonymous-message startup. If yes, it is slop.

## 3. Direction: quiet editorial, not "modern SaaS"

Modernize by improving **hierarchy, spacing, contrast, iconography, and states** — not by adding chrome.

- **Editorial grid**: 12-column feel, hairline rules, generous margins, asymmetric where it helps.
- **Tactile, not glossy**: paper texture, 1px rules, small stamp details. No glass, no blur, no gradients.
- **One accent**: warm ink/terracotta for actions. Red only for the margin rule and destructive actions.
- **Explicit states**: hover, focus-visible, active, disabled, loading, error, empty. Buttons must look clickable and do something.
- **Fewer boxes**: replace nested cards with rules, alignment, and surface tone.
- **Readable long-form**: use a serif for paragraphs; keep Special Elite for labels/buttons/nav.

## 4. Tokens

All colors, shadows, radii and fonts come from `public/css/tokens.css`. Do not invent new hex values in page CSS.

### Light — "daylight paper"

| Token | Value | Use |
|---|---|---|
| `--paper-0` | `#f4f1e8` | page background |
| `--paper-1` | `#fbf8f1` | sheet/card |
| `--paper-2` | `#efe9dd` | recessed surface |
| `--ink` | `#3f2b22` | primary text |
| `--ink-soft` | `#6f5649` | secondary text (AA) |
| `--ink-faint` | `#8b7161` | non-essential microcopy only |
| `--accent` | `#8a5a44` | buttons/links |
| `--accent-strong` | `#6e4231` | hover/active |
| `--on-accent` | `#fbf8f1` | text on accent |
| `--line` | `rgba(78,48,32,.14)` | hairlines |
| `--line-strong` | `rgba(78,48,32,.28)` | control borders |
| `--rule` | `rgba(178,58,46,.35)` | red margin |
| `--input` | `#fffdf8` | inputs |
| `--highlight` | `rgba(190,140,60,.12)` | selection/attention wash |
| `--focus` | `#9a5b3f` | focus ring |

### Dark — "midnight ink"

| Token | Value | Use |
|---|---|---|
| `--paper-0` | `#14100d` | page background |
| `--paper-1` | `#1d1814` | sheet/card |
| `--paper-2` | `#251f1a` | recessed surface |
| `--ink` | `#f2e7d7` | primary text |
| `--ink-soft` | `#c7b3a0` | secondary text |
| `--ink-faint` | `#9d8774` | non-essential microcopy |
| `--accent` | `#d3a17b` | buttons/links |
| `--accent-strong` | `#e7b992` | hover/active |
| `--on-accent` | `#1a1410` | text on accent |
| `--line` | `rgba(242,231,215,.12)` | hairlines |
| `--line-strong` | `rgba(242,231,215,.24)` | control borders |
| `--rule` | `rgba(255,120,100,.4)` | red margin |
| `--input` | `#241e19` | inputs |
| `--highlight` | `rgba(255,190,120,.08)` | wash |
| `--focus` | `#e0b58a` | focus ring |

Shadows are soft and few: `--shadow-sm`, `--shadow-md`. In dark mode shadows are deeper and almost black.

## 5. Type

| Role | Family | Notes |
|---|---|---|
| UI labels, buttons, nav | `Special Elite` | uppercase sparingly; 0.72–0.85rem |
| Long-form paragraphs | `Newsreader`, Georgia, serif | 0.95–1.05rem, line-height 1.7 |
| Handwritten letters/ledes | `Caveat`, `Atma` | 1.2–1.6rem |
| Display headings | `Amatic SC` | 2–4rem, letter-spacing 0.5–1px |
| Numbers/stats | `Special Elite`, tabular | `font-variant-numeric: tabular-nums` |

Do not use more than these. Do not use gradient text. Do not use letter-spacing above 3px except the wordmark.

## 6. Icons

Use the local sprite: `/assets/icons.svg#<name>`. No emoji in controls.

```html
<svg class="icon" aria-hidden="true"><use href="/assets/icons.svg#copy"></use></svg>
```

- 24×24 viewBox, 1.6px stroke, round caps, `currentColor`.
- Icon-only buttons need `aria-label` and a visible focus ring.
- Available: `sun moon mail link settings logout refresh import copy image share archive trash search arrow-right check x chevron-down lock user pen`.

Keep the postage stamp and wax-seal feel through shape and placement, not emoji.

## 7. Components

- **Nav**: wordmark left; quiet links; theme toggle; one solid CTA. No pill clusters.
- **Buttons**: 6px radius, 2px border, solid accent only for primary; icon + label; min-height 40px. Hover changes surface, focus-visible shows ring, disabled is unmistakable.
- **Inputs**: 2px border, input surface, 6px radius, label above, hint below, error text directly under the field.
- **Cards**: one surface level. Use a hairline rule or a stamp detail, not nested borders.
- **Stats**: keep postal-stamp shapes, but calm the perforation noise and use tabular numbers.
- **Letter cards**: preview + date + session; unread indicated by a small red seal, not a thick generic left border. Whole card is a button with keyboard support.
- **Modal**: paper sheet; header, scrollable letter, footer, actions. Mobile: full-height sheet, actions in a 3/2 grid (already fixed — keep it).
- **Import**: dashed drop zone, file name, preview count, progress, clear result. No fake stepper.
- **Toast**: one at a time visually, short, bottom-center, no confetti.
- **Empty states**: a line of copy, one action. No giant illustrations.

## 8. Dark mode

- `public/js/theme.js` runs in `<head>` before CSS, sets `html[data-theme]` from `localStorage` or `prefers-color-scheme`.
- Toggle: `<button class="theme-toggle" data-theme-toggle aria-label="Switch theme">` with sun/moon icons. Same button pattern everywhere.
- Persist under `urochithi-theme` (`light`/`dark`).
- Letter pages follow the stored/system theme. No toggle on the public letter page (keeps it uncluttered).
- Every page must be checked in both themes. No pure `#000` or `#fff`; no unstyled white inputs in dark.

## 9. Accessibility and polish

- WCAG AA: 4.5:1 for body text, 3:1 for control borders.
- Visible `:focus-visible` on every interactive element.
- 40px minimum touch targets.
- `prefers-reduced-motion`: disable transforms/transitions.
- Labels are real `<label>`s; icon-only buttons have `aria-label`.
- Do not remove the existing API logic. Presentation only.

## 10. File ownership (do not edit outside your group)

- **Lead**: `public/css/tokens.css`, `public/js/theme.js`, `public/assets/icons.svg`, `docs/ui-direction.md`, `netlify/lib/render.mjs` head.
- **Builder A (static pages)**: `public/index.html`, `public/signup.html`, `public/login.html`, `public/onboard.html`, `public/404.html`, `public/css/app.css`.
- **Builder B (app)**: `public/dashboard.html`, `public/settings.html`, `public/css/dashboard.css`, `public/js/dashboard.mjs`, `public/js/settings.mjs`.
- **Builder C (letter)**: `public/css/letter.css`, body markup inside `netlify/lib/render.mjs` (coordinate the head with the lead).
- **Reviewer**: read-only screenshots + findings.

## 11. Acceptance

- Light and dark, 1440×900 and 390×844.
- Landing, signup, login, dashboard, letter reader, import, settings, onboard, letter page, 404.
- No horizontal scroll at 360px.
- No emoji controls, no purple/gradient/glow, no nested boxes, no dead buttons.
- `npm run check` and `npm test` still pass.
- Existing flows unchanged: signup, login, send, read, import, settings.


## Legibility baseline

The site sets `html { font-size: 112.5% }` (18px by default). Keep it there; it respects the reader's browser size while making the typewriter UI comfortable.

- Body copy stays at `1rem` or larger. UI labels and metadata should be `0.7rem` or larger; the preferred range is `0.72–0.8rem`.
- Do not add new microcopy below `0.7rem`. If a detail is that small, remove it, move it into a dialog, or make it a real line of text.
- Letter cards show date, preview, and the read action only. Session ids and word/character counts belong in the reader/detail view.
- On phones, hide the long onboarding table of contents and the reader's session id; the section headings and the letter are enough.
- Verify the whole page at 1440, 390, and 360 in both themes after any type change.
