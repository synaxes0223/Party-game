# Design Switch Implementation Plan

**Goal:** Keep both page designs on one server; each device picks its own.

**Architecture:** Classic stays in `public/`. `public-silly/` holds only the page files the redesign changed or added. A middleware reads the `party-design` cookie and, for `silly`, tries `public-silly/` before falling through to `public/`. One shared script draws the switch.

**Tech Stack:** Node, Express, plain browser JS, `node --test`. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-22-design-switch-design.md`

All paths below are relative to `party-platform-full/party-game-platform/server/` unless they start with `docs/`.

## Global Constraints

- Default is classic: no cookie, or any unknown value, serves classic.
- Cookie: `party-design`, values `classic` | `silly`, `path=/`, one year, `SameSite=Lax`.
- URLs, QR codes and room links do not change. Socket and game logic do not change.
- Labels: `Design` / `Classic` / `Silly`; Chinese `设计` / `经典版` / `搞怪版`.
- The switch appears only on the four start panels, never once a room or the event is joined.
- Apart from the switch, neither design's look or behaviour changes.
- Do not touch or commit the pre-existing uncommitted changes (`package.json`, `package-lock.json`) or untracked files. Never `git add -A`; add by path.
- Do not stop or reuse the servers on ports 3000, 4123 and 4124. For manual checks use another port, and a copy of the server outside the repo so `data/` is not written. Stop only what you started.
- Commit locally; do not push.

## Review Focus

1. Switching designs with cached files: must not mix one design's HTML with the other's CSS/JS (Task 1 test).
2. Unknown or malformed cookie: classic, no error (Task 1 test).
3. A file only in `public/` (e.g. `/shared/session.js`) requested in silly: served from classic (Task 1 test).
4. Path traversal such as `/..%2findex.js` in silly mode: never served (Task 1 test).
5. Switching language on a start panel: switch labels change too (Task 2 browser check).

### Task 1: Serve both designs

**Files:**
- Create: `designs.js`, `public-silly/**`, `test/designs.test.js`
- Modify: `index.js` (the `express.static(... "public")` line), `lanInfo.js`, `test/lanInfo.test.js`

**Interfaces:**
- Produces: `designs.pickDesign(cookieHeader?: string) -> "classic" | "silly"`; `designs.createDesignStatic({ classicDir, sillyDir }) -> express middleware/router`

- [ ] **Step 1:** Fill `public-silly/` with every file under `public/` that `git diff --name-only 774bc01 ee74ca8` lists, content exactly as in `ee74ca8`, same relative paths (`public/host/host.js` -> `public-silly/host/host.js`). Keep `public/` as it is. Fonts are binary: extract with `git archive ee74ca8`, not through a text pipe.
- [ ] **Step 2:** Restore `lanInfo.js` and `test/lanInfo.test.js` from `ee74ca8` (QR viewBox fix, for both designs).
- [ ] **Step 3:** Write failing `test/designs.test.js`, using an Express app on port 0 with the real `public/` and `public-silly/`:
  - `pickDesign`: `undefined`, `""`, `"party-design=xyz"`, `"party-design=%E0%A4%A"`, `"xparty-design=silly"` -> `"classic"`; `"a=1; party-design=silly; b=2"` -> `"silly"`
  - `/host/`, `/player/`, `/christmas/`, `/christmas/admin/` each return `public/`'s index.html without a cookie and `public-silly/`'s with `party-design=silly`
  - `/shared/session.js` with silly -> 200, classic content; `/shared/party.css` -> 200 with silly, 404 without
  - `/host/style.css` response has `Vary: Cookie` and `Cache-Control: no-cache`; sending the classic ETag as `If-None-Match` with the silly cookie -> 200, not 304
  - `/..%2findex.js` with silly -> not 200
- [ ] **Step 4:** Run `node --test test/designs.test.js`; expect failure because `designs.js` is missing.
- [ ] **Step 5:** Implement `designs.js` and use it in `index.js` in place of the `public` static line. Compose two `express.static` instances; parse the cookie by hand.
- [ ] **Step 6:** Run `npm test`; expect all pass.
- [ ] **Step 7:** Commit by path: `Serve both page designs, chosen by cookie`.

### Task 2: The switch on the start panels

**Files:**
- Create: `public/shared/design-switch.js` (one copy, reached from silly by fall-through)
- Modify: `host/index.html`, `player/index.html`, `christmas/index.html`, `christmas/admin/index.html` in both `public/` and `public-silly/`, plus each design's CSS
- Test: `test/designs.test.js`

**Interfaces:**
- Consumes: the `party-design` cookie from Task 1
- Produces: `<div class="design-switch" data-design-switch></div>` slots, filled by `design-switch.js`

- [ ] **Step 1:** Add a failing test: in each of the 8 HTML files there is exactly one `data-design-switch`, it is inside `#screen-start` (host), `#screen-join` (player), `#xmas-join` (christmas) or `#admin-login` (admin), and `/shared/design-switch.js` is loaded after `/shared/i18n.js`.
- [ ] **Step 2:** Add the slots and script tags; run the test; expect pass.
- [ ] **Step 3:** Write `design-switch.js`: a labelled `role="group"` with two `type="button"` buttons; the active one has `aria-pressed="true"`. Clicking the other writes the cookie and calls `location.reload()`; clicking the active one does nothing. Register the Chinese labels through `window.i18n`'s existing API; if a label is already a key with another meaning, use the i18n context form instead of overwriting it.
- [ ] **Step 4:** Style it small and at the bottom of the panel, using each design's existing colours, fonts and buttons. Tap targets at least 44px high; no horizontal overflow at 360px wide.
- [ ] **Step 5:** Run `npm test`; expect all pass.
- [ ] **Step 6:** Browser check on a spare port, all four pages in both designs: switching works both ways, survives a reload, labels follow the language, no console errors. Then a host in silly and a player in classic join the same room, and the switch is gone on both after that.
- [ ] **Step 7:** Commit by path: `Let each device pick classic or silly design`.
