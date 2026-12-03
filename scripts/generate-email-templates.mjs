#!/usr/bin/env node
/**
 * Bouncing Forward webinar emails: regenerates the Webinar Manager's copy of
 * the seven email templates (sprint W3).
 *
 *   node scripts/generate-email-templates.mjs           write the module when it differs
 *   node scripts/generate-email-templates.mjs --check   compare only; exit 1 when it differs
 *
 * The seven templates in docs/content/webinar-emails/ (the files the
 * operations tool names in TEMPLATE_FILES, scripts/webinar-campaign.mjs)
 * become string constants in src/lib/webinar-campaign/email-templates.ts:
 * each one exactly the file's text with LF line endings, so the Manager
 * renders from the same words the operations tool renders from. Run it after
 * changing a template; the unit tests fail while the two differ.
 *
 * It reads the seven template files and writes one file, the module, only
 * when the module's text changes (through a temporary file next to it,
 * renamed over it). --check writes nothing at all. It contacts nothing and
 * prints names and paths only. The module is formatted with the repo's own
 * Prettier settings, as `pnpm exec prettier --write` would format it.
 *
 * Plain Node ESM for Node 20 or later, no dependencies beyond Node built-ins
 * and the repo's own `prettier`. Unit tests can import this file (the command
 * line runs only when the file is invoked directly) and drive runGenerator()
 * with other folders.
 *
 * Exit codes: 0 up to date (or written); 1 a template is missing, or --check
 * found a difference; 2 wrong usage.
 */

import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { isAbsolute, relative, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

import { TEMPLATE_FILES } from "./webinar-campaign.mjs";

const ROOT_URL = new URL("../", import.meta.url);
/** Resolves the repo's own dev dependencies (prettier and its plugins). */
const repoRequire = createRequire(new URL("package.json", ROOT_URL));

/** The folder the templates come from and the module this script writes. */
export const DEFAULT_GENERATOR_PATHS = Object.freeze({
  templates: new URL("docs/content/webinar-emails/", ROOT_URL),
  module: new URL("src/lib/webinar-campaign/email-templates.ts", ROOT_URL),
});

export const GENERATOR_USAGE = `Bouncing Forward webinar emails: the Webinar Manager's copy of the templates (sprint W3)

Usage: node scripts/generate-email-templates.mjs [--check]

  (no option)  regenerate src/lib/webinar-campaign/email-templates.ts from the
               seven templates in docs/content/webinar-emails/, when it differs
  --check      compare only, write nothing; exit 1 when the module differs
  -h, --help   show this text

Contacts nothing; prints names and paths only.`;

class UsageError extends Error {
  constructor(message) {
    super(message);
    this.name = "UsageError";
  }
}

/** The email ids, in order ("01" ... "07"). */
const EMAIL_IDS = Object.freeze(Object.keys(TEMPLATE_FILES).sort());

/** A path for messages: relative to the repo when inside it, "/" separators. */
function displayPath(url) {
  const absolute = fileURLToPath(url);
  const fromRoot = relative(fileURLToPath(ROOT_URL), absolute);
  const inside =
    fromRoot !== "" && !fromRoot.startsWith("..") && !isAbsolute(fromRoot);
  const shown = (inside ? fromRoot : absolute).split(sep).join("/");
  return url.href.endsWith("/") && !shown.endsWith("/") ? `${shown}/` : shown;
}

function toFileUrl(value, directory) {
  const url = value instanceof URL ? value : pathToFileURL(String(value));
  return directory && !url.href.endsWith("/") ? new URL(`${url.href}/`) : url;
}

/** The folder and module a run uses; tests may point elsewhere. */
export function resolveGeneratorPaths(paths = {}) {
  return {
    templates: toFileUrl(
      paths.templates ?? DEFAULT_GENERATOR_PATHS.templates,
      true,
    ),
    module: toFileUrl(paths.module ?? DEFAULT_GENERATOR_PATHS.module, false),
  };
}

/** A file's text with CRLF and lone CR line endings turned into LF. */
export function toLf(text) {
  return String(text).replace(/\r\n?/g, "\n");
}

/**
 * The seven templates' texts (LF line endings), by email id. `missing` lists
 * the template files that do not exist; `extra` lists other .html files in
 * the folder (a renamed template would otherwise go unnoticed).
 */
export function readTemplates(templatesUrl) {
  const directory = toFileUrl(templatesUrl, true);
  const templates = {};
  const missing = [];
  for (const id of EMAIL_IDS) {
    const url = new URL(TEMPLATE_FILES[id], directory);
    if (!existsSync(url)) {
      missing.push(TEMPLATE_FILES[id]);
      continue;
    }
    templates[id] = toLf(readFileSync(url, "utf8"));
  }
  const known = new Set(Object.values(TEMPLATE_FILES));
  const extra = existsSync(directory)
    ? readdirSync(directory)
        .filter((name) => name.endsWith(".html") && !known.has(name))
        .sort()
    : [];
  return { templates, missing, extra };
}

/**
 * A template as a TypeScript template literal: the backslash, the backtick
 * and "${" are escaped, and so is any character that would be invisible or
 * break a line in the source (other control characters, U+2028, U+2029 and
 * the byte-order mark), so the constant holds the file's text exactly.
 */
export function templateLiteral(text) {
  let body = "";
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    const code = text.charCodeAt(index);
    if (char === "\\") body += "\\\\";
    else if (char === "`") body += "\\`";
    else if (char === "$" && text[index + 1] === "{") body += "\\$";
    else if (char === "\n" || char === "\t") body += char;
    else if (
      code < 0x20 ||
      code === 0x7f ||
      code === 0x2028 ||
      code === 0x2029 ||
      code === 0xfeff
    ) {
      body += `\\u${code.toString(16).padStart(4, "0")}`;
    } else body += char;
  }
  return `\`${body}\``;
}

const MODULE_HEADER = `/**
 * GENERATED by scripts/generate-email-templates.mjs: do not edit by hand.
 *
 * The seven webinar email templates from docs/content/webinar-emails/, as
 * string constants: each one exactly its file's text, with LF line endings.
 * The Webinar Manager renders its emails from these (email-render.ts), so a
 * deployment always carries the templates it was built with, and they match
 * what the operations tool (scripts/webinar-campaign.mjs) renders.
 *
 * After changing a template, run
 *   node scripts/generate-email-templates.mjs
 * and commit both; \`--check\` compares only. The unit tests fail while the
 * module and the files differ.
 *
 * Server-side only: never import this module from a client component.
 */`;

/** The module's source text before Prettier. */
export function buildModuleSource(templates) {
  const lines = [
    MODULE_HEADER,
    "",
    'import type { EmailId } from "./timing";',
    "",
    "/** The template file behind each email, in docs/content/webinar-emails/. */",
    "export const EMAIL_TEMPLATE_FILES: Readonly<Record<EmailId, string>> = {",
    ...EMAIL_IDS.map(
      (id) => `  ${JSON.stringify(id)}: ${JSON.stringify(TEMPLATE_FILES[id])},`,
    ),
    "};",
    "",
    "/** Each template's text, exactly as in its file (LF line endings). */",
    "export const EMAIL_TEMPLATES: Readonly<Record<EmailId, string>> = {",
    ...EMAIL_IDS.map(
      (id) => `  ${JSON.stringify(id)}: ${templateLiteral(templates[id])},`,
    ),
    "};",
    "",
  ];
  return lines.join("\n");
}

/** Prettier with the repo's own settings, as `pnpm exec prettier --write`. */
async function formatTypeScript(source, fileUrl) {
  let formatter;
  try {
    formatter = repoRequire("prettier");
  } catch {
    throw new UsageError(
      "the repo's prettier package is not installed: run `pnpm install` once in the project folder",
    );
  }
  const filepath = fileURLToPath(fileUrl);
  const config = (await formatter.resolveConfig(filepath)) ?? {};
  const plugins = (config.plugins ?? []).map((plugin) => {
    if (typeof plugin !== "string") return plugin;
    try {
      return repoRequire.resolve(plugin);
    } catch {
      throw new UsageError(
        `the Prettier plugin ${plugin} is not installed: run \`pnpm install\` once in the project folder`,
      );
    }
  });
  return formatter.format(source, { ...config, plugins, filepath });
}

/** The module's text: built from the templates, then formatted. */
export async function generateModule(templates, moduleUrl) {
  return formatTypeScript(buildModuleSource(templates), moduleUrl);
}

/** The first line on which two texts differ (1-based). */
function firstDifferentLine(current, wanted) {
  const left = current.split("\n");
  const right = wanted.split("\n");
  let index = 0;
  while (
    index < left.length &&
    index < right.length &&
    left[index] === right[index]
  ) {
    index += 1;
  }
  return index + 1;
}

/** Written next to the target, then renamed over it. */
function writeFileAtomic(url, contents) {
  mkdirSync(new URL("./", url), { recursive: true });
  const temporary = new URL(`./.email-templates-${randomUUID()}.tmp`, url);
  writeFileSync(temporary, contents, "utf8");
  renameSync(temporary, url);
}

function parseGeneratorArgs(argv) {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...argv],
      options: {
        check: { type: "boolean" },
        help: { type: "boolean", short: "h" },
      },
      allowPositionals: false,
      strict: true,
    });
  } catch {
    throw new UsageError("unknown option (see --help)");
  }
  return {
    check: parsed.values.check === true,
    help: parsed.values.help === true,
  };
}

/**
 * Runs the generator and returns its exit code. `deps.paths` ({ templates,
 * module }) may point at other folders and files; `deps.stdout` and
 * `deps.stderr` take the printed lines.
 */
export async function runGenerator(argv, deps = {}) {
  const stdout = deps.stdout ?? ((value) => process.stdout.write(value));
  const stderr = deps.stderr ?? ((value) => process.stderr.write(value));
  const line = (value) => stdout(`${value}\n`);
  let args;
  try {
    args = parseGeneratorArgs(argv);
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    stderr(`generate-email-templates: ${error.message}\n`);
    return 2;
  }
  if (args.help) {
    line(GENERATOR_USAGE);
    return 0;
  }
  const name = args.check
    ? "generate-email-templates --check"
    : "generate-email-templates";
  try {
    const paths = resolveGeneratorPaths(deps.paths);
    const shownModule = displayPath(paths.module);
    const shownTemplates = displayPath(paths.templates);
    line(
      `${name}: ${args.check ? "compares" : "regenerates"} ${shownModule} ${args.check ? "with" : "from"} the seven templates in ${shownTemplates}; contacts nothing`,
    );
    const { templates, missing, extra } = readTemplates(paths.templates);
    for (const file of extra) {
      line(
        `  note     ${shownTemplates}${file} is not one of the seven templates; it is left out`,
      );
    }
    if (missing.length > 0) {
      for (const file of missing) {
        line(`  PROBLEM  the template ${shownTemplates}${file} is missing`);
      }
      line(`${name}: stopped - a template is missing; nothing was written`);
      return 1;
    }
    const wanted = await generateModule(templates, paths.module);
    const current = existsSync(paths.module)
      ? toLf(readFileSync(paths.module, "utf8"))
      : null;
    if (current === wanted) {
      line(
        `${name}: ${shownModule} matches the seven templates${args.check ? "" : "; nothing written"}`,
      );
      return 0;
    }
    if (args.check) {
      line(
        current === null
          ? `${name}: ${shownModule} does not exist; run node scripts/generate-email-templates.mjs`
          : `${name}: ${shownModule} differs from the templates from line ${firstDifferentLine(current, wanted)}; run node scripts/generate-email-templates.mjs`,
      );
      return 1;
    }
    writeFileAtomic(paths.module, wanted);
    line(
      `${name}: wrote ${shownModule} from the seven templates; review the change with git diff`,
    );
    return 0;
  } catch (error) {
    // Unknown errors print their type only: a message can quote file text.
    const message =
      error instanceof UsageError
        ? error.message
        : `unexpected ${error instanceof Error ? error.name : "error"}`;
    stderr(`generate-email-templates: ${message}\n`);
    return 1;
  }
}

function invokedDirectly() {
  const entry = process.argv[1];
  if (!entry) return false;
  if (import.meta.url === pathToFileURL(entry).href) return true;
  try {
    const self = realpathSync(fileURLToPath(import.meta.url));
    const target = realpathSync(entry);
    return process.platform === "win32"
      ? self.toLowerCase() === target.toLowerCase()
      : self === target;
  } catch {
    return false;
  }
}

if (invokedDirectly()) {
  process.exitCode = await runGenerator(process.argv.slice(2));
}
