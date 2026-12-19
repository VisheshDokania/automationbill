import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { billableUnits, cost, parseShareParams, shapeSummary, shareQuery } from "../pricing.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const P = JSON.parse(readFileSync(join(root, "pricing-data.json"), "utf8"));
const html = readFileSync(join(root, "index.html"), "utf8");

const defaults = { w: 5, s: 5, r: 300, vps: 7, hrs: 1.5, rate: 25 };

/** @param {Record<string, number | string>} [over] */
function opt(over = {}) {
  return { bill: "annual", vps: 7, hrs: 1.5, rate: 25, items: 1, retryPct: 0, ...over };
}

describe("fan-out", () => {
  it("keeps items = 1 identical to the original step formulas", () => {
    for (const steps of [2, 3, 4, 5, 8, 30]) {
      for (const runs of [10, 300, 1000, 8640, 40000]) {
        const u = billableUnits(runs, steps, 1, 0);
        assert.equal(u.zapierTasks, runs * Math.max(0, steps - 1), "zapier steps=" + steps);
        assert.equal(u.makeCredits, runs * steps, "make steps=" + steps);
        assert.equal(u.executions, runs);
        assert.equal(u.zapierExtra, 0);
        assert.equal(u.executionExtra, 0);
      }
    }
  });

  it("counts 1,000 runs × 50 rows × 2 actions as 100,000 per-item actions on top of the fetch", () => {
    // 4 steps: trigger + fetch + 2 per-item actions.
    const u = billableUnits(1000, 4, 50, 0);
    assert.equal(u.perItemActionSteps, 2);
    assert.equal(u.perItemActions, 100000);
    assert.equal(u.fetchOps, 1000);
    assert.equal(u.zapierTasks, 101000);
    assert.equal(u.makeCredits, 102000);
    assert.equal(u.executions, 1000);

    const annual = opt({ items: 50 });
    const zap = cost("zap", 1000, 4, annual, P);
    const make = cost("make", 1000, 4, annual, P);
    const n8n = cost("n8n", 1000, 4, annual, P);
    const self = cost("self", 1000, 4, annual, P);
    const ap = cost("ap", 1000, 4, annual, P);

    assert.equal(zap.units, 101000);
    assert.equal(make.units, 102000);
    assert.equal(n8n.units, 1000);
    assert.equal(self.units, 1000);
    assert.equal(ap.units, 1000);

    const zapTier = P.zapier.tiers.find((t) => t[0] >= 101000);
    assert.equal(zapTier[0], 200000);
    assert.equal(zap.m, zapTier[1]);

    const sameRun = cost("n8n", 1000, 4, opt({ items: 1 }), P);
    assert.equal(n8n.m, sameRun.m);
    assert.equal(n8n.plan, sameRun.plan);
    assert.equal(ap.m, 0);
    assert.equal(ap.plan, "Free");
    assert.equal(self.m, cost("self", 1000, 4, opt({ items: 1 }), P).m);
  });

  it("fans a single action out across the items and still bills Make's trigger once", () => {
    const u = billableUnits(1000, 2, 50, 0);
    assert.equal(u.fetchOps, 0);
    assert.equal(u.perItemActions, 50000);
    assert.equal(u.zapierTasks, 50000);
    assert.equal(u.makeCredits, 51000);
    assert.equal(u.executions, 1000);
  });

  it("can push a 2-step Zap off the free plan once items multiply tasks", () => {
    assert.equal(cost("zap", 50, 2, opt({ items: 1 }), P).m, 0);
    const fanned = cost("zap", 50, 2, opt({ items: 3 }), P);
    assert.equal(fanned.units, 150);
    assert.notEqual(fanned.m, 0);
  });

  it("does not size a self-hosted server from per-item actions", () => {
    const quiet = cost("self", 100000, 4, opt({ items: 1, hrs: 0, rate: 0 }), P);
    const batch = cost("self", 100000, 4, opt({ items: 50, hrs: 0, rate: 0 }), P);
    assert.equal(quiet.units, 100000);
    assert.equal(batch.units, 100000);
    assert.equal(quiet.m, 7);
    assert.equal(batch.m, 7);
  });
});

describe("retries", () => {
  it("adds nothing at 0%", () => {
    const base = billableUnits(1000, 8, 1, 0);
    assert.equal(base.zapierExtra, 0);
    assert.equal(base.makeExtra, 0);
    assert.equal(base.executionExtra, 0);
    assert.deepEqual(billableUnits(1000, 8, 50, 0).zapierTasks, billableUnits(1000, 8, 50, 0).zapierBase);
  });

  it("replays one step on Zapier and Make, and restarts the whole run on n8n and Activepieces", () => {
    // 8 steps → 7 Zapier tasks per run. A full-workflow replay of 10% of runs
    // would add 700 tasks. A single-step replay adds 100.
    const u = billableUnits(1000, 8, 1, 10);
    assert.equal(u.zapierBase, 7000);
    assert.equal(u.zapierExtra, 100);
    assert.equal(u.makeExtra, 100);
    assert.equal(u.zapierTasks, 7100);
    assert.equal(u.makeCredits, 8000 + 100);
    assert.equal(u.executionExtra, 100);
    assert.equal(u.executions, 1100);
    assert.ok(u.zapierExtra < Math.round(u.zapierBase * 0.1));
  });

  it("replays the failed per-item step across the batch, not every action", () => {
    const u = billableUnits(1000, 4, 50, 10);
    assert.equal(u.perItemActions, 100000);
    assert.equal(u.fetchOps, 1000);
    assert.equal(u.zapierBase, 101000);
    assert.equal(u.makeBase, 102000);
    // 10% of 1,000 runs × 50 items = 5,000 extra tasks for the one failed step.
    // Rebilling every Zapier task would have added 10,100.
    assert.equal(u.replayedPerRun, 50);
    assert.equal(u.zapierExtra, 5000);
    assert.equal(u.makeExtra, 5000);
    assert.equal(u.zapierTasks, 106000);
    assert.equal(u.makeCredits, 107000);
    assert.notEqual(u.zapierExtra, Math.round(101000 * 0.1));
    assert.equal(u.executions, 1100);

    const zap = cost("zap", 1000, 4, opt({ items: 50, retryPct: 10 }), P);
    const n8n = cost("n8n", 1000, 4, opt({ items: 50, retryPct: 10 }), P);
    const ap = cost("ap", 1000, 4, opt({ items: 50, retryPct: 10 }), P);
    assert.equal(zap.units, 106000);
    assert.equal(n8n.units, 1100);
    assert.equal(ap.units, 1100);
    assert.equal(n8n.plan, "Starter");
    assert.equal(ap.plan, "Plus");
    assert.equal(ap.m, P.activepieces.plans[0].annual);
  });

  it("moves n8n up a tier when retried runs cross the execution cap, without multiplying items", () => {
    const calm = cost("n8n", 2400, 4, opt({ items: 50, retryPct: 0 }), P);
    const retried = cost("n8n", 2400, 4, opt({ items: 50, retryPct: 10 }), P);
    assert.equal(calm.units, 2400);
    assert.equal(calm.plan, "Starter");
    assert.equal(retried.units, 2640);
    assert.equal(retried.plan, "Pro 10k");
    assert.ok(retried.m != null && calm.m != null && retried.m > calm.m);
  });

  it("scales self-hosted servers from retried executions and leaves upkeep hours alone", () => {
    const one = cost("self", 1000, 4, opt({ retryPct: 100 }), P);
    assert.equal(one.units, 2000);
    assert.equal(one.m, 7 + 1.5 * 25);

    const two = cost("self", 100000, 5, opt({ items: 50, retryPct: 100 }), P);
    assert.equal(two.units, 200000);
    assert.equal(two.m, 2 * 7 + 1.5 * 25);
  });

  it("omitted items and retryPct match the explicit defaults", () => {
    const bare = { bill: "annual", vps: 7, hrs: 1.5, rate: 25 };
    for (const id of /** @type {const} */ (["zap", "make", "n8n", "self", "ap"])) {
      assert.deepEqual(cost(id, 40000, 8, bare, P), cost(id, 40000, 8, opt(), P));
    }
    const zap = cost("zap", 40000, 8, bare, P);
    assert.equal(zap.units, 280000);
    const tier = P.zapier.tiers.find((t) => t[0] >= 280000);
    assert.equal(tier[0], 300000);
    assert.equal(zap.m, tier[1]);
  });
});

describe("summary and share URL", () => {
  it("hides the breakdown at 1 item and 0% retries", () => {
    assert.equal(shapeSummary(1500, 5, 1, 0), "");
  });

  it("states the 100,000 per-item example and the retry split", () => {
    assert.equal(
      shapeSummary(1000, 4, 50, 0),
      "1,000 runs × 50 items × 2 actions = 100,000 per-item actions, plus 1,000 fetches"
    );
    assert.equal(
      shapeSummary(1000, 4, 50, 10),
      "1,000 runs × 50 items × 2 actions = 100,000 per-item actions, plus 1,000 fetches. 10% retried once: +5,000 Zapier tasks for the failed step, +100 n8n/Activepieces executions for a full rerun"
    );
    assert.equal(
      shapeSummary(1000, 2, 50, 0),
      "1,000 runs × 50 items × 1 action = 50,000 per-item actions"
    );
  });

  it("defaults missing batch params and round-trips the ones it writes", () => {
    const oldLink = parseShareParams("?w=40&s=8&r=1000&b=a&vps=7&h=1.5&rate=25", defaults);
    assert.deepEqual(oldLink, {
      w: 40, s: 8, r: 1000, bill: "annual", vps: 7, hrs: 1.5, rate: 25, items: 1, retryPct: 0,
    });

    const clamped = parseShareParams("?i=9999&ret=-4&b=m&w=0&s=1", defaults);
    assert.equal(clamped.items, 500);
    assert.equal(clamped.retryPct, 0);
    assert.equal(clamped.bill, "monthly");
    assert.equal(clamped.w, 1);
    assert.equal(clamped.s, 2);

    const state = { w: 1, s: 4, r: 1000, bill: "annual", vps: 7, hrs: 1.5, rate: 25, items: 50, retryPct: 10 };
    const back = parseShareParams(shareQuery(state), defaults);
    assert.deepEqual(back, state);
    assert.match(shareQuery(state), /(?:^|&)i=50(?:&|$)/);
    assert.match(shareQuery(state), /(?:^|&)ret=10(?:&|$)/);
  });
});

describe("page constraints", () => {
  it("keeps Vercel Web Analytics and the Gumroad links", () => {
    assert.match(html, /\/_vercel\/insights\/script\.js/);
    assert.match(html, /window\.va/);
    assert.match(html, /https:\/\/vdokania\.gumroad\.com\/l\/xqfpe/);
    assert.match(html, /https:\/\/vdokania\.gumroad\.com\/l\/smgyl/);
    const links = [...html.matchAll(/<a\b[^>]*gumroad\.com\/l\/[^>]*>/g)].map((m) => m[0]);
    assert.equal(links.length, 4);
    for (const tag of links) {
      assert.match(tag, /rel="noopener noreferrer"/);
      assert.match(tag, /target="_blank"/);
    }
    for (const block of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
      JSON.parse(block[1]);
    }
  });
});
