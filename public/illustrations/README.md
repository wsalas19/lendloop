# Illustration drop folder

Put the Nano Banana spot illustrations here using the exact base names below, then run:

```bash
npm run illustrations:sync
```

The sync script regenerates `src/lib/illustration-manifest.ts`, and the app picks the artwork up
automatically. `.png`, `.webp`, `.jpg` and `.avif` are supported.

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
