import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { compileFunction } from "node:vm";
import ts from "typescript";

// Webinar registration (/api/webinar) against the real mailchimp.ts with a
// fake Mailchimp. Same isolated loader as critical-fixes.test.mjs: no env
// files, no network, no new test dependencies.
const require = createRequire(import.meta.url);
const env = {
  MAILCHIMP_API_KEY: "unit-placeholder",
  MAILCHIMP_AUDIENCE_ID: "unit-audience",
  MAILCHIMP_SERVER_PREFIX: "unit",
};

function load(path, mocks = {}, fetcher, testEnv = env) {
  const filename = new URL(`../../src/${path}`, import.meta.url);
  const source = ts.transpileModule(readFileSync(filename, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  }).outputText;
  const mod = { exports: {} };
  compileFunction(source, [
    "require",
    "module",
    "exports",
    "process",
    "fetch",
    "console",
  ])(
    (id) => {
      if (Object.hasOwn(mocks, id)) return mocks[id];
      assert.ok(!id.startsWith("@/"), `Unmocked application dependency: ${id}`);
      return require(id);
    },
    mod,
    mod.exports,
    { env: testEnv, cwd: process.cwd },
    fetcher ??
      (() => {
        throw new Error("Unexpected network request");
      }),
    { info() {}, warn() {}, error() {} },
  );
  return mod.exports;
}

const webinarLib = load("lib/webinar.ts");
const openWebinar = { ...webinarLib, isWebinarOver: () => false };

function fakeMailchimp({ rejectMergeFields = false, putError } = {}) {
  const calls = [];
  const fetcher = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, body });
    if (url.endsWith("/tags")) return new Response(null, { status: 204 });
    if (putError) return Response.json(putError, { status: 400 });
    if (rejectMergeFields && "COUNTRY" in body.merge_fields) {
      return Response.json(
        {
          title: "Invalid Resource",
          status: 400,
          detail: "Your merge fields were invalid.",
        },
        { status: 400 },
      );
    }
    return Response.json({ status: "subscribed" });
  };
  return { calls, fetcher };
}

function routeWith(mailchimpFetcher, webinar = openWebinar) {
  const mailchimp = load("lib/mailchimp.ts", {}, mailchimpFetcher);
  return load("app/api/webinar/route.ts", {
    "@/lib/mailchimp": mailchimp,
    "@/lib/webinar": webinar,
  });
}

function register(overrides = {}) {
  return new Request("http://localhost/api/webinar", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      first_name: "Ann",
      last_name: "Lee",
      email: "ann@example.invalid",
      country: "Kenya",
      session: "19:00 SAST",
      ...overrides,
    }),
  });
}

test("registration restores the contact, sends name + country, and tags the session", async () => {
  const mc = fakeMailchimp();
  const response = await routeWith(mc.fetcher).POST(register());
  assert.equal(response.status, 200);
  const put = mc.calls.find((c) => !c.url.endsWith("/tags"));
  assert.equal(put.body.status, "subscribed", "explicit opt-in restores");
  assert.deepEqual(put.body.merge_fields, {
    FNAME: "Ann",
    LNAME: "Lee",
    COUNTRY: "Kenya",
  });
  const tags = mc.calls.find((c) => c.url.endsWith("/tags"));
  assert.deepEqual(
    tags.body.tags.map((t) => t.name),
    ["webinar", "webinar-oct21-1900"],
  );
});

test("audience without a COUNTRY field: retries without it and still registers", async () => {
  const mc = fakeMailchimp({ rejectMergeFields: true });
  const response = await routeWith(mc.fetcher).POST(register());
  assert.equal(response.status, 200);
  const puts = mc.calls.filter((c) => !c.url.endsWith("/tags"));
  assert.equal(puts.length, 2);
  assert.deepEqual(puts[1].body.merge_fields, { FNAME: "Ann", LNAME: "Lee" });
  assert.equal(mc.calls.filter((c) => c.url.endsWith("/tags")).length, 1);
});

test("other Mailchimp 400s are not retried and never tag", async () => {
  const mc = fakeMailchimp({
    putError: {
      title: "Invalid Resource",
      detail: "ann@example.invalid looks fake or invalid",
    },
  });
  const response = await routeWith(mc.fetcher).POST(register());
  assert.equal(response.status, 400);
  assert.equal(mc.calls.length, 1, "one PUT, no retry, no tags");
});

test("after the event, registration is closed without contacting Mailchimp", async () => {
  const route = routeWith(undefined, {
    ...webinarLib,
    isWebinarOver: () => true,
  });
  const response = await route.POST(register());
  assert.equal(response.status, 410);
});

test("every session has both a Mailchimp tag and a Zoom link", () => {
  assert.deepEqual(
    Object.keys(webinarLib.WEBINAR_SESSION_TAGS).sort(),
    Object.keys(webinarLib.WEBINAR_ZOOM_LINKS).sort(),
  );
  for (const link of Object.values(webinarLib.WEBINAR_ZOOM_LINKS)) {
    assert.match(link, /^https:\/\/[a-z0-9.]*zoom\.us\//);
  }
});

const slug = "everyone-thinks-youre-fine";
const gateUrl = `http://localhost/webinar/workbooks/${slug}`;

function recordedWorkbook({
  optIn = false,
  tagError = false,
  statuses = {},
  deploymentEnv = {},
} = {}) {
  const testEnv = {
    ...env,
    WEBINAR_WORKBOOK_SECRET: "test-only-secret-for-signing-workbook-access",
    ...(optIn ? { WEBINAR_WORKBOOK_SINGLE_OPT_IN: "true" } : {}),
    ...deploymentEnv,
  };
  const calls = [];
  const members = new Map(Object.entries(statuses));
  const mailchimp = load("lib/mailchimp.ts", {}, async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, body });
    if (url.endsWith("/tags")) {
      return new Response(null, { status: tagError ? 500 : 204 });
    }
    const status =
      body.status ?? members.get(body.email_address) ?? body.status_if_new;
    members.set(body.email_address, status);
    return Response.json({ status });
  });
  const access = load("lib/webinar-workbook-access.ts", {}, undefined, testEnv);
  const mocks = {
    "@/lib/mailchimp": mailchimp,
    "@/lib/recorded-webinars": load("lib/recorded-webinars.ts"),
    "@/lib/request-origin": load(
      "lib/request-origin.ts",
      { "@/lib/site": { SITE_URL: "https://www.bouncing-forward.com" } },
      undefined,
      testEnv,
    ),
    "@/lib/webinar-workbook-access": access,
  };
  return {
    calls,
    members,
    access,
    route: load("app/webinar/workbooks/[slug]/route.ts", mocks),
    files: load("app/webinar/workbooks/[slug]/[format]/route.ts", mocks),
  };
}

function requestWorkbook(
  route,
  body,
  origin = "http://localhost",
  host = "localhost",
) {
  return route.POST(
    new Request(gateUrl, {
      method: "POST",
      headers: {
        host,
        origin,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ slug }) },
  );
}

const previewHost = "bouncing-forward-git-workbook.vercel.app";
const previewEnv = {
  VERCEL: "1",
  VERCEL_ENV: "preview",
  VERCEL_URL: previewHost,
};

test("Preview workbook signup is disabled by default and cannot be enabled by the request", async () => {
  const { route, calls } = recordedWorkbook({ deploymentEnv: previewEnv });
  const response = await requestWorkbook(
    route,
    { email: "reader@example.net", mode: "mock", mocked: true },
    `https://${previewHost}`,
    previewHost,
  );
  assert.equal(response.status, 503);
  assert.equal(response.headers.get("set-cookie"), null);
  assert.equal(calls.length, 0);
});

test("the Preview mock still validates, issues a scoped Secure cookie, and makes no provider calls", async () => {
  const { route, calls, access } = recordedWorkbook({
    optIn: true,
    deploymentEnv: { ...previewEnv, WEBINAR_WORKBOOK_PREVIEW_MODE: "mock" },
  });
  const submit = (email) =>
    requestWorkbook(
      route,
      { email, marketing: true },
      `https://${previewHost}`,
      previewHost,
    );
  assert.equal((await submit("invalid")).status, 400);
  const response = await submit("reader@example.net");
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, mocked: true });
  const cookie = response.headers.get("set-cookie");
  assert.match(cookie, /; Secure/i);
  assert.ok(access.hasWorkbookAccess(slug, cookie.split(";")[0].split("=")[1]));
  assert.equal(calls.length, 0);
});

test("Production ignores the mock flag and an unidentified Vercel deployment fails closed", async () => {
  const production = recordedWorkbook({
    deploymentEnv: {
      ...previewEnv,
      VERCEL_ENV: "production",
      WEBINAR_WORKBOOK_PREVIEW_MODE: "mock",
    },
  });
  const result = await requestWorkbook(
    production.route,
    { email: "reader@example.net" },
    "https://www.bouncing-forward.com",
    "www.bouncing-forward.com",
  );
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), { ok: true });
  assert.equal(production.calls.length, 2);

  const unidentified = recordedWorkbook({
    deploymentEnv: { VERCEL: "1", WEBINAR_WORKBOOK_PREVIEW_MODE: "mock" },
  });
  assert.equal(
    (await requestWorkbook(unidentified.route, { email: "reader@example.net" }))
      .status,
    503,
  );
  assert.equal(unidentified.calls.length, 0);
});

test("recorded webinar records one normalized contact, with tags and no marketing by default", async () => {
  const { route, calls, members, access } = recordedWorkbook();
  const first = await requestWorkbook(route, {
    email: "  Reader@Example.net ",
    marketing: true,
  });
  const duplicate = await requestWorkbook(route, {
    email: "reader@example.net",
  });
  assert.equal(first.status, 200);
  assert.equal(duplicate.status, 200);
  assert.equal(members.size, 1);
  assert.equal(members.get("reader@example.net"), "transactional");
  assert.equal(calls[0].url, calls[2].url);
  assert.deepEqual(calls[0].body, {
    email_address: "reader@example.net",
    status_if_new: "transactional",
  });
  assert.deepEqual(calls[1].body.tags, [
    { name: "webinar-workbook", status: "active" },
    { name: "webinar-everyone-thinks-youre-fine", status: "active" },
  ]);
  const cookie = first.headers.get("set-cookie");
  assert.match(cookie, /HttpOnly/i);
  assert.match(cookie, /Path=\/webinar/i);
  assert.match(cookie, /SameSite=lax/i);
  const token = cookie.split(";")[0].split("=")[1];
  assert.ok(access.hasWorkbookAccess(slug, token));
  assert.equal(access.hasWorkbookAccess("future-webinar", token), false);
  assert.equal(access.hasWorkbookAccess(slug, token + "x"), false);
  assert.equal(
    access.hasWorkbookAccess(slug, token.replace(/^\d+/, "1")),
    false,
  );
});

test("workbook consent is optional and preserves previously unsubscribed contacts", async () => {
  const email = "opted-out@example.net";
  const { route, calls, members } = recordedWorkbook({
    optIn: true,
    statuses: { [email]: "unsubscribed" },
  });
  assert.equal(
    (await requestWorkbook(route, { email, marketing: true })).status,
    200,
  );
  assert.equal(members.get(email), "unsubscribed");
  assert.equal("status" in calls[0].body, false);
  await requestWorkbook(route, { email: "new@example.net", marketing: true });
  await requestWorkbook(route, { email: "no-consent@example.net" });
  assert.equal(members.get("new@example.net"), "subscribed");
  assert.equal(members.get("no-consent@example.net"), "transactional");
});

test("invalid workbook requests and Mailchimp failures never issue access", async () => {
  const { route, calls } = recordedWorkbook({ tagError: true });
  assert.equal(
    (
      await requestWorkbook(
        route,
        { email: "reader@example.net" },
        "https://elsewhere.example",
      )
    ).status,
    403,
  );
  assert.equal((await requestWorkbook(route, null)).status, 400);
  assert.equal((await requestWorkbook(route, { email: 7 })).status, 400);
  assert.equal(
    (
      await requestWorkbook(route, {
        email: "reader@example.net",
        company: "bot",
      })
    ).status,
    400,
  );
  assert.equal(calls.length, 0);
  const failed = await requestWorkbook(route, { email: "reader@example.net" });
  assert.equal(failed.status, 502);
  assert.equal(failed.headers.get("set-cookie"), null);
  await requestWorkbook(route, { email: "invalid" });
  const limited = await requestWorkbook(route, { email: "reader@example.net" });
  assert.equal(limited.status, 429);
  assert.ok(limited.headers.get("retry-after"));
});

test("both workbook formats enforce private access before returning the original bytes", async () => {
  const { files, access } = recordedWorkbook();
  for (const [format, extension] of [
    ["interactive", "html"],
    ["pdf", "pdf"],
  ]) {
    const params = Promise.resolve({ slug, format });
    const request = (value, query = "") => ({
      cookies: { get: () => ({ value }) },
      nextUrl: new URL(`${gateUrl}/${format}${query}`),
    });
    const blocked = await files.GET(request("invalid"), { params });
    assert.equal(blocked.status, 401);
    assert.match(blocked.headers.get("x-robots-tag"), /noindex/i);
    const result = await files.GET(
      request(access.issueWorkbookAccess(slug, false).value),
      { params },
    );
    assert.equal(result.status, 200);
    assert.match(result.headers.get("cache-control"), /private, no-store/);
    assert.deepEqual(
      Buffer.from(await result.arrayBuffer()),
      readFileSync(
        new URL(
          `../../private-content/webinar/everyone-thinks-youre-fine-workbook.${extension}`,
          import.meta.url,
        ),
      ),
    );
    if (format === "pdf") {
      assert.match(result.headers.get("content-disposition"), /^attachment/);
      const bytes = await files.GET(
        request(
          access.issueWorkbookAccess(slug, false).value,
          "?delivery=bytes",
        ),
        { params },
      );
      assert.equal(bytes.headers.get("content-disposition"), null);
      assert.equal(
        bytes.headers.get("content-type"),
        "application/octet-stream",
      );
      assert.equal(
        (await bytes.arrayBuffer()).byteLength,
        Number(bytes.headers.get("content-length")),
      );
    } else
      assert.match(
        result.headers.get("content-security-policy"),
        /connect-src 'none'/,
      );
  }
});
