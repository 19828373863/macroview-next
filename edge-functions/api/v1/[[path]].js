/**
 * MacroView Next Open Data API v1 — EdgeOne Pages / Cloudflare Pages Edge Function
 * Route: /api/v1/*
 * Reads static JSON artifacts from same-origin /data/*, decodes compact-v1 series on the fly,
 * supports JSON/CSV export, date slicing, multi-series batch alignment, caliber & official links,
 * full CORS, and optional API-key enforcement via env.MACROVIEW_API_KEYS (comma-separated).
 */
const ID_RE = /^[a-z0-9_]{1,64}$/;
const ISO3_RE = /^[A-Z]{3}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86400000;

const GROUP_SLUGS = {
  中国宏观: "cn_macro",
  美国宏观: "us_macro",
  国际宏观: "global_macro",
  利率与债券: "rates_bonds",
  外汇与大宗: "fx_commodities",
  股市与金融压力: "equities_stress",
};

function baseHeaders(extra = {}, cache = "public, max-age=300") {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
    "Access-Control-Allow-Headers": "X-API-Key, Authorization, Content-Type",
    "Cache-Control": cache,
    ...extra,
  };
}

function jsonResp(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: baseHeaders(
      { "Content-Type": "application/json; charset=utf-8" },
      status === 200 ? "public, max-age=300" : "no-store"
    ),
  });
}

function errResp(status, code, message) {
  return jsonResp({ ok: false, error: { code, message } }, status);
}

function csvCell(v) {
  if (v === null || v === undefined) return "";
  const s = String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function csvResp(fields, rows, filename) {
  const lines = [fields.join(",")];
  for (const r of rows) {
    lines.push(fields.map((f) => csvCell(r[f])).join(","));
  }
  return new Response(`${lines.join("\r\n")}\r\n`, {
    status: 200,
    headers: baseHeaders({
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `inline; filename="${filename}"`,
    }),
  });
}

export function decodeCompactSeries(data) {
  if (!data || typeof data !== "object") return [];
  if (Array.isArray(data.points)) return data.points;
  if ((data.fmt === "compact-v1" || data.start_date) && Array.isArray(data.deltas) && Array.isArray(data.values)) {
    const s = String(data.start_date || "");
    const n = Math.min(data.deltas.length, data.values.length);
    if (s.length < 10 || n === 0) return [];
    let curMs = Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)));
    const pts = new Array(n);
    for (let i = 0; i < n; i++) {
      curMs += Number(data.deltas[i]) * DAY_MS;
      pts[i] = [new Date(curMs).toISOString().slice(0, 10), Number(data.values[i])];
    }
    return pts;
  }
  return [];
}

function slicePoints(pts, { start = "", end = "", tail = null, order = "asc" } = {}) {
  const out = [];
  for (const [d, v] of pts) {
    const ds = String(d);
    if (start && ds < start) continue;
    if (end && ds > end) continue;
    out.push({ date: ds, value: v });
  }
  const sliced = tail && tail > 0 ? out.slice(-tail) : out;
  return order === "desc" ? sliced.toReversed() : sliced;
}

function checkAuth(request, env) {
  const rawKeys = String(env?.MACROVIEW_API_KEYS || "").trim();
  if (!rawKeys) return true;
  const allow = new Set(rawKeys.split(",").map((k) => k.trim()).filter(Boolean));
  if (!allow.size) return true;
  let key = (request.headers.get("x-api-key") || "").trim();
  if (!key) {
    const auth = (request.headers.get("authorization") || "").trim();
    if (auth.toLowerCase().startsWith("bearer ")) key = auth.slice(7).trim();
  }
  return Boolean(key && allow.has(key));
}

async function fetchDataJson(origin, relPath) {
  const res = await fetch(`${origin}/data/${relPath}`);
  if (!res.ok) return null;
  return res.json();
}

export async function onRequest(context) {
  const { request, env } = context;
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: baseHeaders({}, "no-store") });
  }
  if (request.method !== "GET" && request.method !== "HEAD") {
    return errResp(405, "METHOD_NOT_ALLOWED", "Only GET/HEAD/OPTIONS are supported on /api/v1");
  }
  if (!checkAuth(request, env)) {
    return errResp(401, "UNAUTHORIZED", "Missing or invalid X-API-Key / Bearer token");
  }

  const url = new URL(request.url);
  const path = decodeURIComponent(url.pathname).replace(/\/+$/, "") || "/";
  if (path.includes("..") || path.includes("//")) {
    return errResp(400, "INVALID_PATH", "Path traversal sequences are forbidden");
  }

  const sp = url.searchParams;
  const fmt = (sp.get("format") || "json").toLowerCase();
  if (fmt !== "json" && fmt !== "csv") {
    return errResp(400, "INVALID_FORMAT", "format must be 'json' or 'csv'");
  }
  const origin = url.origin;

  if (path === "/api/v1") {
    const manifest = (await fetchDataJson(origin, "manifest.json")) || {};
    const inds = manifest.indicators || [];
    return jsonResp({
      ok: true,
      name: "MacroView Next Open Data API",
      api_version: "1.0",
      generated_at: manifest.generated_at || "",
      indicators_count: inds.length,
      openapi: "/api/v1/openapi.json",
      endpoints: {
        health: "/api/v1/health",
        indicators: "/api/v1/indicators?q=PMI&freq=M&limit=20",
        indicator_detail: "/api/v1/indicators/{id}?start=2020-01-01&format=json|csv",
        batch: "/api/v1/batch?ids=cn_pmi_mfg,us_cpi_yoy&start=2020-01-01&format=json|csv",
        countries: "/api/v1/countries?group=G20&format=json|csv",
        country_archive: "/api/v1/countries/{iso3}?format=json|csv",
        provinces: "/api/v1/provinces?format=json|csv",
        cities_housing: "/api/v1/cities-housing?tier=一线&format=json|csv",
        cn_rates: "/api/v1/cn-rates?curve=cgb",
      },
    });
  }

  if (path === "/api/v1/openapi.json") {
    const spec = await fetchDataJson(origin, "openapi.json");
    return spec ? jsonResp(spec) : errResp(404, "NOT_FOUND", "OpenAPI spec not found");
  }

  if (path === "/api/v1/health") {
    const health = (await fetchDataJson(origin, "health.json")) || {};
    return jsonResp({
      ok: true,
      api_version: "1.0",
      generated_at: health.generated_at || "",
      overall_status: health.overall_status || "unknown",
      summary: health.summary || {},
      alerts: health.alerts || [],
    });
  }

  if (path === "/api/v1/indicators") {
    const manifest = (await fetchDataJson(origin, "manifest.json")) || {};
    const inds = manifest.indicators || [];
    const q = (sp.get("q") || "").trim().toLowerCase();
    const grp = (sp.get("group") || "").trim();
    const sgrp = (sp.get("sub_group") || "").trim();
    const reg = (sp.get("region") || "").trim();
    const freq = (sp.get("freq") || "").trim().toUpperCase();
    const onlyImp = ["1", "true", "yes"].includes((sp.get("important") || "").trim().toLowerCase());
    const limit = Math.max(1, Math.min(inds.length || 747, Number.parseInt(sp.get("limit") || "50", 10) || 50));
    const offset = Math.max(0, Number.parseInt(sp.get("offset") || "0", 10) || 0);

    const filtered = inds.filter((ind) => {
      if (grp && ind.group !== grp) return false;
      if (sgrp && ind.sub_group !== sgrp) return false;
      if (reg && ind.region !== reg) return false;
      if (freq && String(ind.freq || "").toUpperCase() !== freq) return false;
      if (onlyImp && !ind.important) return false;
      if (q) {
        const hay = `${ind.name || ""} ${ind.id || ""} ${ind.group || ""} ${ind.sub_group || ""} ${ind.region || ""} ${ind.source || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const items = filtered.slice(offset, offset + limit).map((i) => ({
      id: i.id, name: i.name, group: i.group, sub_group: i.sub_group, region: i.region,
      freq: i.freq, unit: i.unit, source: i.source, important: Boolean(i.important),
      start_date: i.start_date, latest_date: i.latest_date, latest_value: i.latest_value,
      chg: i.chg, percentile_5y: i.percentile_5y, count: i.count,
      api_url: `/api/v1/indicators/${i.id}`,
    }));
    if (fmt === "csv") {
      return csvResp(
        ["id", "name", "group", "sub_group", "region", "freq", "unit", "source", "latest_date", "latest_value", "chg", "percentile_5y", "count"],
        items,
        "macroview_indicators.csv"
      );
    }
    return jsonResp({
      ok: true, api_version: "1.0", generated_at: manifest.generated_at || "",
      total: filtered.length, offset, limit, count: items.length, items,
    });
  }

  if (path.startsWith("/api/v1/indicators/")) {
    const indId = path.slice("/api/v1/indicators/".length);
    if (!ID_RE.test(indId)) return errResp(400, "INVALID_ID", "Indicator id must match ^[a-z0-9_]{1,64}$");
    const manifest = (await fetchDataJson(origin, "manifest.json")) || {};
    const meta = (manifest.indicators || []).find((i) => i.id === indId);
    if (!meta) return errResp(404, "NOT_FOUND", `Indicator '${indId}' not found`);

    const start = (sp.get("start") || "").trim();
    const end = (sp.get("end") || "").trim();
    if ((start && !DATE_RE.test(start)) || (end && !DATE_RE.test(end))) {
      return errResp(400, "INVALID_DATE", "start/end must use YYYY-MM-DD format");
    }
    const tailRaw = sp.get("tail");
    const tail = tailRaw ? Number.parseInt(tailRaw, 10) : null;
    if (tailRaw && (!Number.isFinite(tail) || tail < 1)) {
      return errResp(400, "INVALID_PARAM", "tail must be a positive integer");
    }
    const order = (sp.get("order") || "asc").toLowerCase();
    if (order !== "asc" && order !== "desc") return errResp(400, "INVALID_PARAM", "order must be 'asc' or 'desc'");

    const slug = GROUP_SLUGS[meta.group];
    const [sdoc, shard] = await Promise.all([
      fetchDataJson(origin, `series/${indId}.json`),
      slug ? fetchDataJson(origin, `knowledge/${slug}.json`) : Promise.resolve(null),
    ]);
    if (!sdoc) return errResp(404, "NOT_FOUND", `Series data for '${indId}' not found`);

    const points = slicePoints(decodeCompactSeries(sdoc), { start, end, tail, order });
    if (fmt === "csv") return csvResp(["date", "value"], points, `${indId}.csv`);

    const kdoc = shard?.entries?.[indId] || {};
    const cleanMeta = { ...meta };
    delete cleanMeta.sparkline;
    return jsonResp({
      ok: true,
      api_version: "1.0",
      meta: cleanMeta,
      caliber: kdoc.caliber || {},
      meaning: {
        summary: kdoc.summary || meta.desc || "",
        significance: kdoc.significance || "",
        formula: kdoc.formula || "",
        pitfalls: kdoc.pitfalls || "",
      },
      official_links: kdoc.official_links || [],
      query: { start: start || null, end: end || null, tail, order, count: points.length },
      points,
    });
  }

  if (path === "/api/v1/batch") {
    const rawIds = (sp.get("ids") || "").split(",").map((s) => s.trim()).filter(Boolean);
    if (!rawIds.length || rawIds.length > 20) {
      return errResp(400, "INVALID_IDS", "Provide 1 to 20 comma-separated indicator ids via ?ids=");
    }
    const start = (sp.get("start") || "").trim();
    const end = (sp.get("end") || "").trim();
    if ((start && !DATE_RE.test(start)) || (end && !DATE_RE.test(end))) {
      return errResp(400, "INVALID_DATE", "start/end must use YYYY-MM-DD format");
    }
    const tailRaw = sp.get("tail");
    const tail = tailRaw ? Number.parseInt(tailRaw, 10) : null;
    const manifest = (await fetchDataJson(origin, "manifest.json")) || {};
    const byId = new Map((manifest.indicators || []).map((i) => [i.id, i]));
    for (const id of rawIds) {
      if (!ID_RE.test(id) || !byId.has(id)) return errResp(404, "NOT_FOUND", `Indicator '${id}' not found`);
    }
    const docs = await Promise.all(rawIds.map((id) => fetchDataJson(origin, `series/${id}.json`)));
    const dateSet = new Set();
    const maps = {};
    const seriesMeta = {};
    rawIds.forEach((id, idx) => {
      const sliced = slicePoints(decodeCompactSeries(docs[idx]), { start, end });
      const m = new Map(sliced.map((p) => [p.date, p.value]));
      maps[id] = m;
      for (const d of m.keys()) dateSet.add(d);
      const meta = byId.get(id);
      seriesMeta[id] = { name: meta.name, unit: meta.unit, freq: meta.freq, source: meta.source };
    });
    let dates = Array.from(dateSet).sort();
    if (tail && tail > 0) dates = dates.slice(-tail);
    const rows = dates.map((d) => {
      const r = { date: d };
      for (const id of rawIds) r[id] = maps[id].get(d) ?? null;
      return r;
    });
    if (fmt === "csv") return csvResp(["date", ...rawIds], rows, "macroview_batch.csv");
    return jsonResp({ ok: true, api_version: "1.0", ids: rawIds, count: dates.length, series: seriesMeta, rows });
  }

  if (path === "/api/v1/countries") {
    const gdoc = (await fetchDataJson(origin, "global_economy.json")) || {};
    const grp = (sp.get("group") || "").trim().toUpperCase();
    const reg = (sp.get("region") || "").trim();
    const q = (sp.get("q") || "").trim().toLowerCase();
    const items = (gdoc.countries || [])
      .filter((c) => {
        if (grp && grp !== "ALL" && !(c.groups || []).map((x) => String(x).toUpperCase()).includes(grp)) return false;
        if (reg && c.region !== reg) return false;
        if (q && !`${c.name_zh || ""} ${c.name_en || ""} ${c.iso3 || ""}`.toLowerCase().includes(q)) return false;
        return true;
      })
      .map((c) => ({ iso3: c.iso3, name_zh: c.name_zh, name_en: c.name_en, region: c.region, ...(c.latest || {}) }));
    if (fmt === "csv") {
      return csvResp(["iso3", "name_zh", "name_en", "region", "gdp_usd_bn", "gdp_growth", "gdp_per_capita", "cpi", "unemp", "debt_gdp", "ca_gdp"], items, "macroview_countries.csv");
    }
    return jsonResp({ ok: true, api_version: "1.0", latest_year: gdoc.latest_year, count: items.length, items });
  }

  if (path.startsWith("/api/v1/countries/")) {
    const iso3 = path.slice("/api/v1/countries/".length).toUpperCase();
    if (!ISO3_RE.test(iso3)) return errResp(400, "INVALID_ISO3", "Country code must be 3-letter ISO3");
    const cdoc = await fetchDataJson(origin, `countries/${iso3}.json`);
    if (!cdoc) return errResp(404, "NOT_FOUND", `Country archive '${iso3}' not found`);
    const metric = (sp.get("metric") || "").trim();
    const seriesObj = cdoc.series || {};
    if (metric) {
      const pts = seriesObj[metric];
      if (!pts) return errResp(404, "NOT_FOUND", `Metric '${metric}' not found for ${iso3}`);
      const rows = pts.map(([y, v]) => ({ year: y, value: v }));
      if (fmt === "csv") return csvResp(["year", "value"], rows, `${iso3}_${metric}.csv`);
      return jsonResp({ ok: true, api_version: "1.0", iso3, metric, points: rows });
    }
    if (fmt === "csv") {
      const mkeys = Object.keys(seriesObj).sort();
      const years = Array.from(new Set(mkeys.flatMap((k) => (seriesObj[k] || []).map(([y]) => y)))).sort((a, b) => a - b);
      const mmaps = Object.fromEntries(mkeys.map((k) => [k, new Map(seriesObj[k] || [])]));
      const rows = years.map((y) => Object.assign({ year: y }, ...mkeys.map((k) => ({ [k]: mmaps[k].get(y) ?? null }))));
      return csvResp(["year", ...mkeys], rows, `${iso3}_archive.csv`);
    }
    return jsonResp({ ok: true, api_version: "1.0", ...cdoc });
  }

  if (path === "/api/v1/provinces") {
    const pdoc = (await fetchDataJson(origin, "cn_provinces.json")) || {};
    const provs = pdoc.provinces || [];
    if (fmt === "csv") return csvResp(provs.length ? Object.keys(provs[0]) : ["name"], provs, "macroview_cn_provinces.csv");
    return jsonResp({ ok: true, api_version: "1.0", ...pdoc });
  }

  if (path === "/api/v1/cities-housing") {
    const hdoc = (await fetchDataJson(origin, "cn_cities_house.json")) || {};
    const cityQ = (sp.get("city") || "").trim();
    const tierQ = (sp.get("tier") || "").trim();
    const cities = (hdoc.cities || []).filter(
      (c) => (!cityQ || String(c.city || "").includes(cityQ)) && (!tierQ || c.tier === tierQ)
    );
    if (fmt === "csv") {
      return csvResp(["city", "province", "tier", "latest_sec_yoy", "latest_sec_mom", "latest_new_yoy", "latest_new_mom"], cities, "macroview_cn_cities_housing.csv");
    }
    return jsonResp({ ok: true, api_version: "1.0", latest_date: hdoc.latest_date, count: cities.length, dates: hdoc.dates || [], cities });
  }

  if (path === "/api/v1/cn-rates") {
    const rdoc = (await fetchDataJson(origin, "cn_rates_curves.json")) || {};
    const curveQ = (sp.get("curve") || "").trim().toLowerCase();
    if (curveQ) {
      const found = (rdoc.curves || []).find((c) => String(c.key || "").toLowerCase() === curveQ);
      if (!found) return errResp(404, "NOT_FOUND", `Curve '${curveQ}' not found`);
      return jsonResp({ ok: true, api_version: "1.0", latest_date: rdoc.latest_date, tenors: rdoc.tenors || [], curve: found });
    }
    return jsonResp({ ok: true, api_version: "1.0", ...rdoc });
  }

  return errResp(404, "NOT_FOUND", `Unknown API route: ${path}`);
}

export default onRequest;
