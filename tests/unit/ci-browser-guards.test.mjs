import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { compileFunction, runInNewContext } from "node:vm";
import ts from "typescript";

const require = createRequire(import.meta.url);
const origin = "https://candidate.example.test";

function harness(name) {
  const source = readFileSync(
    new URL("../e2e/harness/" + name + ".ts", import.meta.url),
    "utf8",
  );
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
      module: ts.ModuleKind.CommonJS,
    },
  });
  const exports = {};
  compileFunction(outputText, ["exports", "require"])(exports, (id) =>
    id === "./target" ? { resolveTarget: () => ({ origin }) } : require(id),
  );
  return exports;
}

test("browser admission stops if the verified host has no secure host-only bypass cookie", async () => {
  const { admitContext } = harness("fixtures");
  for (const cookies of [
    [],
    [{ name: "_vercel_jwt", domain: ".example.test", secure: true }],
  ]) {
    const context = {
      addInitScript: async () => {},
      cookies: async () => cookies,
      request: { get: async () => ({ status: () => 200 }) },
    };
    await assert.rejects(
      admitContext(context, { origin, bypassSecret: "fixture" }),
      /secure bypass cookie/,
    );
  }
});

test("login refuses an unexpected document before accessing either credential field", async () => {
  const { submitLogin } = harness("auth");
  const page = {
    goto: async (url) => assert.equal(url, origin + "/login"),
    waitForFunction: async (check, args) =>
      runInNewContext("(" + check.toString() + ")(args)", {
        args,
        location: new URL("https://other.example.test/login"),
      }),
    locator: () => assert.fail("No credential field may be accessed"),
  };
  await assert.rejects(
    submitLogin(page, { email: "unused", password: "unused" }),
    /unexpected page/,
  );
});

test("login waits for the form, then revalidates the document before entering credentials", async () => {
  const { submitLogin } = harness("auth");
  let ready = false;
  const page = {
    goto: async () => {},
    waitForFunction: async (check, expected) => {
      const probe = (form) =>
        runInNewContext("(" + check.toString() + ")(expected)", {
          expected,
          location: new URL(origin + "/login"),
          document: { querySelector: () => (form ? { form } : null) },
        });
      assert.equal(probe(null), false);
      assert.equal(probe({}), true);
      ready = true;
    },
    evaluate: async (check, args) => {
      assert.equal(ready, true);
      return runInNewContext("(" + check.toString() + ")(args)", {
        args,
        location: new URL("https://other.example.test/login"),
      });
    },
    locator: () =>
      assert.fail("No credential field may be accessed after navigation"),
  };
  await assert.rejects(
    submitLogin(page, { email: "unused", password: "unused" }),
    /unexpected page/,
  );
});
