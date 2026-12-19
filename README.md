# AutomationBill — Zapier vs Make vs n8n vs Activepieces cost calculator

A free, static calculator that estimates the monthly and annual bill for the same automation workload on **Zapier, Make, n8n Cloud, self-hosted n8n and Activepieces**.

## Why
The platforms bill differently:

- **Zapier** bills *tasks*: one per successful action step (the trigger is free).
- **Make** bills *credits*: one per module action, including the trigger. Polling triggers use credits even when they find nothing.
- **n8n** bills *executions*: one per full workflow run, whatever the step count or how many rows it loops over.
- **Activepieces** bills *credits*: one per run, whatever the step count (AI steps cost extra).

So the cheapest tool depends on how many steps your workflows have, how often they run, and whether each run fans out over a batch of rows.

### Batch and retries
Both default off (1 item per run, 0% retries), which leaves the original totals unchanged.

- **Items per run.** With two or more actions, the first action is the fetch (once per run) and every later action runs once per item on Zapier and Make. One action on its own runs once per item. n8n Cloud, self-hosted n8n, and Activepieces still count one execution per run. Example: 1,000 runs that fetch 50 rows and then run 2 actions per row (4 steps including the trigger) = 100,000 per-item actions on top of 1,000 fetches.
- **Retry rate.** The share of runs attempted once more. Zapier and Make replay the failed step only (one extra task or credit per item when that step is in the batch). n8n and Activepieces add one full execution per retried run — a webhook redelivery or an execution retry, not an in-node retry inside the same n8n run. Self-hosted server size follows that execution count; upkeep hours do not.

## Features
- Inputs: workflows, steps per run, runs per month, plus four presets
- Optional batch size and retry rate, collapsed so the simple case stays uncluttered
- Monthly vs annual billing toggle
- Ranked cost bars, plan/usage table and a log-scale break-even chart
- Self-hosted n8n includes server cost plus an editable upkeep time and hourly rate
- Shareable URLs that carry your numbers (e.g. `?w=40&s=8&r=1000&b=a&i=50&ret=10`). Links from before batch support still open at 1 item and 0% retries.

## Files
- `index.html`, `styles.css`, `app.js` — the site (no build step, no dependencies)
- `pricing-data.json` — all prices, billing rules and sources
- `preview-desktop.png` — social preview image
- robots.txt, sitemap.xml — crawler rules and the homepage sitemap (copied into public/ by npm run build)

Prices were read from the vendors' pricing pages on 18 December 2026. n8n Cloud prices are converted from EUR. Estimates are labelled on the page. Not affiliated with any vendor.

## Run locally
Serve the folder with any static server, e.g. `python3 -m http.server 8080`, then open http://localhost:8080/.

The site itself is static. `npm test` runs the unit tests. `npm run build` typechecks `pricing.js` and `app.js`, then copies the site into `public/` for Vercel. To preview locally, serve the repo root with any static server, for example `python3 -m http.server 8080`.
