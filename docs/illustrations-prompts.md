# LendLoop illustration prompt pack (Nano Banana / Google)

Generate these on your own Google account, save them with the **exact file names** below into
`public/illustrations/`, then run `npm run illustrations:sync` and refresh the app.

The UI already has slots wired for every image and the current set is included in
`public/illustrations/` as transparent-background PNGs (1400×1400, ≈7 MB total, registered in
`src/lib/illustration-manifest.ts`). The paper background is cut out of every image, so the artwork
is placed borderless directly on the page — no frame or tile background. Keep this pack to
regenerate the artwork or add new pieces; the app falls back to its icon/loop-card UI for any
asset that is not present.

Until you add or replace a file, the app keeps rendering whatever the manifest currently lists.
After changing files, run `npm run illustrations:sync`.

## Global settings

- **Aspect ratio:** `1:1` for every asset
- **Resolution:** highest available (2K preferred, 1K is fine)
- **Format:** PNG (`.png`)
- **Output folder:** `public/illustrations/` in this repo

## Style prefix — paste this before every subject

```text
Hand-drawn ink spot illustration, editorial sketch style, fine black ink line art with cross-hatching and stippled shadows, monochrome ink black (#1c1917) and soft cool-gray washes, with deep forest green (#0f6b4f) as the main brand accent color filling the key objects and small burnt orange (#c2410c) highlights used sparingly on one or two details. Flat warm off-white paper background (#f6f4ef), completely plain and uniform to the edges. Minimalist editorial tech aesthetic, thoughtful negative space, subject centred with at least 12% empty margin on all sides, clean confident linework, no text, no letters, no numbers, no logos, no watermark, no signature, no border, no frame, no perspective grid, no photorealism, no 3D render, no glossy gradients.
```

**Palette (exact app colors):**

| Role | Hex | Use |
| --- | --- | --- |
| Brand green | `#0f6b4f` | Fills the main object(s) — this is the only large colour area |
| Burnt orange accent | `#c2410c` | One or two small accents only (a handle, a flag, a leaf, a trigger) |
| Ink black | `#1c1917` | Linework and hatching |
| Warm paper | `#f6f4ef` | Plain background (matches the app's `bg-paper`) |

Keep each image to roughly **70% paper / 20% ink & gray / 10% green + orange** so the set feels
like one editorial series rather than eight separate posters.

## The eight assets

### 1. `hero-neighbours.png` — public landing hero (large square tile)

```text
[STYLE PREFIX]

Subject: a friendly neighbourhood tool handoff. Two neighbours stand on either side of a low wooden garden fence; one is passing a cordless power drill across the fence to the other. An open toolbox with a claw hammer, a wrench and a measuring tape sits at their feet. Behind them, a small house with a pitched roof, one round leafy tree and two potted plants. Colour the cordless drill body, the toolbox body and the house roof deep forest green (#0f6b4f); add small burnt orange (#c2410c) accents on the toolbox handle, the drill trigger and two leaves. Everything else is black ink linework with gray hatching. Warm, welcoming, handshake-like composition centred in the square.
```

### 2. `step-list.png` — "How it works" step 1 + empty category filter

```text
[STYLE PREFIX]

Subject: an organised wall-mounted pegboard for tools, seen straight on. Hanging neatly on hooks: a cordless drill, a claw hammer, a handsaw, an adjustable wrench, a pair of pliers and a paintbrush, with one empty hook waiting to be filled. Colour the pegboard panel and the drill deep forest green (#0f6b4f); add small burnt orange (#c2410c) accents on two tool handles and the empty hook. Black ink linework and gray hatching for the other tools. Keep everything inside the middle band of the square so a 4:3 crop still shows every tool.
```

### 3. `step-request.png` — "How it works" step 2

```text
[STYLE PREFIX]

Subject: a large paper wall calendar with a simple grid of squares, a hand holding a pencil circling a three-day date range, and a small cordless drill leaning against the calendar with a folded camping tent beside it. No numbers or words on the calendar, only grid squares and a hand-drawn circle. Colour the calendar header strip and the tent deep forest green (#0f6b4f); add burnt orange (#c2410c) only for the pencil and the circled date marks. Everything else is black ink linework with gray hatching. Keep the calendar, hand and tools inside the middle band of the square so a 4:3 crop keeps the story readable.
```

### 4. `step-return.png` — "How it works" step 3 + admin "all clear" empty state

```text
[STYLE PREFIX]

Subject: two hands passing a cordless drill back to each other, wrapped by one bold circular looping arrow that forms a closed loop, with a small round badge holding a check mark resting on the loop. Colour the looping arrow and the drill deep forest green (#0f6b4f); use burnt orange (#c2410c) only for the check mark badge and the drill trigger. Black ink linework and gray hatching for the hands and the drill details. Friendly and tidy, centred inside the middle band of the square so a 4:3 crop keeps the full loop visible.
```

### 5. `empty-toolbox.png` — empty states (public board, Browse tools, My listings)

```text
[STYLE PREFIX]

Subject: an open, empty wooden toolbox seen from a three-quarter angle, lid propped open, with nothing inside except a few hand-drawn dust motes drifting out. A claw hammer, a screwdriver and a measuring tape lean against the outside of the box. Colour the toolbox body deep forest green (#0f6b4f); add burnt orange (#c2410c) accents on the screwdriver handle and the toolbox latch. Black ink linework and gray hatching for everything else. Gentle, hopeful mood, plenty of empty paper around the object, centred in the square.
```

### 6. `request-inbox.png` — empty states (My requests, Incoming requests, automation log)

```text
[STYLE PREFIX]

Subject: a rounded neighbourhood mailbox on a short post with its door open, a folded request note peeking out, a small cordless drill leaning against the post, and two small hand-drawn notification sparkles above the mailbox. Colour the mailbox deep forest green (#0f6b4f); add burnt orange (#c2410c) only on the raised mailbox flag and the edge of the note. Everything else is black ink linework with gray hatching. Cheerful, compact silhouette centred in the square with generous margin.
```

### 7. `admin-workbench.png` — admin console header + admin empty states (shown small, ~112px)

```text
[STYLE PREFIX]

Subject: a tidy workshop workbench with a clipboard holding a simple checklist of ticked lines, a mug, a small bench vice, and a hammer and wrench hanging crossed on the wall above. A shield badge with a check mark leans against the clipboard. Colour the shield badge, the clipboard backing and the vice body deep forest green (#0f6b4f); add burnt orange (#c2410c) accents only on the mug and one tool handle. Black ink linework and gray hatching for everything else. Bold, simple shapes with a strong silhouette that stays readable at small sizes; centred in the square with generous margin.
```

### 8. `signin-spot.png` — sign-in / sign-up page (shown small, ~112px)

```text
[STYLE PREFIX]

Subject: a friendly hand holding an oversized house key with a loop-shaped keyring, a small potted plant beside it and the corner of a toolbox peeking in from below. Colour the loop-shaped keyring and the plant pot deep forest green (#0f6b4f); add burnt orange (#c2410c) only on a small key tag. Black ink linework and gray hatching for the hand, key and leaves. Simple, bold, welcoming, readable at small sizes, centred in the square.
```

## After generating

1. Save each image to `public/illustrations/` using the exact names above (`hero-neighbours.png`,
   `step-list.png`, `step-request.png`, `step-return.png`, `empty-toolbox.png`,
   `request-inbox.png`, `admin-workbench.png`, `signin-spot.png`). The current set was generated on
   a warm paper background and then cut out to transparent PNGs (flood-fill from the borders so
   interior whites stay opaque, with a softly feathered ink rim). `.webp` / `.jpg` also work, but a
   transparent background is strongly preferred now that images render without tiles or borders.

   To repeat the cutout on new JPEGs: `python scripts/illustrations-cutout.py` (needs Python with
   `pillow`, `numpy` and `scipy`; writes `<name>.png` next to each `*.jpg`/`*.jpeg` and leaves
   existing PNGs untouched), then `npm run illustrations:sync`.
2. Run:

   ```bash
   npm run illustrations:sync
   ```

   This scans the folder and regenerates `src/lib/illustration-manifest.ts`. The dev server picks
   it up immediately. The app switches to the artwork automatically; no component edits needed.
3. Re-run the Playwright suite (`npm run test:e2e`) to refresh `docs/screenshots/` with the new
   artwork, then commit.

## Where each asset appears

| Asset | Public page | Authenticated / admin |
| --- | --- | --- |
| `hero-neighbours.png` | Hero (square tile, floating reminder + Trusted Lender chips) | — |
| `step-list.png` | "How it works" card 1; empty category filter on Browse tools | Category filter with no matches |
| `step-request.png` | "How it works" card 2 | — |
| `step-return.png` | "How it works" card 3 | Admin → Automation "Nothing needs attention" |
| `empty-toolbox.png` | "No tools are available right now" | Empty Browse board; empty My listings |
| `request-inbox.png` | — | Empty My requests, Incoming requests, automation log |
| `admin-workbench.png` | — | Admin console header, "Admins only" screen, empty loans / listings |
| `signin-spot.png` | Sign-in and sign-up pages | — |
