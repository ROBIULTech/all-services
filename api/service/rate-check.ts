import type { IncomingMessage, ServerResponse } from "http";

async function readJsonBody(req: any): Promise<any> {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") {
    try { return JSON.parse(req.body); } catch { return {}; }
  }
  const chunks: Buffer[] = [];
  for await (const chunk of req as AsyncIterable<Buffer | string>) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {};
  try { return JSON.parse(raw); } catch { return {}; }
}

function sendJson(res: ServerResponse & { status?: (code: number) => any; json?: (body: any) => any }, statusCode: number, payload: any) {
  if (typeof res.status === "function" && typeof res.json === "function") {
    return res.status(statusCode).json(payload);
  }
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(payload));
}

function isSafePublicUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    const host = parsed.hostname.toLowerCase();
    if (
      !host ||
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host === "0.0.0.0" ||
      host.endsWith(".local") ||
      host.endsWith(".internal") ||
      host.startsWith("10.") ||
      host.startsWith("192.168.") ||
      host.startsWith("169.254.") ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export interface ParsedCatalogService {
  slug: string;
  title: string;
  rate: number;
  source: "html_catalog" | "smm_services";
}

function parseApiPortalHtmlRates(html: string): ParsedCatalogService[] {
  const results: ParsedCatalogService[] = [];
  const seen = new Set<string>();
  const cardRe = /৳\s*([0-9]+(?:\.[0-9]+)?)[\s\S]{0,1800}?<h3[^>]*>([\s\S]*?)<\/h3>[\s\S]{0,1000}?title="(\/api\/v1\/[a-zA-Z0-9_-]+)"/gi;
  let match: RegExpExecArray | null;
  while ((match = cardRe.exec(html)) !== null) {
    const rate = Number(match[1]);
    const title = String(match[2] || "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
    const slug = String(match[3] || "").trim().toLowerCase();
    if (slug && Number.isFinite(rate) && !seen.has(slug)) {
      seen.add(slug);
      results.push({ slug, title: title || slug, rate, source: "html_catalog" });
    }
  }
  return results;
}

export default async function handler(req: IncomingMessage & { method?: string; body?: any }, res: any) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.method !== "POST") {
    return sendJson(res, 405, { success: false, error: "Method not allowed" });
  }

  try {
    const body = await readJsonBody(req);
    const catalogUrlRaw = String(body?.providerCatalogUrl || "https://apiprotal.com").trim() || "https://apiprotal.com";
    const safeCatalogUrl = isSafePublicUrl(catalogUrlRaw);
    if (!safeCatalogUrl) {
      return sendJson(res, 400, { success: false, error: "Invalid or restricted provider catalog URL" });
    }

    const ratesByPath: Record<string, number> = {};
    const services: ParsedCatalogService[] = [];
    const warnings: string[] = [];

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const htmlRes = await fetch(safeCatalogUrl.toString(), {
        method: "GET",
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; RateMonitor/1.0)",
          "Accept": "text/html,application/json"
        },
        signal: controller.signal
      });
      if (htmlRes.ok) {
        const text = await htmlRes.text();
        if (text.trim().startsWith("[") || text.trim().startsWith("{")) {
          try {
            const jsonData = JSON.parse(text);
            const list = Array.isArray(jsonData) ? jsonData : Array.isArray(jsonData?.data) ? jsonData.data : [];
            for (const item of list) {
              const rate = Number(item?.rate ?? item?.price ?? item?.cost);
              const slug = String(item?.slug || item?.endpoint || item?.service || "").trim().toLowerCase();
              const title = String(item?.name || item?.title || slug).trim();
              if (slug && Number.isFinite(rate)) {
                ratesByPath[slug] = rate;
                services.push({ slug, title, rate, source: "html_catalog" });
              }
            }
          } catch {}
        } else {
          const parsed = parseApiPortalHtmlRates(text);
          for (const item of parsed) {
            ratesByPath[item.slug] = item.rate;
            services.push(item);
          }
        }
      } else {
        warnings.push(`Catalog returned HTTP ${htmlRes.status}`);
      }
    } catch (err: any) {
      warnings.push(err?.message || "Failed to fetch provider catalog");
    } finally {
      clearTimeout(timer);
    }

    // Optional SMM provider services endpoint check if configured
    const smmUrlRaw = String(body?.providerApiUrl || "").trim();
    const smmKey = String(body?.providerApiKey || "").trim();
    const smmRatesById: Record<string, { name: string; rate: number }> = {};

    if (smmUrlRaw && smmKey) {
      const safeSmmUrl = isSafePublicUrl(smmUrlRaw);
      if (safeSmmUrl) {
        const smmController = new AbortController();
        const smmTimer = setTimeout(() => smmController.abort(), 15000);
        try {
          const params = new URLSearchParams();
          params.set("key", smmKey);
          params.set("action", "services");
          const smmRes = await fetch(safeSmmUrl.toString(), {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: params.toString(),
            signal: smmController.signal
          });
          if (smmRes.ok) {
            const smmJson: any = await smmRes.json().catch(() => null);
            const list = Array.isArray(smmJson) ? smmJson : Array.isArray(smmJson?.data) ? smmJson.data : [];
            for (const item of list) {
              const sid = String(item?.service ?? item?.id ?? "").trim();
              const rate = Number(item?.rate ?? item?.price ?? item?.cost);
              const name = String(item?.name || item?.title || `Service #${sid}`).trim();
              if (sid && Number.isFinite(rate)) {
                smmRatesById[sid] = { name, rate };
                ratesByPath[`smm:${sid}`] = rate;
                services.push({ slug: `smm:${sid}`, title: name, rate, source: "smm_services" });
              }
            }
          }
        } catch (err: any) {
          warnings.push(`SMM check skipped: ${err?.message || "network error"}`);
        } finally {
          clearTimeout(smmTimer);
        }
      }
    }

    return sendJson(res, 200, {
      success: true,
      checkedAt: new Date().toISOString(),
      catalogUrl: safeCatalogUrl.origin,
      ratesByPath,
      smmRatesById,
      services,
      warnings
    });
  } catch (error: any) {
    return sendJson(res, 500, {
      success: false,
      error: error?.message || "Failed to check provider rates"
    });
  }
}
