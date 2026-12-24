# 2027 CLIVAR CMIP7 Hackathon Data Archive (Taipei Node)

Static page (GitHub Pages) showing what the CMIP7 hackathon mirror at NCHC holds compared with ESGF,
with a dataset search by variable, experiment, source (model), frequency, variant and region.

- `index.html`, `assets/` — the page (plain HTML/CSS/JS, no build step).
- `data/summary.json` — aggregates (totals, model × experiment, data nodes, history).
- `data/datasets.json` — one row per dataset (dictionary-encoded columns).

The data files are regenerated twice a day (03:50 / 15:50 Taipei time) from the ESGF-NG catalogue
(`discovery.west.esgf.io`, collection CMIP7) and the download logs, then pushed here.
Colours are CSS variables at the top of `assets/style.css`.
