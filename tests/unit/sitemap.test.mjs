import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compileFunction } from "node:vm";
import ts from "typescript";

function transpile(path) {
  const source = readFileSync(new URL(path, import.meta.url), "utf8");
  return ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText;
}

const compiled = transpile("../../src/app/sitemap.ts");
const recordedWebinars = transpile("../../src/lib/recorded-webinars.ts");

// Exercise the sitemap Next serves with controllable deployment and blog states.
function loadSitemap(inventory, environment) {
  const recorded = {};
  compileFunction(recordedWebinars, ["exports", "process"])(recorded, {
    env: { VERCEL_ENV: environment },
  });
  const exports = {};
  compileFunction(compiled, ["exports", "require"])(exports, (name) => {
    if (name === "@/lib/site") return { SITE_URL: "https://example.test" };
    if (name === "@/lib/blog") return { publishedPosts: () => [...inventory] };
    if (name === "@/lib/recorded-webinars") return recorded;
    throw new Error("Unexpected import: " + name);
  });
  return exports;
}

test("the sitemap refreshes the published blog inventory on each regeneration", () => {
  const inventory = [{ slug: "already-published" }];
  const sitemap = loadSitemap(inventory, "production");
  const blogPaths = () =>
    sitemap
      .default()
      .map((entry) => new URL(entry.url).pathname)
      .filter((path) => path.startsWith("/blog/"));
  assert.deepEqual(blogPaths(), ["/blog/already-published"]);
  inventory.push({ slug: "just-published" });
  assert.deepEqual(blogPaths(), [
    "/blog/already-published",
    "/blog/just-published",
  ]);
  assert.equal(sitemap.revalidate, 3600);
});

test("the webinar library is listed in Production and omitted on Preview", () => {
  const paths = (environment) =>
    loadSitemap([], environment)
      .default()
      .map((entry) => new URL(entry.url).pathname);
  assert.ok(paths("production").includes("/webinar"));
  assert.ok(paths(undefined).includes("/webinar"));
  assert.ok(!paths("preview").includes("/webinar"));
  assert.deepEqual(
    paths("production").filter((path) => path !== "/webinar"),
    paths("preview"),
  );
});
