# AutomationBill — Zapier vs Make vs n8n vs Activepieces cost calculator

A free, static calculator that estimates the monthly and annual bill for the same automation workload on **Zapier, Make, n8n Cloud, self-hosted n8n and Activepieces**.

## Why
The platforms bill differently:

- **Zapier** bills *tasks*: one per successful action step (the trigger is free).
- **Make** bills *credits*: one per module action, including the trigger. Polling triggers use credits even when they find nothing.
- **n8n** bills *executions*: one per full workflow run, whatever the step count.
- **Activepieces** bills *credits*: one per run, whatever the step count (AI steps cost extra).

So the cheapest tool depends on how many steps your workflows have and how often they run.

## Features
- Inputs: workflows, steps per run, runs per month, plus four presets
- Monthly vs annual billing toggle
- Ranked cost bars, plan/usage table and a log-scale break-even chart
- Self-hosted n8n includes server cost plus an editable upkeep time and hourly rate
- Shareable URLs that carry your numbers (e.g. `?w=40&s=8&r=1000&b=a`)

## Files
- `index.html`, `styles.css`, `app.js` — the site (no build step, no dependencies)
- `pricing-data.json` — all prices, billing rules and sources
- `preview-desktop.png` — social preview image
- `robots.txt`

Prices were read from the vendors' pricing pages on 18 December 2026. n8n Cloud prices are converted from EUR. Estimates are labelled on the page. Not affiliated with any vendor.

## Run locally
Serve the folder with any static server, e.g. `python3 -m http.server 8080`, then open http://localhost:8080/.
