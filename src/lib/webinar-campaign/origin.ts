import { isTrustedHost } from "@/lib/request-origin";

/**
 * W1 webinar campaign — the same-origin gate for POST /api/conversation
 * (A6: any other origin answers 403).
 *
 * A request passes only when it provably comes from a page on the very
 * address it was sent to:
 * - Sec-Fetch-Site, when the browser sends it, is exactly "same-origin";
 * - Origin is present and is a bare origin: no user info, no path beyond
 *   "/", no query or fragment ("null" and other opaque origins fail);
 * - the Origin's host (hostname[:port]) equals the Host header, ignoring
 *   case;
 * - that host is trusted by isTrustedHost(): the fixed site addresses, the
 *   hosts Vercel assigns to this deployment, or localhost/127.0.0.1 off
 *   Vercel only;
 * - the scheme is https:, or http: for localhost/127.0.0.1 (which
 *   isTrustedHost allows only in local development).
 *
 * Anything else is refused, including a missing Origin or Host header, so
 * a non-browser client must present the same matching headers. Reads only
 * these headers and Vercel's own deployment settings (via isTrustedHost),
 * never a cookie or the body.
 *
 * Server-side only.
 */

const LOCAL_HOSTNAMES = ["localhost", "127.0.0.1"];

export function isSameOriginRequest(headers: Headers): boolean {
  const fetchSite = headers.get("sec-fetch-site");
  if (fetchSite !== null && fetchSite !== "same-origin") return false;

  const origin = headers.get("origin");
  const host = headers.get("host");
  if (!origin || !host) return false;

  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return false;
  }
  if (url.username || url.password) return false;
  if (url.pathname !== "/" || url.search || url.hash) return false;

  if (url.host.toLowerCase() !== host.trim().toLowerCase()) return false;
  if (!isTrustedHost(url.host)) return false;

  if (url.protocol === "https:") return true;
  return url.protocol === "http:" && LOCAL_HOSTNAMES.includes(url.hostname);
}
