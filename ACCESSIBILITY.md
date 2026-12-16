# Accessibility Conformance Report

**Product:** Course Flashcards (interactive study webtool)
**Version / files:** `index.html`, `styles.css`, `app.js`, `data/`, `assets/`
**Report date:** 2026-08-17 (updated from 2026-07-09 for the confidence-sort feature)
**Evaluator:** Eric McKee, Paul and Virginia Engler College of Business, West Texas A&M University
**Standards evaluated:**
- **WCAG 2.2 Level AA** (primary; the current W3C Recommendation)
- **WCAG 2.1 Level AA**, including **4.1.1 Parsing** (the standard adopted by the U.S. Department of Justice's 2024 ADA Title II rule)

**Evaluation methods:**
- Manual source-code review of all HTML/CSS/JS against the W3C WCAG 2.1 and 2.2 Recommendations.
- Keyboard-only walkthrough (tab order, focus visibility, flip/next/prev and the ←/→/Space/1/2/3 shortcuts).
- Programmatic contrast-ratio calculation (WCAG relative-luminance formula) for every text/background and non-text/background pair, in **both light and dark themes**.
- Screen-reader semantics review of the rendered accessibility tree (landmarks, roles, names, `aria-live` status and card regions, `aria-pressed` theme toggle).

**Conformance result:** The webtool **conforms to WCAG 2.2 Level AA** and **conforms to WCAG 2.1 Level AA** (including 4.1.1 Parsing).

Status values: **Supports** = meets the criterion · **Partially Supports** = meets with minor exceptions · **Does Not Support** = fails · **Not Applicable** = no relevant content.

---

## Table 1 — WCAG 2.1 Level A & AA criteria relevant to this tool

| SC | Name | Level | Status | Notes |
|----|------|-------|--------|-------|
| 1.1.1 | Non-text Content | A | Supports | University seal has descriptive `alt`; the theme-toggle emoji is paired with a visible text label ("Dark"/"Light") so it is not the sole information; the decorative card-side glyph container is `aria-hidden="true"`. No `<canvas>` or images convey content. |
| 1.3.1 | Info and Relationships | A | Supports | Semantic landmarks (`header[role=banner]`, `main#main`, `footer`→contentinfo); `h1` page title; each `<select>` has an explicit `<label for>`; control groups use `<section aria-label>`; live status uses `aria-live`. |
| 1.3.5 | Identify Input Purpose | AA | Not Applicable | No fields collect personal user information (autocomplete-relevant data); the two inputs are course/module `<select>` menus. |
| 1.4.1 | Use of Color | A | Supports | "Easy" / "Medium" / "Hard" self-rating state is conveyed by button text labels and the running "Easy: n / Medium: n / Hard: n" counter, not color alone; the "Sort by confidence" order is a labelled `<select>` with visible text options, not a color-coded indicator. |
| 1.4.3 | Contrast (Minimum) | AA | Supports | All text pairs computed ≥ 4.5:1 in both themes. Lowest measured: muted text `#5b6472` on `#f4f5f7` = **5.48:1** (light); dark-theme muted `#a4adbd` on `#1f242e` = **6.88:1**. See Appendix A. |
| 1.4.4 | Resize Text | AA | Supports | Fully fluid layout; `rem`/`%` sizing; controls are `width:100%`. No loss of content at 200% zoom. |
| 1.4.10 | Reflow | AA | Supports | Single-column responsive layout (`max-width:760px`, viewport meta present); dropdowns collapse to one column below 560px; no horizontal scroll at 320 CSS px. |
| 1.4.11 | Non-text Contrast | AA | Supports | Interactive `<select>`/`<button>` boundaries use a dedicated `--control-border` computed ≥3:1 vs both surface and page (`#7f8794` = **3.62:1** light; `#6b7385` = **3.27:1** dark). Focus ring, accent, and the easy/medium/hard rating borders all exceed 3:1. See Appendix A. |
| 2.1.1 | Keyboard | A | Supports | All controls are native (`select`, `button`) and fully keyboard-operable; global shortcuts (←/→ navigate, Space/Enter flip, 1 = Easy, 2 = Medium, 3 = Hard) supplement but do not replace focusable controls. |
| 2.1.2 | No Keyboard Trap | A | Supports | Standard tab order; nothing captures focus; keydown handler defers to focused buttons and ignores keystrokes while a `<select>` is focused. |
| 2.4.1 | Bypass Blocks | A | Supports | ARIA landmarks present **and** a "Skip to main content" link (first focusable element, revealed on focus) targets `#main`. |
| 2.4.3 | Focus Order | A | Supports | DOM order is meaningful: skip link → banner → title → theme toggle → course/module selects → card → navigation → mark buttons → utilities → footer. |
| 2.4.6 | Headings and Labels | AA | Supports | Descriptive `h1`, labelled selects, and `aria-label` on each control group. |
| 2.4.7 | Focus Visible | AA | Supports | `:focus-visible { outline: 3px solid var(--focus); outline-offset: 2px }` gives a high-contrast ring (`#1a3c9c` light / `#8db0ff` dark) on all interactive elements. |
| 3.1.1 | Language of Page | A | Supports | `<html lang="en">`. |
| 3.2.1 / 3.2.2 | On Focus / On Input | A | Supports | No context changes on focus; changing course/module only updates the deck in place; no auto-submit or new window. |
| 3.3.1 / 3.3.2 | Error Identification / Labels or Instructions | A | Supports | No free-text entry to validate; both inputs are bounded `<select>` menus with visible labels; a footer note explains the keyboard shortcuts. |
| 4.1.1 | Parsing | A | Supports | Valid HTML5, unique `id`s, well-formed nesting. Per the W3C 2.1 erratum this SC "should be considered as always satisfied for any content using HTML or XML." Retained here because WCAG 2.1 includes it. |
| 4.1.2 | Name, Role, Value | A | Supports | Native controls expose name/role/value; the theme toggle is a `<button>` with `aria-pressed` reflecting the current mode; disabled study controls expose the `disabled` state. |
| 4.1.3 | Status Messages | AA | Supports | The status bar (`#status`) is `aria-live="polite"`, announcing position and Easy/Medium/Hard counts; the card face (`#cardText`) is `aria-live="polite"` so flipping announces the revealed side without moving focus. |

---

## Table 2 — New in WCAG 2.2 (delta over 2.1)

| SC | Name | Level | Status | Notes |
|----|------|-------|--------|-------|
| 2.4.11 | Focus Not Obscured (Minimum) | AA | Supports | No sticky/overlapping UI; a focused element is never hidden by author content. |
| 2.4.12 | Focus Not Obscured (Enhanced) | AAA | Supports | (Beyond AA target) — same basis as 2.4.11. |
| 2.4.13 | Focus Appearance | AAA | Supports | (Beyond AA target) — 3px solid ring with 2px offset around the whole control. |
| 2.5.7 | Dragging Movements | AA | Supports | No dragging-based operation exists; every action is a single click/tap or key press. |
| 2.5.8 | Target Size (Minimum) | AA | Supports | All buttons are `min-height:44px`; the flashcard target is ≥240px tall; the `<select>` menus and native controls meet ≥24×24 CSS px. |
| 3.2.6 | Consistent Help | A | Not Applicable | Single-page tool with no help/contact mechanism to keep consistent across pages. |
| 3.3.7 | Redundant Entry | A | Not Applicable | No multi-step process; no information is entered more than once. |
| 3.3.8 | Accessible Authentication (Minimum) | AA | Not Applicable | No login or authentication of any kind; progress is stored locally in the browser. |
| 3.3.9 | Accessible Authentication (Enhanced) | AAA | Not Applicable | No authentication. |
| 4.1.1 | Parsing | — | *Removed in 2.2* | Removed from WCAG 2.2. Still evaluated above for WCAG 2.1 (Supports). |

---

## Remediation applied in this audit

The tool was already substantially conformant (native controls, labelled selects, `:focus-visible` ring, `aria-live` status, `aria-pressed` toggle). The 2.2 audit added:

1. **Skip link (2.4.1).** Added a "Skip to main content" anchor as the first focusable element (`index.html`), with `id="main"` on `<main>` and a focus-revealed style in `styles.css`.
2. **Non-text contrast (1.4.11).** Introduced a `--control-border` token used by `<select>` and base `<button>` boundaries, at `#7f8794` (light, 3.62:1) and `#6b7385` (dark, 3.27:1); nudged the "Needs review" border from `#d08a2f` (2.85:1) to `#b8791f` (3.63:1) so every interactive boundary meets ≥3:1.
3. **Status messages (4.1.3).** Added `aria-live="polite"` to the card face (`#cardText`) so flipping a card announces the revealed side without moving focus.

**2026-08-17 update — confidence-based sort feature.** The binary "Knew it / Needs review" self-rating was replaced with a 3-level "Easy / Medium / Hard" rating, plus a labelled "Sort by confidence" `<select>` (Hardest first / Medium first / Easiest first / No sorting) that reorders the deck and persists per module. Accessibility review of the change:
- New rating buttons (`#easyBtn`/`#mediumBtn`/`#hardBtn`) keep the existing `min-height:44px` target size (2.5.8) and text-label pattern (1.4.1) — no reliance on color alone.
- The sort-order control uses the same labelled `<select>` pattern as the course/module pickers (1.3.1, 2.4.6) rather than a color- or icon-only toggle.
- New `--medium-border` token (`#96790f` light / `#cfae35` dark) was tuned to clear the ≥3:1 non-text contrast threshold (1.4.11); see updated Appendix A.
- Keyboard shortcuts changed from K/J to 1/2/3, updated in the footer hint and Table 1 (2.1.1); the existing guard that ignores keystrokes while a `<select>` is focused (2.1.2) already covers the new sort dropdown.
- Status counters and live-region behavior (4.1.3) were extended from two counts to three, same `aria-live="polite"` container.

No changes were made to the tool's card-flip mechanics, layout, or institutional branding.

---

## ADA statement

The U.S. Department of Justice's April 2024 final rule under **ADA Title II** adopts **WCAG 2.1 Level AA** as the technical standard for web content of state and local government entities. This webtool meets WCAG 2.1 Level AA and the current **WCAG 2.2 Level AA** superset, and therefore satisfies that technical standard. This report may be retained as the accessibility compliance record for the tool.

## Appendix A — Measured contrast ratios (AA threshold 4.5:1 text, 3:1 non-text)

| Element | Foreground | Background | Ratio | Result |
|---------|-----------|-----------|-------|--------|
| Body text (light) | `#1f2430` | `#f4f5f7` | 14.23 | Pass |
| Body text on card (light) | `#1f2430` | `#ffffff` | 15.52 | Pass |
| Muted text (light) | `#5b6472` | `#f4f5f7` | 5.48 | Pass |
| Accent/Flip button text (light) | `#ffffff` | `#2f5fd0` | 5.72 | Pass |
| "Easy" button text (light) | `#1f5b30` | `#e3f3e6` | 7.02 | Pass |
| "Hard" button text (light) | `#7a4a10` | `#fdeee0` | 6.57 | Pass |
| "Medium" button text (light) | `#6b5710` | `#fdf6de` | 6.48 | Pass |
| "Medium" button text (dark) | `#ecd98f` | `#3a3419` | 8.84 | Pass |
| Body text (dark) | `#e7ebf2` | `#14171d` | 15.01 | Pass |
| Muted text (dark) | `#a4adbd` | `#1f242e` | 6.88 | Pass |
| Accent button text (dark) | `#0c0f14` | `#5b86e8` | 5.50 | Pass |
| Control border, non-text (light) | `#7f8794` | `#ffffff` | 3.62 | Pass (≥3:1) |
| Control border, non-text (dark) | `#6b7385` | `#1f242e` | 3.27 | Pass (≥3:1) |
| "Hard" border, non-text (light) | `#b8791f` | `#ffffff` | 3.63 | Pass (≥3:1) |
| "Medium" border, non-text (light) | `#96790f` | `#ffffff` | 4.17 | Pass (≥3:1) |
| "Medium" border, non-text (dark) | `#cfae35` | `#1f242e` | 7.23 | Pass (≥3:1) |
| Focus ring, non-text (light) | `#1a3c9c` | `#f4f5f7` | 8.87 | Pass (≥3:1) |
