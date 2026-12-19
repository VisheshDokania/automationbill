/**
 * Billable units for one workload.
 *
 * Fan-out (items === 1 matches the original step model exactly):
 *   Actions are every step after the trigger.
 *   - One action: it runs once per item. The trigger is what brought the rows in.
 *   - Two or more actions: the first action fetches the batch once; each later
 *     action runs once per item.
 *   Zapier does not bill the trigger. Make bills it once per run.
 *   n8n Cloud, self-hosted n8n, and Activepieces bill one execution per run,
 *   however many items or steps that run contains.
 *
 *   1,000 runs × 50 items × 2 per-item actions (4 steps: trigger, fetch, 2 actions)
 *   = 100,000 per-item actions on Zapier and Make, on top of 1,000 fetches.
 *   Make also bills the 1,000 triggers. n8n and Activepieces stay at 1,000 runs.
 *
 * Retries (retryPct === 0 adds nothing):
 *   The rate is the share of runs attempted once more.
 *   Zapier and Make replay the failed step only. When that step is per-item,
 *   the replay is one extra task/credit per item — not the rest of the workflow.
 *   n8n and Activepieces add one full execution per retried run (a webhook
 *   redelivery or an execution retry). An in-node retry that stays inside the
 *   same n8n execution is not counted. Self-hosted server size uses that
 *   execution count; upkeep hours are not multiplied.
 */

/** @typedef {{
 *   meta: { eur_to_usd: number, sources: { name: string, url: string, status: string, fetched: string }[] },
 *   zapier: { free: { tasks: number, max_steps: number }, tiers: number[][] },
 *   make: { free: { credits: number }, min_paid_credits: number, round_to: number, core_per_1k_annual: number, monthly_multiplier: number },
 *   n8n_cloud: { tiers: { plan: string, executions: number, annual_eur: number, monthly_eur: number }[] },
 *   n8n_self: { executions_per_server: number },
 *   activepieces: { free: { credits: number }, plans: { plan: string, credits: number, monthly: number, annual: number, overage_per_credit: number }[] }
 * }} PricingData */

/** @typedef {"zap" | "make" | "n8n" | "self" | "ap"} PlatformId */

/** @typedef {{
 *   bill?: string,
 *   vps?: number,
 *   hrs?: number,
 *   rate?: number,
 *   items?: number,
 *   retryPct?: number
 * }} CostOptions */

export const RUN_MIN = 10;
export const RUN_MAX = 100000;
export const ITEM_MIN = 1;
export const ITEM_MAX = 500;
export const RETRY_MAX = 100;

/** @param {number} n */
export function fmtN(n) {
  if (n >= 1e6) return (n / 1e6).toFixed(n % 1e6 ? 2 : 0).replace(/\.?0+$/, "") + "M";
  if (n >= 1e4) return Math.round(n / 1e3) + "k";
  return Math.round(n).toLocaleString("en-US");
}

/** @param {number} n */
function fmtFull(n) {
  return Math.round(n).toLocaleString("en-US");
}

/**
 * @param {number} runs total workflow runs per month (workflows × runs each)
 * @param {number} steps steps per run, including the trigger
 * @param {number} [items] items per run (fan-out). 1 leaves the legacy totals unchanged.
 * @param {number} [retryPct] percent of runs attempted once more. 0 adds nothing.
 */
export function billableUnits(runs, steps, items = 1, retryPct = 0) {
  const runN = Math.max(0, Number(runs) || 0);
  const stepN = Math.max(0, Math.round(Number(steps) || 0));
  const itemN = Math.max(ITEM_MIN, Math.round(Number(items) || ITEM_MIN));
  const retryN = Math.min(RETRY_MAX, Math.max(0, Math.round(Number(retryPct) || 0)));

  const actionSteps = Math.max(0, stepN - 1);
  const fetchActions = actionSteps >= 2 ? 1 : 0;
  const perItemActionSteps = actionSteps - fetchActions;
  const perItemActions = runN * perItemActionSteps * itemN;
  const fetchOps = runN * fetchActions;
  const zapierBase = fetchOps + perItemActions;
  const makeBase = runN + zapierBase;

  const replayedPerRun = perItemActionSteps > 0 ? itemN : 1;
  const actionExtra = Math.round((runN * retryN * replayedPerRun) / 100);
  const executionExtra = Math.round((runN * retryN) / 100);

  return {
    runs: runN,
    steps: stepN,
    items: itemN,
    retryPct: retryN,
    actionSteps,
    fetchActions,
    perItemActionSteps,
    perItemActions,
    fetchOps,
    replayedPerRun,
    zapierBase,
    makeBase,
    zapierExtra: actionExtra,
    makeExtra: actionExtra,
    executionExtra,
    zapierTasks: zapierBase + actionExtra,
    makeCredits: makeBase + actionExtra,
    executions: runN + executionExtra,
  };
}

/**
 * One-line breakdown for the results summary. Empty at the defaults
 * (1 item, 0% retries) so the simple view stays unchanged.
 * @param {number} runs
 * @param {number} steps
 * @param {number} [items]
 * @param {number} [retryPct]
 */
export function shapeSummary(runs, steps, items = 1, retryPct = 0) {
  const u = billableUnits(runs, steps, items, retryPct);
  if (u.items === 1 && u.retryPct === 0) return "";
  /** @type {string[]} */
  const parts = [];
  if (u.items > 1 && u.perItemActionSteps > 0) {
    const actionWord = u.perItemActionSteps === 1 ? "action" : "actions";
    let line =
      fmtFull(u.runs) + " runs × " + fmtFull(u.items) + " items × " +
      u.perItemActionSteps + " " + actionWord + " = " + fmtFull(u.perItemActions) + " per-item actions";
    if (u.fetchActions > 0) {
      line += ", plus " + fmtFull(u.fetchOps) + (u.fetchOps === 1 ? " fetch" : " fetches");
    }
    parts.push(line);
  } else if (u.items > 1) {
    parts.push(fmtFull(u.runs) + " runs × " + fmtFull(u.items) + " items");
  }
  if (u.retryPct > 0) {
    parts.push(
      u.retryPct + "% retried once: +" + fmtFull(u.zapierExtra) +
      " Zapier tasks for the failed step, +" + fmtFull(u.executionExtra) +
      " n8n/Activepieces executions for a full rerun"
    );
  }
  return parts.join(". ");
}

/**
 * @param {PlatformId} platform
 * @param {number} runs
 * @param {number} steps
 * @param {CostOptions} o
 * @param {PricingData} P
 * @returns {{ usage: string, plan: string, m: number | null, est?: boolean, units: number }}
 */
export function cost(platform, runs, steps, o, P) {
  const annual = o.bill === "annual";
  const u = billableUnits(runs, steps, o.items ?? 1, o.retryPct ?? 0);

  if (platform === "zap") {
    const units = u.zapierTasks;
    const usage = fmtN(units) + " tasks";
    if (units <= P.zapier.free.tasks && u.steps <= P.zapier.free.max_steps) {
      return { usage, plan: "Free", m: 0, units };
    }
    const t = P.zapier.tiers.find((tier) => tier[0] >= units);
    if (!t) return { usage, plan: "Enterprise (sales)", m: null, units };
    return { usage, plan: "Pro " + fmtN(t[0]), m: annual ? t[1] : t[2], units };
  }

  if (platform === "make") {
    const units = u.makeCredits;
    const usage = fmtN(units) + " credits";
    const M = P.make;
    if (units <= M.free.credits) return { usage, plan: "Free", m: 0, units };
    const credits = Math.max(M.min_paid_credits, Math.ceil(units / M.round_to) * M.round_to);
    if (credits > 8000000) return { usage, plan: "Enterprise (sales)", m: null, units };
    let m = (credits / 1000) * M.core_per_1k_annual;
    if (!annual) m *= M.monthly_multiplier;
    return { usage, plan: "Core " + fmtN(credits), m, est: true, units };
  }

  if (platform === "n8n") {
    const units = u.executions;
    const usage = fmtN(units) + " executions";
    const t = P.n8n_cloud.tiers.find((tier) => tier.executions >= units);
    const fx = P.meta.eur_to_usd;
    if (!t) return { usage, plan: "Business / Enterprise", m: null, units };
    return { usage, plan: t.plan, m: (annual ? t.annual_eur : t.monthly_eur) * fx, units };
  }

  if (platform === "self") {
    const units = u.executions;
    const vps = o.vps ?? 0;
    const hrs = o.hrs ?? 0;
    const rate = o.rate ?? 0;
    const servers = Math.max(1, Math.ceil(units / P.n8n_self.executions_per_server));
    const plan = (servers > 1 ? servers + "× VPS" : "VPS") + (hrs * rate ? " + upkeep" : "");
    return { usage: fmtN(units) + " executions", plan, m: servers * vps + hrs * rate, est: true, units };
  }

  if (platform === "ap") {
    const units = u.executions;
    const usage = fmtN(units) + " credits";
    const A = P.activepieces;
    if (units <= A.free.credits) return { usage, plan: "Free", m: 0, units };
    const opts = A.plans.map((p) => ({
      p,
      m: (annual ? p.annual : p.monthly) + Math.max(0, units - p.credits) * p.overage_per_credit,
    }));
    opts.sort((a, b) => a.m - b.m);
    const best = opts[0];
    return {
      usage,
      plan: best.p.plan + (units > best.p.credits ? " + overage" : ""),
      m: best.m,
      units,
    };
  }

  throw new Error("Unknown platform " + platform);
}

/** @typedef {{
 *   w: number, s: number, r: number, bill: string,
 *   vps: number, hrs: number, rate: number, items: number, retryPct: number
 * }} ShareState */

/**
 * @param {string} search
 * @param {{ w: number, s: number, r: number, vps: number, hrs: number, rate: number }} defaults
 * @returns {ShareState}
 */
export function parseShareParams(search, defaults) {
  const q = new URLSearchParams(search);
  /**
   * @param {string} k
   * @param {number} lo
   * @param {number} hi
   * @param {number} d
   * @param {boolean} integer
   */
  const num = (k, lo, hi, d, integer) => {
    const raw = q.get(k);
    if (raw == null || raw === "") return d;
    const v = parseFloat(raw);
    if (!Number.isFinite(v)) return d;
    const n = integer ? Math.round(v) : v;
    return Math.min(hi, Math.max(lo, n));
  };
  return {
    w: num("w", 1, 100, defaults.w, true),
    s: num("s", 2, 30, defaults.s, true),
    r: num("r", RUN_MIN, RUN_MAX, defaults.r, false),
    bill: q.get("b") === "m" ? "monthly" : "annual",
    vps: num("vps", 4, 60, defaults.vps, true),
    hrs: num("h", 0, 10, defaults.hrs, false),
    rate: num("rate", 0, 150, defaults.rate, true),
    items: num("i", ITEM_MIN, ITEM_MAX, 1, true),
    retryPct: num("ret", 0, RETRY_MAX, 0, true),
  };
}

/** @param {ShareState} state */
export function shareQuery(state) {
  return new URLSearchParams({
    w: String(state.w),
    s: String(state.s),
    r: String(state.r),
    b: state.bill === "annual" ? "a" : "m",
    vps: String(state.vps),
    h: String(state.hrs),
    rate: String(state.rate),
    i: String(state.items),
    ret: String(state.retryPct),
  }).toString();
}

/**
 * Savings of self-hosted n8n versus the most expensive priced cloud option
 * (Zapier, Make, n8n Cloud, Activepieces) for the current calculator result.
 * Cloud options that need a sales quote (m == null) are ignored.
 * @param {{ id: string, name: string, m: number | null }[]} results
 * @returns {{ kind: "saves" | "costs_more" | "same" | "unknown", compareName: string, compareMonthly: number, selfMonthly: number, monthly: number, annual: number }}
 */
export function selfHostSavings(results) {
  const self = results.find((r) => r.id === "self");
  const clouds = results.filter((r) => r.id !== "self" && r.m != null);
  if (!self || self.m == null || clouds.length === 0) {
    return { kind: "unknown", compareName: "", compareMonthly: 0, selfMonthly: 0, monthly: 0, annual: 0 };
  }
  let high = clouds[0];
  for (const c of clouds) if (/** @type {number} */ (c.m) > /** @type {number} */ (high.m)) high = c;
  const compareMonthly = /** @type {number} */ (high.m);
  const monthly = compareMonthly - self.m;
  const kind = monthly > 0.005 ? "saves" : monthly < -0.005 ? "costs_more" : "same";
  return { kind, compareName: high.name, compareMonthly, selfMonthly: self.m, monthly, annual: monthly * 12 };
}
