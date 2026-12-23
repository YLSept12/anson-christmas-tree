# Self-hosted fonts

These files are served locally from `/fonts/` and declared in `../css/fonts.css`.
No external font CDN is used at runtime.

| Family | Weights / styles | Files | Source package | License |
|---|---|---|---|---|
| Noto Serif SC | 300 / 400 / 500 / 600 normal | 404 woff2 (101 unicode-range subsets per weight) | `@fontsource/noto-serif-sc` 5.3.2 | SIL OFL 1.1 — `noto-serif-sc/OFL.txt` |
| Great Vibes | 400 normal | 6 woff2 (unicode-range subsets) | `@fontsource/great-vibes` 5.3.1 | SIL OFL 1.1 — `great-vibes/OFL.txt` |
| Cormorant Garamond | 400 / 500 / 600 normal + italic | 30 woff2 (5 subsets × 6 variants) | `@fontsource/cormorant-garamond` 5.3.1 | SIL OFL 1.1 — `cormorant-garamond/OFL.txt` |

Only `.woff2` files referenced by the Fontsource weight CSS are kept; the
unused full-set files and `.woff` fallbacks were left out of the repository.