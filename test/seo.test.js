import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { selfHostSavings } from "../pricing.js";

const root = new URL("..", import.meta.url);
const html = readFileSync(new URL("index.html", root), "utf8");
const app = readFileSync(new URL("app.js", root), "utf8");

describe("selfHostSavings", () => {
  it("compares self-hosted n8n with the most expensive priced cloud option", () => {
    const sv = selfHostSavings([
      { id: "zap", name: "Zapier", m: 100 },
      { id: "make", name: "Make", m: 40 },
      { id: "n8n", name: "n8n Cloud", m: 60 },
      { id: "self", name: "n8n self-hosted", m: 44.5 },
      { id: "ap", name: "Activepieces", m: 20 },
    ]);
    assert.equal(sv.kind, "saves");
    assert.equal(sv.compareName, "Zapier");
    assert.equal(sv.monthly, 55.5);
    assert.equal(sv.annual, 666);
  });
  it("ignores cloud options that need a sales quote", () => {
    const sv = selfHostSavings([
      { id: "zap", name: "Zapier", m: null },
      { id: "make", name: "Make", m: 300 },
      { id: "self", name: "n8n self-hosted", m: 50 },
    ]);
    assert.equal(sv.compareName, "Make");
    assert.equal(sv.monthly, 250);
  });
  it("reports when self-hosting costs more, ties, and missing data", () => {
    assert.equal(selfHostSavings([{ id: "make", name: "Make", m: 0 }, { id: "self", name: "s", m: 44.5 }]).kind, "costs_more");
    assert.equal(selfHostSavings([{ id: "make", name: "Make", m: 10 }, { id: "self", name: "s", m: 10 }]).kind, "same");
    assert.equal(selfHostSavings([{ id: "zap", name: "Zapier", m: null }, { id: "self", name: "s", m: 10 }]).kind, "unknown");
  });
});

describe("technical SEO files", () => {
  it("robots.txt allows crawlers and points to the sitemap", () => {
    const robots = readFileSync(new URL("robots.txt", root), "utf8");
    assert.match(robots, /User-agent: \*/);
    assert.match(robots, /Allow: \//);
    assert.match(robots, /Sitemap: https:\/\/automationbill\.vercel\.app\/sitemap\.xml/);
  });
  it("sitemap.xml lists the homepage with a lastmod date", () => {
    assert.ok(existsSync(new URL("sitemap.xml", root)));
    const sm = readFileSync(new URL("sitemap.xml", root), "utf8");
    assert.match(sm, /<loc>https:\/\/automationbill\.vercel\.app\/<\/loc>/);
    assert.match(sm, /<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/);
    const pkg = JSON.parse(readFileSync(new URL("package.json", root), "utf8"));
    assert.match(pkg.scripts.build, /sitemap\.xml/);
  });
  it("has canonical, OG, Twitter and SoftwareApplication + FAQPage JSON-LD", () => {
    assert.match(html, /<link rel="canonical" href="https:\/\/automationbill\.vercel\.app\/">/);
    for (const tag of ["og:title", "og:description", "og:url", "og:type", "og:image"]) assert.match(html, new RegExp('property="' + tag + '"'));
    for (const tag of ["twitter:card", "twitter:title", "twitter:description", "twitter:image"]) assert.match(html, new RegExp('name="' + tag + '"'));
    assert.match(html, /<title>[^<]*Zapier vs Make vs Self-Hosted n8n Cost Calculator[^<]*<\/title>/);
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
    const types = blocks.map((b) => b["@type"]);
    assert.ok(types.includes("SoftwareApplication"));
    const faq = blocks.find((b) => b["@type"] === "FAQPage");
    assert.ok(faq && faq.mainEntity.length >= 4);
    // Every FAQ answer in JSON-LD must be visible on the page.
    for (const q of faq.mainEntity) assert.ok(html.includes("<summary>" + q.name + "</summary>"), q.name);
    assert.ok(!/google-site-verification" content="(?!REAL_TOKEN)/.test(html));
  });
});

describe("savings card", () => {
  it("links Benchlog Episode #2 and both Gumroad CTAs with UTM + placement", () => {
    assert.match(html, /href="https:\/\/youtu\.be\/yoJDphdQNHQ"/);
    assert.match(html, /href="https:\/\/vdokania\.gumroad\.com\/l\/xqfpe\?utm_source=automationbill&amp;utm_medium=calculator&amp;utm_campaign=savings_card"[^>]*data-placement="savings_card_free"/);
    assert.match(html, /href="https:\/\/vdokania\.gumroad\.com\/l\/smgyl\?utm_source=automationbill&amp;utm_medium=calculator&amp;utm_campaign=savings_card"[^>]*data-placement="savings_card_paid"/);
    assert.match(html, /150 concurrent webhooks/);
    assert.match(html, /2,000 concurrent with 0 errors/);
  });
  it("passes placement on gumroad_link_clicked only when present", () => {
    assert.match(app, /"gumroad_link_clicked", placement \? \{ target, url: href, placement \} : \{ target, url: href \}/);
    for (const ev of ["preset_selected", "calculator_customized", "share_link_copied"]) assert.ok(app.includes('"' + ev + '"'), ev);
  });
});
