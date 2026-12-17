(() => {
"use strict";
const $ = (id) => document.getElementById(id);
const PLAT = [
  { id: "zap", name: "Zapier", color: "var(--zap)", hex: "#ff6a3d" },
  { id: "make", name: "Make", color: "var(--make)", hex: "#a259ff" },
  { id: "n8n", name: "n8n Cloud", color: "var(--n8n)", hex: "#ea4b71" },
  { id: "self", name: "n8n self-hosted", color: "var(--self)", hex: "#3ddc97" },
  { id: "ap", name: "Activepieces", color: "var(--ap)", hex: "#4cc3ff" },
];
const PRESETS = {
  indie: { w: 5, s: 5, r: 300 },
  agency: { w: 40, s: 8, r: 1000 },
  saas: { w: 10, s: 6, r: 10000 },
  poll: { w: 1, s: 4, r: 8640 },
};
let P = null;
const st = { w: 5, s: 5, r: 300, bill: "annual", vps: 7, hrs: 1.5, rate: 25 };

// Log slider for runs: 0..1000 -> 10..100000
const R_MIN = 10, R_MAX = 100000;
const sliderToRuns = (v) => { const x = R_MIN * Math.pow(R_MAX / R_MIN, v / 1000); return niceRound(x); };
const runsToSlider = (r) => Math.round(1000 * Math.log(Math.max(R_MIN, Math.min(R_MAX, r)) / R_MIN) / Math.log(R_MAX / R_MIN));
function niceRound(x) { if (x < 100) return Math.round(x); if (x < 1000) return Math.round(x / 10) * 10; if (x < 10000) return Math.round(x / 50) * 50; return Math.round(x / 500) * 500; }

const fmtN = (n) => n >= 1e6 ? (n / 1e6).toFixed(n % 1e6 ? 2 : 0).replace(/\.?0+$/, "") + "M" : n >= 1e4 ? Math.round(n / 1e3) + "k" : n.toLocaleString("en-US");
const fmt$ = (n) => n == null ? "—" : n === 0 ? "$0" : "$" + (n < 100 ? n.toFixed(2).replace(/\.00$/, "") : Math.round(n).toLocaleString("en-US"));

// ---------- pricing engine (pure) ----------
function cost(platform, runs, steps, o) {
  const annual = o.bill === "annual";
  if (platform === "zap") {
    const units = runs * Math.max(0, steps - 1);
    if (units <= P.zapier.free.tasks && steps <= P.zapier.free.max_steps) return { usage: fmtN(units) + " tasks", plan: "Free", m: 0 };
    const t = P.zapier.tiers.find((t) => t[0] >= units);
    if (!t) return { usage: fmtN(units) + " tasks", plan: "Enterprise (sales)", m: null };
    return { usage: fmtN(units) + " tasks", plan: "Pro " + fmtN(t[0]), m: annual ? t[1] : t[2] };
  }
  if (platform === "make") {
    const units = runs * steps, M = P.make;
    if (units <= M.free.credits) return { usage: fmtN(units) + " credits", plan: "Free", m: 0 };
    const credits = Math.max(M.min_paid_credits, Math.ceil(units / M.round_to) * M.round_to);
    if (credits > 8000000) return { usage: fmtN(units) + " credits", plan: "Enterprise (sales)", m: null };
    let m = (credits / 1000) * M.core_per_1k_annual; if (!annual) m *= M.monthly_multiplier;
    return { usage: fmtN(units) + " credits", plan: "Core " + fmtN(credits), m, est: true };
  }
  if (platform === "n8n") {
    const t = P.n8n_cloud.tiers.find((t) => t.executions >= runs), fx = P.meta.eur_to_usd;
    if (!t) return { usage: fmtN(runs) + " executions", plan: "Business / Enterprise", m: null };
    return { usage: fmtN(runs) + " executions", plan: t.plan, m: (annual ? t.annual_eur : t.monthly_eur) * fx };
  }
  if (platform === "self") {
    const servers = Math.max(1, Math.ceil(runs / P.n8n_self.executions_per_server));
    return { usage: fmtN(runs) + " executions", plan: (servers > 1 ? servers + "× VPS" : "VPS") + (o.hrs * o.rate ? " + upkeep" : ""), m: servers * o.vps + o.hrs * o.rate, est: true };
  }
  if (platform === "ap") {
    const A = P.activepieces;
    if (runs <= A.free.credits) return { usage: fmtN(runs) + " credits", plan: "Free", m: 0 };
    const opts = A.plans.map((p) => ({ p, m: (annual ? p.annual : p.monthly) + Math.max(0, runs - p.credits) * p.overage_per_credit }));
    opts.sort((a, b) => a.m - b.m);
    return { usage: fmtN(runs) + " credits", plan: opts[0].p.plan + (runs > opts[0].p.credits ? " + overage" : ""), m: opts[0].m };
  }
}
window.__cost = cost; // exposed for tests

// ---------- render ----------
function render() {
  const runs = st.w * st.r;
  $("o-w").textContent = st.w; $("o-s").textContent = st.s; $("o-r").textContent = fmtN(st.r);
  $("o-vps").textContent = "$" + st.vps; $("o-hrs").textContent = st.hrs; $("o-rate").textContent = "$" + st.rate;
  $("totals").innerHTML =
    "<div><b>" + fmtN(runs) + "</b><span>runs / month</span></div>" +
    "<div><b>" + fmtN(runs * st.s) + "</b><span>step actions</span></div>" +
    "<div><b>" + fmtN(Math.round(runs / 30)) + "</b><span>runs / day</span></div>";
  document.querySelectorAll(".seg button").forEach((b) => b.classList.toggle("on", b.dataset.bill === st.bill));

  const res = PLAT.map((p) => ({ ...p, ...cost(p.id, runs, st.s, st) }));
  const priced = res.filter((r) => r.m != null);
  const max = Math.max(1, ...priced.map((r) => r.m));
  const best = priced.reduce((a, b) => (b.m < a.m ? b : a), priced[0]);
  const sorted = [...res].sort((a, b) => (a.m == null) - (b.m == null) || a.m - b.m);

  $("bars").innerHTML = sorted.map((r) => {
    const na = r.m == null, pct = na ? 0 : Math.max(1.5, (r.m / max) * 100);
    return '<div class="bar' + (na ? " na" : "") + (r === best ? " best" : "") + '"><div class="lbl"><i class="dot" style="background:' + r.color + '"></i>' + r.name +
      '</div><div class="track"><div class="fill" style="background:' + r.color + '" data-w="' + pct + '"></div></div><div class="val">' + (na ? "Contact sales" : fmt$(r.m)) + "</div></div>";
  }).join("");
  requestAnimationFrame(() => document.querySelectorAll(".fill").forEach((f) => (f.style.width = f.dataset.w + "%")));

  $("rows").innerHTML = sorted.map((r) =>
    "<tr><td>" + r.name + "</td><td>" + r.usage + "</td><td>" + r.plan + (r.est ? " <span title='Estimate'>*</span>" : "") + '</td><td class="num">' + fmt$(r.m) + '</td><td class="num">' + (r.m == null ? "—" : fmt$(r.m * 12)) + "</td></tr>").join("");

  const second = priced.filter((r) => r !== best).sort((a, b) => a.m - b.m)[0];
  $("winner").textContent = best ? (best.m === 0 ? best.name + " is free at this volume" : "Cheapest: " + best.name + (second ? " — saves " + fmt$(Math.round((second.m - best.m) * 12)) + "/yr vs " + second.name : "")) : "";
  $("fine").textContent = "* Estimate. Billed " + st.bill + ". n8n Cloud converted from EUR at " + P.meta.eur_to_usd + ". Self-hosted = $" + st.vps + " VPS per ~" + fmtN(P.n8n_self.executions_per_server) + " runs" + (st.rate ? " + " + st.hrs + "h × $" + st.rate : "") + ". Excludes AI-step surcharges and tax.";
  $("c-steps").textContent = st.s;
  drawChart(runs);
  syncURL();
}

function drawChart(cur) {
  const W = 1000, H = 300, pl = 56, pr = 16, pt = 14, pb = 34;
  const xs = []; for (let i = 0; i <= 60; i++) xs.push(Math.round(100 * Math.pow(1e4, i / 60))); // 100..1M
  const X = (v) => pl + (Math.log10(v) - 2) / 4 * (W - pl - pr);
  const series = PLAT.map((p) => ({ p, pts: xs.map((x) => [x, cost(p.id, x, st.s, st).m]) }));
  const yTop = 10000, L = (v) => Math.log10(1 + Math.max(0, v)), Y = (v) => pt + (1 - L(Math.min(v, yTop)) / L(yTop)) * (H - pt - pb); // log y-axis
  let g = "";
  [0, 10, 100, 1000, 10000].forEach((v) => { const y = Y(v); g += '<line x1="' + pl + '" x2="' + (W - pr) + '" y1="' + y + '" y2="' + y + '" stroke="#1d2433"/><text x="' + (pl - 8) + '" y="' + (y + 4) + '" text-anchor="end">' + fmt$(v) + "</text>"; });
  [100, 1000, 1e4, 1e5, 1e6].forEach((v) => { g += '<text x="' + X(v) + '" y="' + (H - 10) + '" text-anchor="middle">' + fmtN(v) + " runs</text>"; });
  series.forEach((s) => {
    let d = "", pen = false;
    s.pts.forEach(([x, y]) => { if (y == null) { pen = false; return; } d += (pen ? "L" : "M") + X(x).toFixed(1) + " " + Y(y).toFixed(1); pen = true; });
    g += '<path d="' + d + '" fill="none" stroke="' + s.p.hex + '" stroke-width="2.4" stroke-linejoin="round"/>';
  });
  if (cur >= 100 && cur <= 1e6) g += '<line x1="' + X(cur) + '" x2="' + X(cur) + '" y1="' + pt + '" y2="' + (H - pb) + '" stroke="#7c9cff" stroke-dasharray="4 4"/><text x="' + (X(cur) + 6) + '" y="' + (pt + 12) + '" style="fill:#7c9cff">you</text>';
  $("chart").innerHTML = '<svg viewBox="0 0 ' + W + " " + H + '" preserveAspectRatio="none">' + g + "</svg>";
  $("legend").innerHTML = PLAT.map((p) => '<span><i class="dot" style="background:' + p.hex + '"></i>' + p.name + "</span>").join("");
}

// ---------- state <-> URL ----------
function syncURL() {
  const q = new URLSearchParams({ w: st.w, s: st.s, r: st.r, b: st.bill === "annual" ? "a" : "m", vps: st.vps, h: st.hrs, rate: st.rate });
  history.replaceState(null, "", "?" + q.toString());
}
function readURL() {
  const q = new URLSearchParams(location.search), num = (k, lo, hi, d) => { const v = parseFloat(q.get(k)); return isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
  st.w = num("w", 1, 100, st.w); st.s = num("s", 2, 30, st.s); st.r = num("r", R_MIN, R_MAX, st.r);
  st.bill = q.get("b") === "m" ? "monthly" : "annual"; st.vps = num("vps", 4, 60, st.vps); st.hrs = num("h", 0, 10, st.hrs); st.rate = num("rate", 0, 150, st.rate);
}
function pushInputs() { $("w").value = st.w; $("s").value = st.s; $("r").value = runsToSlider(st.r); $("vps").value = st.vps; $("hrs").value = st.hrs; $("rate").value = st.rate; }
function toast(t) { const el = $("toast"); el.textContent = t; el.classList.add("show"); setTimeout(() => el.classList.remove("show"), 1800); }
function track(ev, props) { if (typeof window.va === "function") window.va("event", { name: ev, data: props }); }

async function init() {
  P = await (await fetch("pricing-data.json", { cache: "no-cache" })).json();
  readURL(); pushInputs();
  $("w").addEventListener("input", (e) => { st.w = +e.target.value; clearPreset(); render(); });
  $("s").addEventListener("input", (e) => { st.s = +e.target.value; clearPreset(); render(); });
  $("r").addEventListener("input", (e) => { st.r = sliderToRuns(+e.target.value); clearPreset(); render(); });
  $("vps").addEventListener("input", (e) => { st.vps = +e.target.value; render(); });
  $("hrs").addEventListener("input", (e) => { st.hrs = +e.target.value; render(); });
  $("rate").addEventListener("input", (e) => { st.rate = +e.target.value; render(); });
  document.querySelectorAll("[data-preset]").forEach((b) => b.addEventListener("click", () => {
    Object.assign(st, PRESETS[b.dataset.preset]); pushInputs(); clearPreset(); b.classList.add("on"); render(); track("preset", { p: b.dataset.preset });
  }));
  document.querySelectorAll("[data-bill]").forEach((b) => b.addEventListener("click", () => { st.bill = b.dataset.bill; render(); }));
  $("share").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(location.href); toast("Link copied — your numbers are in the URL"); } catch { toast(location.href); }
    track("share");
  });
  document.querySelectorAll("[data-aff]").forEach((a) => a.addEventListener("click", (e) => { if (a.getAttribute("href") === "#") e.preventDefault(); track("affiliate_click", { to: a.dataset.aff }); }));
  $("sources").innerHTML = P.meta.sources.map((s) => '<li><a href="' + s.url + '" rel="nofollow noopener" target="_blank">' + s.name + "</a> — " + s.status + ", fetched " + s.fetched + "</li>").join("");
  render();
}
function clearPreset() { document.querySelectorAll("[data-preset]").forEach((b) => b.classList.remove("on")); }
init().catch((err) => { console.error(err); document.querySelector(".results").insertAdjacentHTML("afterbegin", "<p>Pricing data failed to load.</p>"); });
})();
