// Lightweight, privacy-friendly PostHog funnel tracking for AutomationBill.
// Pure static module (no bundler), so the public client ingest token lives here.
// It is a write-only public key, safe to ship in browser code.

export const POSTHOG_HOST = "https://us.i.posthog.com";
export const POSTHOG_ASSETS = "https://us-assets.i.posthog.com/static/array.js";
export const POSTHOG_KEY = "phc_u5n4nziB7ymgXePPHWrk6K9G7w4uGhSt36nDf8Z2GR4K";
export const CUSTOMIZE_DEBOUNCE_MS = 1500;

/** @typedef {{ capture: (event: string, props?: Record<string, unknown>) => unknown, init?: (key: string, config: Record<string, unknown>) => unknown, [k: string]: unknown }} PostHogLike */
/** @typedef {{ posthog?: unknown, __POSTHOG_KEY__?: unknown, __POSTHOG_HOST__?: unknown }} AnalyticsWindow */

let loading = false;
let initialized = false;
const PENDING_MAX = 50;
/** @type {{ event: string, props: Record<string, unknown> }[]} */
const pending = [];

/**
 * Public ingest token. Optional runtime override via window.__POSTHOG_KEY__
 * (set before app.js loads). Falls back to the built-in public key.
 * @param {AnalyticsWindow | undefined} [win]
 */
export function resolveKey(win) {
  const override = win && win.__POSTHOG_KEY__;
  return typeof override === "string" && override.startsWith("phc_") ? override : POSTHOG_KEY;
}

/** @param {AnalyticsWindow | undefined} [win] */
export function resolveHost(win) {
  const override = win && win.__POSTHOG_HOST__;
  return typeof override === "string" && /^https:\/\//.test(override) ? override : POSTHOG_HOST;
}

/** Send events queued while posthog-js was still loading. */
export function flushPending() {
  initialized = true;
  const items = pending.splice(0);
  for (const it of items) trackEvent(it.event, it.props);
}

/**
 * Send an event. Never throws: if PostHog is absent, blocked by an ad blocker,
 * or errors internally, this is a silent no-op. Events fired while the
 * async script is still loading are queued and flushed after init.
 * @param {string} event
 * @param {Record<string, unknown>} [props]
 * @param {unknown} [client] defaults to window.posthog
 * @returns {boolean} true if the event was handed to PostHog
 */
export function trackEvent(event, props, client) {
  try {
    const explicit = client !== undefined;
    const ph = /** @type {PostHogLike | undefined} */ (
      explicit ? client : typeof window !== "undefined" ? /** @type {AnalyticsWindow} */ (window).posthog : undefined
    );
    const ready = !!ph && typeof ph === "object" && typeof ph.capture === "function" && (explicit || !loading || initialized);
    if (!ready) {
      if (!explicit && loading && pending.length < PENDING_MAX) pending.push({ event, props: props || {} });
      return false;
    }
    /** @type {PostHogLike} */ (ph).capture(event, props || {});
    return true;
  } catch {
    return false;
  }
}

/**
 * Map a Gumroad link to its funnel target.
 * @param {string} href
 * @param {string} [aff] value of data-aff
 * @returns {"free_checklist" | "paid_kit" | null}
 */
export function gumroadTarget(href, aff) {
  if (aff === "n8n-checklist" || /gumroad\.com\/l\/xqfpe\b/.test(href)) return "free_checklist";
  if (aff === "n8n-kit" || /gumroad\.com\/l\/smgyl\b/.test(href)) return "paid_kit";
  return null;
}

/**
 * Trailing debounce. The wrapped function's errors are swallowed.
 * @template {unknown[]} A
 * @param {(...args: A) => void} fn
 * @param {number} ms
 */
export function debounce(fn, ms) {
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let t;
  return (/** @type {A} */ ...args) => {
    if (t !== undefined) clearTimeout(t);
    t = setTimeout(() => {
      t = undefined;
      try { fn(...args); } catch { /* analytics must never break the page */ }
    }, ms);
  };
}

/**
 * Load posthog-js asynchronously. Injects the script directly so a blocked
 * request fails quietly (onerror), and any failure is swallowed.
 * @param {(Window & typeof globalThis) | undefined} [win]
 * @returns {boolean} true if loading was started or PostHog was already present
 */
export function loadPostHog(win = typeof window !== "undefined" ? window : undefined) {
  try {
    if (!win || !win.document) return false;
    const w = /** @type {AnalyticsWindow} */ (win);
    if (w.posthog && typeof w.posthog === "object") return true;
    const doc = win.document;
    const host = resolveHost(w);
    const s = doc.createElement("script");
    s.src = host === POSTHOG_HOST ? POSTHOG_ASSETS : host.replace(".i.posthog.com", "-assets.i.posthog.com") + "/static/array.js";
    s.async = true;
    s.crossOrigin = "anonymous";
    s.onerror = () => { loading = false; pending.length = 0; /* blocked or offline: tracking stays a no-op */ };
    s.onload = () => {
      try {
        const ph = /** @type {PostHogLike | undefined} */ (w.posthog);
        if (!ph || typeof ph.init !== "function") { loading = false; pending.length = 0; return; }
        ph.init(resolveKey(w), {
          api_host: host,
          person_profiles: "identified_only",
          disable_session_recording: true,
          respect_dnt: true,
          autocapture: false,
          capture_pageview: true,
          capture_pageleave: false,
          disable_surveys: true,
          loaded: () => { flushPending(); },
        });
        // init is synchronous for config; flush in case loaded() is not called.
        flushPending();
      } catch { loading = false; pending.length = 0; }
    };
    (doc.head || doc.documentElement).appendChild(s);
    loading = true;
    return true;
  } catch {
    return false;
  }
}
