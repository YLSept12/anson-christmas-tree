# Self-hosted fonts

All font files are served locally from `/fonts/` and declared in `apps/web/src/styles/fonts-en.css`
with a 4-role typographic hierarchy (zero external font CDN at runtime):

| Role | Family | Weights / styles | Files | Source package | License |
|---|---|---|---|---|---|
| English display (`--font-en-display`) | Fraunces | 600 normal + 600 italic | 4 woff2 (latin, latin-ext × 2) | `@fontsource/fraunces` 6.0.3 | SIL OFL 1.1 — `fraunces/OFL.txt` |
| Chinese titles (`--font-cn-title`) | ZCOOL XiaoWei | 400 normal (curated title subset) | 1 woff2 (`zcool-xiaowei-title-400.woff2`) | `@fontsource/zcool-xiaowei` 6.0.1 | SIL OFL 1.1 — `zcool-xiaowei/OFL.txt` |
| UI & numerals (`--font-ui`, `--font-num`) | Plus Jakarta Sans | 400 / 500 / 600 normal | 6 woff2 (latin, latin-ext × 3) | `@fontsource/plus-jakarta-sans` 6.0.2 | SIL OFL 1.1 — `plus-jakarta-sans/OFL.txt` |
| Roman numerals (`--font-en-serif`) | Bodoni Moda | 400 / 600 normal + 600 italic | 6 woff2 (latin, latin-ext × 3) | `@fontsource/bodoni-moda` 6.0.1 | SIL OFL 1.1 — `bodoni-moda/OFL.txt` |

Only `.woff2` files actively referenced by `fonts-en.css` are kept (17 total).
Chinese body/button UI text pairs `Plus Jakarta Sans` with the native modern system Chinese sans-serif stack.
