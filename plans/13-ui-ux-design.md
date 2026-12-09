# 13 — UI / UX Design

## Context

Three different people use this product:

| Who | Device | What they need |
|---|---|---|
| Master admin | Laptop | See everything at once, act fast, no mistakes |
| Admin (seller) | **Phone and laptop** | Add products quickly, see orders and money due, simple words |
| Customer (buyer) | **Phone** (opened from WhatsApp) | Fast pages, big photos, easy checkout |

The panels share **one design system**. The storefront uses the **same components**, styled by each store's theme.

---

## 1. Design rules

1. **One main action per screen.** It is the coloured button at the top right (or the sticky bottom bar on phones).
2. **Plain words.** "Money to collect", not "Accounts receivable". "Products used 27 of 30", not "Quota utilisation".
3. **Show the next step.** Every empty list has a short line and a button ("No products yet · Add your first product").
4. **Never lose work.**
   - Sticky save bar.
   - A warning before leaving with unsaved changes.
   - Undo after deleting a photo (5-second toast).
5. **Fast feeling.**
   - Skeletons while loading.
   - Optimistic updates for small actions (reorder, toggle) with a rollback on error.
6. **Safe by design.**
   - Risky actions use a confirm dialog with the real name ("Delete Cotton Kurti?").
   - Very risky ones (delete store, change DB keys) ask you to type the name and give an OTP.
7. **Phone first** for the storefront and the admin panel. Tap targets ≥ 44 px. No hover-only actions.
8. **Accessible:** WCAG 2.2 AA contrast, keyboard use everywhere (including drag and drop), focus rings, labels, and `aria-live` for toasts.

---

## 2. Panel layout (master + admin)

Reused from the reference `components/admin/AdminShell`, `Sidebar` and `Topbar`, then improved.

```
┌──────────────┬───────────────────────────────────────────────────────────┐
│ [logo]       │ ☰  Orders › ABC/26-27/00042         🔍 Ctrl+K   🔔  (R) ▾ │  topbar
│ Store ▾      ├───────────────────────────────────────────────────────────┤
│              │  Page title                         [ secondary ] [ MAIN ] │
│ OVERVIEW     │  short description                                         │
│  Dashboard   │ ┌───────────────────────────────────────────────────────┐ │
│ SELL         │ │ Filters · Search                    Saved views ▾     │ │
│  Orders  12  │ ├───────────────────────────────────────────────────────┤ │
│  Customers   │ │ table / cards …                                        │ │
│  Accounts    │ │                                                        │ │
│ CATALOG      │ └───────────────────────────────────────────────────────┘ │
│  Products    │                                       ‹ 1 2 3 … ›  25 ▾   │
│  Inventory   │                                                           │
│ …            │                                                           │
│ Plan: 27/30  │                                                           │
└──────────────┴───────────────────────────────────────────────────────────┘
```

- **Sidebar:**
  - Grouped and built from `NAV_CONFIG` (only allowed items).
  - Badges show counts ("Orders 12" = to confirm).
  - On phones it becomes a drawer.
  - At the bottom: a small **plan usage** chip for admins.
- **Topbar:**
  - Breadcrumbs (only the last one on phones).
  - **Ctrl+K command palette:** jump to any page, or search orders / customers / products by number, name or mobile.
  - Notifications (renewal, failed WhatsApp, storage warnings).
  - The user menu.
- **Store switcher** (admin with more than one store), and a **"Viewing as admin" red banner** for the master.

---

## 3. Components (`components/ui`, `components/panel`)

Start from the reference admin pieces, typed and cleaned up, and add the ones it lacks.

| Component | Source | Notes |
|---|---|---|
| Button, IconButton | reference `ui/Button` | variants: primary, secondary, ghost, danger; loading state |
| FormField (text, textarea, select, toggle, password) | reference `FormField` | + zod error mapping, hint, character count |
| Modal, ConfirmDialog (type-to-confirm) | reference | focus trap, Esc closes, returns focus |
| Toast | reference `Toast` | + `aria-live`, undo action |
| Skeleton, LoadError (Retry) | reference | |
| OtpInput | reference `OtpDigitsInput` | paste, auto-advance, `one-time-code` |
| PageHeader, StickySaveBar | reference `PageHeader` + **new** | |
| **DataTable (server-side)** | new (the reference one only works in the browser) | URL-synced filters/sort/page, row selection, bulk bar, column show/hide, Excel export of the filtered set |
| **Drawer, Tabs, Badge, EmptyState, UsageBar, Stat card** | **new** (the reference writes these inline) | |
| **ColorGallery** (drag-drop photos) | **new** | dnd-kit sortable, ⋯ menu Move first/last/Delete ([08](08-product-catalog.md#4-photos-only-on-level-1-values-usually-color)) |
| **VariantTreeEditor** | **new** | levels, nodes, price inheritance hints, drag to reorder |
| **CommandPalette** | **new** | Ctrl+K |
| **AddressForm, GstinInput, MoneyInput, PhoneInput** | **new** | India-ready: state list with GST codes, ₹ with Indian commas, +91 |
| **ThemePreview** | reference `ThemePreview` idea | live store preview in a frame |
| Charts (line, bar, donut) | chart.js (reference) | same colors as the theme |

Use the `cn()` helper (clsx + tailwind-merge, as in the reference `lib/utils.js`) **everywhere**, not template strings.

---

## 4. Design tokens and per-store theme

- **Panels** use one fixed brand theme (light + dark), so sellers always recognise the tool.
- **Every storefront** uses its own theme from `store_settings.theme`:

```jsonc
{
  "preset": "clean",
  "mode": "light",                       // light | dark
  "colors": { "primary": "#1F6FEB", "accent": "#F59E0B" },
  "advanced": { "background": "#FFFFFF", "surface": "#F7F8FA", "border": "#E5E7EB" },
  "font": "Poppins",                     // must be one of FONT_LIST
  "fontScale": 1.0,                      // 0.875 – 1.25, step 0.0625
  "radius": "soft"                       // sharp | soft | round
}
```

**How it becomes CSS:**

- `lib/shared/themeVars.ts` turns it into CSS variables (`--color-primary`, `--color-primary-rgb`, `--font-sans`, `--font-scale`, `--radius-*`). This is the same idea as the reference `lib/themeVars.js`.
- The store layout puts the variables on `<html style>` **on the server**, so the first paint is right (no flash).
- **Text colors are worked out for contrast.** Text on primary is black or white, whichever reads better. `muted` text is nudged until ≥ 4.5 : 1 (reference `lib/themeContrast.js`).
- **Only safe values are allowed:** colors must match `#RRGGBB`, the font must be in the list, and the numbers must be in range. Nothing is put into CSS as free text.

**Fonts:**

- About **10 fonts** are set up with `next/font/google` (self-hosted at build time, `preload: false`, `display: swap`).
- Each font gives a CSS variable, and the store layout picks one with `--font-sans: var(--font-poppins)`.
- The browser only downloads the font files the page really uses. So there are no calls to Google from the buyer's browser, and almost no layout jump.

**Font size:**

- `html { font-size: calc(16px * var(--font-scale)) }`. Everything uses `rem`, so the whole store grows or shrinks together.
- In settings, the **A− / A+** buttons and a slider show the % (87.5 % … 125 %).

---

## 5. Key screens (wireframes)

### Admin: Products list (phone)

```
┌─────────────────────────────┐
│ Products          [ + Add ] │
│ 27 of 30 used ▓▓▓▓▓▓▓▓▓░    │
│ 🔍 Search SKU or title      │
│ [All] [Active] [Draft] [Low]│
├─────────────────────────────┤
│ [img] Cotton Kurti          │
│       KRT-101 · ₹450–490    │
│       ● ● ●  Stock 45  ✓    │
├─────────────────────────────┤
│ [img] Silk Saree            │
│ …                           │
└─────────────────────────────┘
```

### Admin: Orders board (laptop): a table with saved views

- **Views:** To confirm (12) · To pack · To dispatch · Unpaid · All.
- **Each row:** bill no., customer, total, status chip, payment chip, WhatsApp ✔✔, and a ⋯ menu.
- Clicking a row opens the **order drawer** from the right (no page change). It has quick buttons: Confirm · Record payment · Download bill.

### Customer: product page (phone)

```
┌─────────────────────────────┐
│ ←  Store         🔍   🛒 3   │
│ ┌─────────────────────────┐ │
│ │        photo 1/4        │ │  swipe
│ └─────────────────────────┘ │
│ Cotton Kurti                │
│ ₹450 – ₹490  + GST          │
│ Color: Red                  │
│ (●) (●) (●)                 │
│ Size:  [S] [M] [L] [X̶L̶]     │
│ Qty:  [ − ]  10  [ + ]      │
│ Description …               │
├─────────────────────────────┤
│ ₹4,500   [ Add to cart ]    │  sticky
└─────────────────────────────┘
```

### Customer: checkout (phone)

- A step bar at the top (① ② ③ ④). One column, big inputs.
- Each finished step folds into a short summary with "Edit".
- The total is always visible at the bottom.

---

## 6. Motion and feedback

- **Motion:** short and quiet, 150–200 ms, for drawers, toasts and reorder. It respects `prefers-reduced-motion`.
- **Feedback:**
  - Every button that calls the server shows a spinner and blocks double clicks.
  - Every error says **what happened and what to do** ("Storage full. Delete photos or ask for more space.").

## 7. Quality checks

- axe-core accessibility checks in Playwright on the main pages of each surface.
- Visual snapshots of key components (light/dark, 2 themes, phone/desktop) to catch layout breaks.
- A Lighthouse budget for the storefront ([09-storefront.md](09-storefront.md#speed-and-seo)).
