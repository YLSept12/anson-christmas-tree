# Self-hosted fonts

These files are served locally from `/fonts/` and declared in `apps/web/src/styles/fonts.css`
(`Noto Serif SC`) and `apps/web/src/styles/fonts-en.css` (`Great Vibes`, `Cormorant Garamond`).
The `/admin` console only imports `fonts-en.css` and falls back to system Chinese fonts.
No external font CDN is used at runtime.

| Family | Weights / styles | Files | Source package | License |
|---|---|---|---|---|
| Noto Serif SC | 400 / 600 normal | 198 woff2 (99 unicode-range subsets per weight) | `@fontsource/noto-serif-sc` 5.3.2 | SIL OFL 1.1 — `noto-serif-sc/OFL.txt` |
| Great Vibes | 400 normal | 2 woff2 (latin, latin-ext) | `@fontsource/great-vibes` 5.3.1 | SIL OFL 1.1 — `great-vibes/OFL.txt` |
| Cormorant Garamond | 400 / 600 normal + 600 italic | 6 woff2 (latin, latin-ext × 3 variants) | `@fontsource/cormorant-garamond` 5.3.1 | SIL OFL 1.1 — `cormorant-garamond/OFL.txt` |

Only `.woff2` files actively referenced by `fonts.css` and `fonts-en.css` are kept (206 total);
unused weights (`300`/`500`) and `.woff` fallbacks were removed from the repository.