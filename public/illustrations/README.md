# Illustration drop folder

Put the Nano Banana spot illustrations here using the exact base names below, then run:

```bash
npm run illustrations:sync
```

The eight illustrations are included as transparent-background PNGs (`*.png` — 1400×1400, paper
background removed with interior whites kept opaque). They are rendered borderless at larger sizes:
public hero, “How it works” cards, sign-in/sign-up pages, empty states and the admin console header.
`.webp`, `.jpg` and `.avif` are also supported; if you drop in JPEGs they keep their paper background.

| File | Used on |
| --- | --- |
| `hero-neighbours.png` | Public landing hero |
| `step-list.png` | Public "How it works" step 1; empty category filter |
| `step-request.png` | Public "How it works" step 2 |
| `step-return.png` | Public "How it works" step 3; admin "Nothing needs attention" |
| `empty-toolbox.png` | Empty public board, Browse tools, My listings |
| `request-inbox.png` | Empty My requests, Incoming requests, automation log |
| `admin-workbench.png` | Admin console header, "Admins only", empty admin panels |
| `signin-spot.png` | Sign-in and sign-up pages |

The full prompt pack (style prefix, palette, one prompt per asset) lives in
[`docs/illustrations-prompts.md`](../../docs/illustrations-prompts.md).
