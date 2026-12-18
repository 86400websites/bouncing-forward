import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compileFunction } from "node:vm";
import ts from "typescript";

const source = readFileSync(
  new URL("../../src/lib/home-webinar-banner.ts", import.meta.url),
  "utf8",
);
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText;
const banner = {};
compileFunction(compiled, ["exports"])(banner);

test("the banner ends at the start: 20 Jan 2027, 12:00 GMT = 14:00 SAST = 15:00 Amman", () => {
  const end = new Date(banner.HOME_WEBINAR_BANNER_ENDS_AT);
  assert.equal(end.toISOString(), "2027-01-20T12:00:00.000Z");
  const wall = (timeZone) =>
    new Intl.DateTimeFormat("en-GB", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(end);
  assert.equal(wall("Africa/Johannesburg"), "14:00");
  assert.equal(wall("Asia/Amman"), "15:00");
});

test("the banner shows before the start and never from it on", () => {
  const live = banner.isHomeWebinarBannerLive;
  assert.equal(live(new Date("2026-12-18T10:00:00Z")), true);
  assert.equal(live(new Date("2027-01-20T11:59:59.999Z")), true);
  assert.equal(live(new Date("2027-01-20T12:00:00.000Z")), false);
  assert.equal(live(new Date("2027-01-21T00:00:00Z")), false);
});

test("the button goes to /conversation and keeps the visitor's real source", () => {
  const url = new URL(banner.HOME_WEBINAR_BANNER_HREF, "https://example.test");
  assert.equal(url.pathname, "/conversation");
  assert.equal(url.searchParams.get("utm_campaign"), "webinar-2027-01-20");
  assert.equal(url.searchParams.get("utm_content"), "home-banner");
  assert.equal(url.searchParams.has("utm_source"), false);
  assert.equal(url.searchParams.has("utm_medium"), false);

  // The report's own rules: the labels add no source, so the referrer still
  // counts, and a visitor with no other source stays "other".
  const attribution = {};
  compileFunction(
    ts.transpileModule(
      readFileSync(
        new URL(
          "../../src/lib/webinar-campaign/attribution.ts",
          import.meta.url,
        ),
        "utf8",
      ),
      { compilerOptions: { module: ts.ModuleKind.CommonJS } },
    ).outputText,
    ["exports"],
  )(attribution);
  assert.equal(
    attribution.deriveSource(url.search, "https://www.linkedin.com/"),
    "linkedin",
  );
  assert.equal(attribution.deriveSource(url.search, ""), "other");
});
