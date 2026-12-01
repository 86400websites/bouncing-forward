import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compileFunction } from "node:vm";
import ts from "typescript";

// Exercise the same sitemap module Next serves with a controllable publishing clock.
const source = readFileSync(
  new URL("../../src/app/sitemap.ts", import.meta.url),
  "utf8",
);
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText;
test("the sitemap refreshes the published blog inventory on each regeneration", () => {
  const inventory = [{ slug: "already-published" }];
  const exports = {};
  compileFunction(compiled, ["exports", "require"])(exports, (name) => {
    if (name === "@/lib/site") return { SITE_URL: "https://example.test" };
    if (name === "@/lib/blog") return { publishedPosts: () => [...inventory] };
    throw new Error("Unexpected import: " + name);
  });
  const blogPaths = () =>
    exports
      .default()
      .map((entry) => new URL(entry.url).pathname)
      .filter((path) => path.startsWith("/blog/"));
  assert.deepEqual(blogPaths(), ["/blog/already-published"]);
  inventory.push({ slug: "just-published" });
  assert.deepEqual(blogPaths(), [
    "/blog/already-published",
    "/blog/just-published",
  ]);
  assert.equal(exports.revalidate, 3600);
});
