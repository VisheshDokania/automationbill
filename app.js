import { CUSTOMIZE_DEBOUNCE_MS, debounce, gumroadTarget, loadPostHog, trackEvent } from "./analytics.js";
import { billableUnits, cost, fmtN, shapeSummary, parseShareParams, shareQuery, selfHostSavings, RUN_MIN, RUN_MAX } from "./pricing.js";

/** @param {string} id */
function $(id) {
  const node = document.getElementById(id);
  if (!node) throw new Error("Missing #" + id);
  return node;
}
/** @param {string} id */
function field(id) {
  const node = document.getElementById(id);
  if (!(node instanceof HTMLInputElement)) throw new Error("Missing input #" + id);
  return node;
}

/** @typedef {Window & { va?: (...args: unknown[]) => void, __cost?: Function }} AppWindow */
const W = /** @type {AppWindow} */ (window);

const PLAT = /** @type {{ id: "zap" | "make" | "n8n" | "self" | "ap", name: string, color: string, hex: string }[]} */ ([
  { id: "zap", name: "Zapier", color: "var(--zap)", hex: "#ff6a3d" },
  { id: "make", name: "Make", color: "var(--make)", hex: "#a259ff" },
  { id: "n8n", name: "n8n Cloud", color: "var(--n8n)", hex: "#ea4b71" },
  { id: "self", name: "n8n self-hosted", color: "var(--self)", hex: "#3ddc97" },
  { id: "ap", name: "Activepieces", color: "var(--ap)", hex: "#4cc3ff" },
]);
const PRESETS = {
  indie: { w: 5, s: 5, r: 300 },
  agency: { w: 40, s: 8, r: 1000 },
  saas: { w: 10, s: 6, r: 10000 },
  poll: { w: 1, s: 4, r: 8640 },
};
/** @type {import("./pricing.js").PricingData | null} */
let P = null;
const st = { w: 5, s: 5, r: 300, bill: "annual", vps: 7, hrs: 1.5, rate: 25, items: 1, retryPct: 0 };

// Log slider for runs: 0..1000 -> 10..100000
/** @param {number} v */
function sliderToRuns(v) {
  const x = RUN_MIN * Math.pow(RUN_MAX / RUN_MIN, v / 1000);
  return niceRound(x);
}
/** @param {number} r */
function runsToSlider(r) {
  return Math.round(1000 * Math.log(Math.max(RUN_MIN, Math.min(RUN_MAX, r)) / RUN_MIN) / Math.log(RUN_MAX / RUN_MIN));
}
/** @param {number} x */
function niceRound(x) {
  if (x < 100) return Math.round(x);
  if (x < 1000) return Math.round(x / 10) * 10;
  if (x < 10000) return Math.round(x / 50) * 50;
  return Math.round(x / 500) * 500;
}

/** @param {number | null} n */
function fmt$(n) {
  if (n == null) return "—";
  if (n === 0) return "$0";
  return "$" + (n < 100 ? n.toFixed(2).replace(/\.00$/, "") : Math.round(n).toLocaleString("en-US"));
}

function pricing() {
  if (!P) throw new Error("Pricing data is not loaded");
  return P;
}

function render() {
  const runs = st.w * st.r;
  const priced = pricing();
  $("o-w").textContent = String(st.w);
  $("o-s").textContent = String(st.s);
  $("o-r").textContent = fmtN(st.r);
  $("o-i").textContent = String(st.items);
  $("o-ret").textContent = st.retryPct + "%";
  $("o-vps").textContent = "$" + st.vps;
  $("o-hrs").textContent = String(st.hrs);
  $("o-rate").textContent = "$" + st.rate;

  const batchOn = st.items > 1 || st.retryPct > 0;
  const batchSum = $("batch-sum");
  batchSum.textContent = batchOn ? st.items + " items · " + st.retryPct + "% retries" : "optional";
  batchSum.classList.toggle("on", batchOn);

  const units = billableUnits(runs, st.s, st.items, st.retryPct);
  const middleValue = st.items > 1 ? units.perItemActions : runs * st.s;
  const middleLabel = st.items > 1 ? "per-item actions" : "step actions";
  $("totals").innerHTML =
    "<div><b>" + fmtN(runs) + "</b><span>runs / month</span></div>" +
    "<div><b>" + fmtN(middleValue) + "</b><span>" + middleLabel + "</span></div>" +
    "<div><b>" + fmtN(Math.round(runs / 30)) + "</b><span>runs / day</span></div>";
  document.querySelectorAll(".seg button").forEach((b) => {
    if (b instanceof HTMLButtonElement) b.classList.toggle("on", b.dataset.bill === st.bill);
  });

  const res = PLAT.map((p) => ({ ...p, ...cost(p.id, runs, st.s, st, priced) }));
  let max = 1;
  /** @type {(typeof res)[number] | null} */
  let best = null;
  let bestM = Infinity;
  for (const r of res) {
    if (r.m == null) continue;
    if (r.m < bestM) { best = r; bestM = r.m; }
    if (r.m > max) max = r.m;
  }
  const sorted = [...res].sort((a, b) => {
    if (a.m == null && b.m == null) return 0;
    if (a.m == null) return 1;
    if (b.m == null) return -1;
    return a.m - b.m;
  });

  $("bars").innerHTML = sorted.map((r) => {
    const amount = r.m;
    const na = amount == null;
    const pct = amount == null ? 0 : Math.max(1.5, (amount / max) * 100);
    return '<div class="bar' + (na ? " na" : "") + (r === best ? " best" : "") + '"><div class="lbl"><i class="dot" style="background:' + r.color + '"></i>' + r.name +
      '</div><div class="track"><div class="fill" style="background:' + r.color + '" data-w="' + pct + '"></div></div><div class="val">' + (na ? "Contact sales" : fmt$(r.m)) + "</div></div>";
  }).join("");
  requestAnimationFrame(() => document.querySelectorAll(".fill").forEach((f) => {
    if (f instanceof HTMLElement) f.style.width = (f.dataset.w || "0") + "%";
  }));

  $("shape").textContent = shapeSummary(runs, st.s, st.items, st.retryPct);

  $("rows").innerHTML = sorted.map((r) =>
    "<tr><td>" + r.name + "</td><td>" + r.usage + "</td><td>" + r.plan + (r.est ? " <span title='Estimate'>*</span>" : "") + '</td><td class="num">' + fmt$(r.m) + '</td><td class="num">' + (r.m == null ? "—" : fmt$(r.m * 12)) + "</td></tr>").join("");

  let secondM = Infinity;
  let secondName = "";
  for (const r of res) {
    if (r.m == null || r === best) continue;
    if (r.m < secondM) { secondM = r.m; secondName = r.name; }
  }
  $("winner").textContent = best && best.m != null
    ? (best.m === 0
      ? best.name + " is free at this volume"
      : "Cheapest: " + best.name + (secondName ? " — saves " + fmt$(Math.round((secondM - best.m) * 12)) + "/yr vs " + secondName : ""))
    : "";
  $("fine").textContent = "* Estimate. Billed " + st.bill + ". n8n Cloud converted from EUR at " + priced.meta.eur_to_usd + ". Self-hosted = $" + st.vps + " VPS per ~" + fmtN(priced.n8n_self.executions_per_server) + " executions" + (st.rate ? " + " + st.hrs + "h × $" + st.rate : "") + ". Excludes AI-step surcharges and tax. Fan-out bills the fetch once, then each later action once per item on Zapier and Make; n8n and Activepieces stay at one run. A retry replays that failed step on Zapier and Make, or restarts the whole run on n8n and Activepieces.";

  let sub = "at " + st.s + " steps per run";
  if (st.items > 1) sub += " · " + st.items + " items/run";
  if (st.retryPct > 0) sub += " · " + st.retryPct + "% retries";
  sub += " · log scale · gaps = contact sales";
  $("c-sub").textContent = sub;
  $("chart").setAttribute("aria-label", "Line chart of monthly cost versus runs per month. " + sub);
  renderSavings(res);
  drawChart(runs);
  syncURL();
}

/** @param {{ id: string, name: string, m: number | null }[]} res */
function renderSavings(res) {
  const nums = document.getElementById("savings-nums");
  const copy = document.getElementById("savings-copy");
  if (!nums || !copy) return;
  const sv = selfHostSavings(res);
  if (sv.kind === "unknown") {
    nums.innerHTML = "";
    copy.textContent = "Enter your workload to compare self-hosted n8n with the cloud options.";
    return;
  }
  const upkeep = st.hrs * st.rate ? ", including " + st.hrs + " h/mo of upkeep at $" + st.rate + "/h" : "";
  if (sv.kind === "saves") {
    nums.innerHTML =
      '<div><b>' + fmt$(sv.monthly) + '</b><span>saved / month</span></div>' +
      '<div><b>' + fmt$(sv.annual) + '</b><span>saved / year</span></div>';
    copy.textContent = "Self-hosted n8n (" + fmt$(sv.selfMonthly) + "/mo" + upkeep + ") vs " + sv.compareName + " (" + fmt$(sv.compareMonthly) + "/mo), the most expensive priced cloud option at your settings. Billed " + st.bill + ".";
  } else if (sv.kind === "costs_more") {
    nums.innerHTML = '<div><b>' + fmt$(sv.selfMonthly) + '</b><span>self-hosted / month</span></div>' +
      '<div><b>' + fmt$(sv.compareMonthly) + '</b><span>' + sv.compareName + ' / month</span></div>';
    copy.textContent = "At these settings self-hosted n8n costs more than " + sv.compareName + " once server and upkeep are counted. Self-hosting pays off more as volume, steps or batch size grow.";
  } else {
    nums.innerHTML = '<div><b>' + fmt$(sv.selfMonthly) + '</b><span>self-hosted / month</span></div>';
    copy.textContent = "At these settings self-hosted n8n costs about the same as " + sv.compareName + ".";
  }
}

/** @param {number} cur */
function drawChart(cur) {
  const priced = pricing();
  const Wd = 1000, H = 300, pl = 56, pr = 16, pt = 14, pb = 34;
  /** @type {number[]} */
  const xs = [];
  for (let i = 0; i <= 60; i++) xs.push(Math.round(100 * Math.pow(1e4, i / 60)));
  /** @param {number} v */
  const X = (v) => pl + (Math.log10(v) - 2) / 4 * (Wd - pl - pr);
  const series = PLAT.map((p) => ({ p, pts: xs.map((x) => /** @type {[number, number | null]} */ ([x, cost(p.id, x, st.s, st, priced).m])) }));
  const yTop = 10000;
  /** @param {number} v */
  const L = (v) => Math.log10(1 + Math.max(0, v));
  /** @param {number} v */
  const Y = (v) => pt + (1 - L(Math.min(v, yTop)) / L(yTop)) * (H - pt - pb);
  let g = "";
  [0, 10, 100, 1000, 10000].forEach((v) => {
    const y = Y(v);
    g += '<line x1="' + pl + '" x2="' + (Wd - pr) + '" y1="' + y + '" y2="' + y + '" stroke="#1d2433"/><text x="' + (pl - 8) + '" y="' + (y + 4) + '" text-anchor="end">' + fmt$(v) + "</text>";
  });
  [100, 1000, 1e4, 1e5, 1e6].forEach((v) => {
    g += '<text x="' + X(v) + '" y="' + (H - 10) + '" text-anchor="middle">' + fmtN(v) + " runs</text>";
  });
  series.forEach((s) => {
    let d = "";
    let pen = false;
    s.pts.forEach(([x, y]) => {
      if (y == null) { pen = false; return; }
      d += (pen ? "L" : "M") + X(x).toFixed(1) + " " + Y(y).toFixed(1);
      pen = true;
    });
    g += '<path d="' + d + '" fill="none" stroke="' + s.p.hex + '" stroke-width="2.4" stroke-linejoin="round"/>';
  });
  if (cur >= 100 && cur <= 1e6) g += '<line x1="' + X(cur) + '" x2="' + X(cur) + '" y1="' + pt + '" y2="' + (H - pb) + '" stroke="#7c9cff" stroke-dasharray="4 4"/><text x="' + (X(cur) + 6) + '" y="' + (pt + 12) + '" style="fill:#7c9cff">you</text>';
  $("chart").innerHTML = '<svg viewBox="0 0 ' + Wd + " " + H + '" preserveAspectRatio="none">' + g + "</svg>";
  $("legend").innerHTML = PLAT.map((p) => '<span><i class="dot" style="background:' + p.hex + '"></i>' + p.name + "</span>").join("");
}

let urlFrame = false;
function syncURL() {
  // Coalesce to one history write per frame. A slider drag fires an input
  // event per pixel, and Chrome drops replaceState after ~100 calls.
  if (urlFrame) return;
  urlFrame = true;
  requestAnimationFrame(() => {
    urlFrame = false;
    const next = "?" + shareQuery(st);
    if (location.search === next) return;
    try { history.replaceState(null, "", next); }
    catch { /* rate limit; the next change writes the latest state */ }
  });
}
function readURL() {
  Object.assign(st, parseShareParams(location.search, st));
}
function pushInputs() {
  field("w").value = String(st.w);
  field("s").value = String(st.s);
  field("r").value = String(runsToSlider(st.r));
  field("vps").value = String(st.vps);
  field("hrs").value = String(st.hrs);
  field("rate").value = String(st.rate);
  field("items").value = String(st.items);
  field("ret").value = String(st.retryPct);
}
/** @param {string} t */
function toast(t) {
  const el = $("toast");
  el.textContent = t;
  el.classList.add("show");
  setTimeout(() => el.classList.remove("show"), 1800);
}
/** @param {string} ev @param {Record<string, string> | undefined} [props] */
function track(ev, props) {
  if (typeof W.va === "function") W.va("event", { name: ev, data: props });
}

// Fires once the visitor stops adjusting the calculator for ~1.5s.
const customized = debounce(() => {
  trackEvent("calculator_customized", {
    runs_per_month: st.w * st.r,
    steps_per_run: st.s,
    items_per_run: st.items,
    retry_rate: st.retryPct,
  });
}, CUSTOMIZE_DEBOUNCE_MS);

async function init() {
  loadPostHog();
  P = /** @type {import("./pricing.js").PricingData} */ (await (await fetch("pricing-data.json", { cache: "no-cache" })).json());
  /**
   * @param {import("./pricing.js").PlatformId} platform
   * @param {number} runs
   * @param {number} steps
   * @param {import("./pricing.js").CostOptions} o
   */
  function exposeCost(platform, runs, steps, o) {
    return cost(platform, runs, steps, o, pricing());
  }
  W.__cost = exposeCost;
  readURL();
  pushInputs();
  const batch = document.getElementById("batch");
  if (batch instanceof HTMLDetailsElement && (st.items > 1 || st.retryPct > 0)) batch.open = true;

  field("w").addEventListener("input", (e) => { if (e.target instanceof HTMLInputElement) { customized(); st.w = +e.target.value; clearPreset(); render(); } });
  field("s").addEventListener("input", (e) => { if (e.target instanceof HTMLInputElement) { customized(); st.s = +e.target.value; clearPreset(); render(); } });
  field("r").addEventListener("input", (e) => { if (e.target instanceof HTMLInputElement) { customized(); st.r = sliderToRuns(+e.target.value); clearPreset(); render(); } });
  field("items").addEventListener("input", (e) => { if (e.target instanceof HTMLInputElement) { customized(); st.items = +e.target.value; clearPreset(); render(); } });
  field("ret").addEventListener("input", (e) => { if (e.target instanceof HTMLInputElement) { customized(); st.retryPct = +e.target.value; clearPreset(); render(); } });
  field("vps").addEventListener("input", (e) => { if (e.target instanceof HTMLInputElement) { st.vps = +e.target.value; render(); } });
  field("hrs").addEventListener("input", (e) => { if (e.target instanceof HTMLInputElement) { st.hrs = +e.target.value; render(); } });
  field("rate").addEventListener("input", (e) => { if (e.target instanceof HTMLInputElement) { st.rate = +e.target.value; render(); } });
  document.querySelectorAll("[data-preset]").forEach((b) => {
    if (!(b instanceof HTMLButtonElement)) return;
    b.addEventListener("click", () => {
      const key = b.dataset.preset;
      if (key !== "indie" && key !== "agency" && key !== "saas" && key !== "poll") return;
      Object.assign(st, PRESETS[key], { items: 1, retryPct: 0 });
      pushInputs();
      clearPreset();
      b.classList.add("on");
      render();
      track("preset", { p: key });
      trackEvent("preset_selected", { preset_name: key });
    });
  });
  document.querySelectorAll("[data-bill]").forEach((b) => {
    if (!(b instanceof HTMLButtonElement)) return;
    b.addEventListener("click", () => { st.bill = b.dataset.bill === "monthly" ? "monthly" : "annual"; render(); });
  });
  $("share").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(location.href); toast("Link copied — your numbers are in the URL"); }
    catch { toast(location.href); }
    track("share");
    trackEvent("share_link_copied", { url: location.href });
  });
  document.querySelectorAll("[data-aff]").forEach((a) => {
    if (!(a instanceof HTMLAnchorElement)) return;
    a.addEventListener("click", (e) => {
      if (a.getAttribute("href") === "#") e.preventDefault();
      track("affiliate_click", { to: a.dataset.aff || "" });
      const href = a.href;
      const target = gumroadTarget(href, a.dataset.aff);
      if (target) {
        const placement = a.dataset.placement;
        trackEvent("gumroad_link_clicked", placement ? { target, url: href, placement } : { target, url: href });
      }
    });
  });
  $("sources").innerHTML = pricing().meta.sources.map((s) => '<li><a href="' + s.url + '" rel="nofollow noopener" target="_blank">' + s.name + "</a> — " + s.status + ", fetched " + s.fetched + "</li>").join("");
  render();
}
function clearPreset() {
  document.querySelectorAll("[data-preset]").forEach((b) => {
    if (b instanceof HTMLButtonElement) b.classList.remove("on");
  });
}
init().catch((err) => {
  console.error(err);
  const results = document.querySelector(".results");
  if (results) results.insertAdjacentHTML("afterbegin", "<p>Pricing data failed to load.</p>");
});
