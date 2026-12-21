/**
 * Tencent EdgeOne Pages Edge Function — Scoped Supabase Same-Origin Proxy
 * Route: /api/sb/* -> https://wcfcideegjvgzurujcpn.supabase.co/*
 * Only forwards the exact GoTrue + PostgREST paths required by MacroView Next.
 */
const DEFAULT_UPSTREAM = "https://wcfcideegjvgzurujcpn.supabase.co";
const PROXY_PREFIX = "/api/sb";

const ALLOWED_PATHS = new Set([
  "/auth/v1/health",
  "/auth/v1/signup",
  "/auth/v1/token",
  "/auth/v1/user",
  "/auth/v1/logout",
  "/auth/v1/recover",
  "/rest/v1/user_states",
]);

const ALLOWED_METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]);

const FORWARD_REQ_HEADERS = [
  "apikey",
  "authorization",
  "content-type",
  "accept",
  "prefer",
  "x-client-info",
  "range",
];

const EXTRA_ALLOWED_ORIGINS = new Set([
  "https://19828373863.github.io",
  "http://127.0.0.1:8092",
  "http://localhost:8092",
  "http://127.0.0.1:8095",
  "http://localhost:8095",
]);

export function resolveUpstreamPath(pathname) {
  if (typeof pathname !== "string" || !pathname.startsWith(`${PROXY_PREFIX}/`)) return null;
  const sub = pathname.slice(PROXY_PREFIX.length).replace(/\/+$/, "");
  const low = sub.toLowerCase();
  if (low.includes("..") || low.includes("//") || low.includes("%2e") || low.includes("%2f")) {
    return null;
  }
  return ALLOWED_PATHS.has(sub) ? sub : null;
}

function buildCorsHeaders(request, reqUrl) {
  const origin = request.headers.get("origin");
  const headers = new Headers({
    "Cache-Control": "no-store",
    Vary: "Origin",
  });
  if (origin && (origin === reqUrl.origin || EXTRA_ALLOWED_ORIGINS.has(origin))) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
    headers.set("Access-Control-Allow-Headers", FORWARD_REQ_HEADERS.join(", "));
    headers.set("Access-Control-Max-Age", "86400");
  }
  return headers;
}

export async function onRequest(context) {
  const { request, env } = context;
  const reqUrl = new URL(request.url);
  const corsHeaders = buildCorsHeaders(request, reqUrl);

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  if (!ALLOWED_METHODS.has(request.method)) {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { ...Object.fromEntries(corsHeaders), "Content-Type": "application/json" },
    });
  }

  const upstreamPath = resolveUpstreamPath(reqUrl.pathname);
  if (!upstreamPath) {
    return new Response(JSON.stringify({ error: "Not found" }), {
      status: 404,
      headers: { ...Object.fromEntries(corsHeaders), "Content-Type": "application/json" },
    });
  }

  const upstreamBase = String(env?.SUPABASE_URL || DEFAULT_UPSTREAM).replace(/\/+$/, "");
  const targetUrl = `${upstreamBase}${upstreamPath}${reqUrl.search}`;

  const fwdHeaders = new Headers();
  for (const name of FORWARD_REQ_HEADERS) {
    const val = request.headers.get(name);
    if (val) fwdHeaders.set(name, val);
  }

  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  const upstreamRes = await fetch(targetUrl, {
    method: request.method,
    headers: fwdHeaders,
    body: hasBody ? await request.arrayBuffer() : undefined,
    redirect: "manual",
  });

  const outHeaders = new Headers(corsHeaders);
  for (const h of ["content-type", "content-range", "x-total-count", "www-authenticate"]) {
    const v = upstreamRes.headers.get(h);
    if (v) outHeaders.set(h, v);
  }

  return new Response(upstreamRes.body, {
    status: upstreamRes.status,
    headers: outHeaders,
  });
}

export default onRequest;
