import { createHmac, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";

const accessLifetime = 30 * 24 * 60 * 60;

export function workbookCookieName(slug: string) {
  return `bf-webinar-workbook-${slug}`;
}

function sign(secret: string, slug: string, expires: string) {
  return createHmac("sha256", secret)
    .update(`webinar-workbook:${slug}:${expires}`)
    .digest("base64url");
}

export function issueWorkbookAccess(slug: string, secure: boolean) {
  const secret = process.env.WEBINAR_WORKBOOK_SECRET;
  if (!secret || secret.length < 32) return null;
  const expires = String(Math.floor(Date.now() / 1000) + accessLifetime);
  return {
    name: workbookCookieName(slug),
    value: `${expires}.${sign(secret, slug, expires)}`,
    path: "/webinar",
    httpOnly: true,
    secure,
    sameSite: "lax" as const,
    maxAge: accessLifetime,
  };
}

export function hasWorkbookAccess(slug: string, token?: string) {
  const secret = process.env.WEBINAR_WORKBOOK_SECRET;
  if (!secret || secret.length < 32 || !token) return false;
  const [expires, mac, ...extra] = token.split(".");
  if (
    extra.length ||
    !/^\d{1,12}$/.test(expires) ||
    Number(expires) <= Math.floor(Date.now() / 1000) ||
    !mac ||
    !/^[A-Za-z0-9_-]{43}$/.test(mac)
  )
    return false;

  return timingSafeEqual(
    Buffer.from(mac),
    Buffer.from(sign(secret, slug, expires)),
  );
}

// Per-instance backstop. Use the hosting firewall for a deployment-wide limit.
export const workbookRateWindow = 60;
const attempts = new Map<string, number>();
let resetAt = 0;

export function allowWorkbookRequest(headers: Headers) {
  const now = Date.now();
  if (now >= resetAt) {
    attempts.clear();
    resetAt = now + workbookRateWindow * 1000;
  }
  const ip = process.env.VERCEL
    ? headers.get("x-vercel-forwarded-for")?.trim()
    : undefined;
  const key = ip && isIP(ip) ? ip : "unknown";
  const count = attempts.get(key) ?? 0;
  if (count >= 5 || (count === 0 && attempts.size >= 4096)) return false;
  attempts.set(key, count + 1);
  return true;
}

export function workbookMarketingEnabled() {
  return process.env.WEBINAR_WORKBOOK_SINGLE_OPT_IN === "true";
}

export function workbookPreviewMode(): "mock" | "disabled" | null {
  const environment = process.env.VERCEL_ENV;
  const mode = process.env.WEBINAR_WORKBOOK_PREVIEW_MODE;
  const hosted = process.env.VERCEL === "1";

  if (environment === "production") return null;
  if (hosted && environment === "preview" && mode === "mock") return "mock";
  if (hosted || environment || process.env.VERCEL_URL || mode)
    return "disabled";
  return null;
}
