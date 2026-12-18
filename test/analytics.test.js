import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  CUSTOMIZE_DEBOUNCE_MS, POSTHOG_HOST, POSTHOG_KEY, debounce, flushPending, gumroadTarget, loadPostHog, resolveKey, trackEvent,
} from "../analytics.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

describe("analytics helper", () => {
  it("no-ops safely when PostHog is absent, null, or blocked", () => {
    assert.equal(trackEvent("gumroad_link_clicked", { target: "paid_kit" }), false); // node: no window
    assert.equal(trackEvent("x", {}, undefined), false);
    assert.equal(trackEvent("x", {}, null), false);
    assert.equal(trackEvent("x", {}, {}), false); // stub without capture
    assert.equal(trackEvent("x", {}, { capture: "nope" }), false);
    assert.equal(trackEvent("x", {}, 42), false);
  });

  it("no-ops safely when PostHog throws internally", () => {
    const boom = { capture() { throw new Error("blocked"); } };
    assert.doesNotThrow(() => assert.equal(trackEvent("x", {}, boom), false));
  });

  it("forwards events and properties when PostHog is available", () => {
    /** @type {[string, unknown][]} */
    const calls = [];
    const ph = { capture(/** @type {string} */ e, /** @type {unknown} */ p) { calls.push([e, p]); } };
    assert.equal(trackEvent("preset_selected", { preset_name: "agency" }, ph), true);
    assert.deepEqual(calls, [["preset_selected", { preset_name: "agency" }]]);
  });

  it("loadPostHog returns false without a DOM and never throws", () => {
    assert.doesNotThrow(() => assert.equal(loadPostHog(undefined), false));
    flushPending();
  });

  it("uses the US host and the public ingest token, with a validated override", () => {
    assert.equal(POSTHOG_HOST, "https://us.i.posthog.com");
    assert.equal(resolveKey(undefined), POSTHOG_KEY);
    assert.equal(resolveKey({ __POSTHOG_KEY__: "phc_override" }), "phc_override");
    assert.equal(resolveKey({ __POSTHOG_KEY__: "bad" }), POSTHOG_KEY);
  });

  it("maps both Gumroad links to their funnel targets", () => {
    const html = readFileSync(join(root, "index.html"), "utf8");
    assert.match(html, /data-aff="n8n-checklist"/);
    assert.match(html, /data-aff="n8n-kit"/);
    assert.equal(gumroadTarget("https://vdokania.gumroad.com/l/xqfpe", "n8n-checklist"), "free_checklist");
    assert.equal(gumroadTarget("https://vdokania.gumroad.com/l/smgyl", "n8n-kit"), "paid_kit");
    assert.equal(gumroadTarget("https://vdokania.gumroad.com/l/smgyl"), "paid_kit");
    assert.equal(gumroadTarget("https://example.com/", "other"), null);
  });

  it("debounces calculator_customized by ~1.5s and keeps only the last call", async () => {
    assert.equal(CUSTOMIZE_DEBOUNCE_MS, 1500);
    let n = 0;
    /** @type {number[]} */
    const seen = [];
    const d = debounce((/** @type {number} */ v) => { n++; seen.push(v); }, 30);
    d(1); d(2); d(3);
    assert.equal(n, 0);
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(n, 1);
    assert.deepEqual(seen, [3]);
  });

  it("ships analytics.js in the build and wires the four funnel events", () => {
    const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
    assert.match(pkg.scripts.build, /analytics\.js/);
    const app = readFileSync(join(root, "app.js"), "utf8");
    for (const ev of ["gumroad_link_clicked", "preset_selected", "calculator_customized", "share_link_copied"]) {
      assert.ok(app.includes('"' + ev + '"'), ev);
    }
    const src = readFileSync(join(root, "analytics.js"), "utf8");
    assert.match(src, /person_profiles: "identified_only"/);
    assert.match(src, /disable_session_recording: true/);
    assert.match(src, /respect_dnt: true/);
    assert.match(src, /s\.async = true/);
  });
});
