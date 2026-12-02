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

const FIRESTORE_SETTINGS_DOC_URL =
  "https://firestore.googleapis.com/v1/projects/gen-lang-client-0379653939/databases/ai-studio-59078ed3-b045-488f-8299-69d387bc46e7/documents/settings/general";

async function fetchFirestoreConfig(): Promise<{ apiKey?: string; apiUrl?: string; isTokenBased?: boolean; tokenUrl?: string }> {
  try {
    const res = await fetch(FIRESTORE_SETTINGS_DOC_URL, { headers: { Accept: "application/json" } });
    if (!res.ok) return {};
    const docData: any = await res.json();
    const fields = docData?.fields || {};
    return {
      apiKey: fields.smartVoterApiKey?.stringValue?.trim() || "",
      apiUrl: fields.smartVoterApiUrl?.stringValue?.trim() || "",
      isTokenBased: Boolean(fields.isSmartVoterTokenBased?.booleanValue),
      tokenUrl: fields.smartVoterTokenUrl?.stringValue?.trim() || ""
    };
  } catch {
    return {};
  }
}

export default async function handler(req: IncomingMessage & { method?: string; body?: any }, res: any) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.method !== "POST" && req.method !== "GET") {
    return sendJson(res, 405, { success: false, error: "Method not allowed" });
  }

  try {
    const body = req.method === "POST" ? await readJsonBody(req) : {};
    const urlObj = new URL(req.url || "", `http://${req.headers.host || "localhost"}`);
    
    const districtCode = body.districtCode || urlObj.searchParams.get("districtCode") || "";
    const upazilaCode = body.upazilaCode || urlObj.searchParams.get("upazilaCode") || "";
    const unionCode = body.unionCode || urlObj.searchParams.get("unionCode") || "";
    const centerCode = body.centerCode || urlObj.searchParams.get("centerCode") || "";
    const searchFields = body.searchFields || {};

    let resolvedApiKey = String(body.apiKey || urlObj.searchParams.get("key") || process.env.SMART_VOTER_API_KEY || "").trim();
    let resolvedApiUrl = String(body.apiUrl || process.env.SMART_VOTER_API_URL || "").trim();
    let resolvedTokenBased = Boolean(body.isTokenBased);
    let resolvedTokenUrl = String(body.tokenUrl || "").trim();

    if (!resolvedApiKey || !resolvedApiUrl) {
      const cfg = await fetchFirestoreConfig();
      if (!resolvedApiKey && cfg.apiKey) resolvedApiKey = cfg.apiKey;
      if (!resolvedApiUrl && cfg.apiUrl) resolvedApiUrl = cfg.apiUrl;
      if (!resolvedTokenBased && cfg.isTokenBased) resolvedTokenBased = cfg.isTokenBased;
      if (!resolvedTokenUrl && cfg.tokenUrl) resolvedTokenUrl = cfg.tokenUrl;
    }

    const rawEndpoint = resolvedApiUrl || "https://apiprotal.com/api/v1/votersearch";
    let targetUrl: URL;
    try {
      targetUrl = new URL(rawEndpoint);
    } catch {
      return sendJson(res, 400, { success: false, error: "Invalid Smart Voter API Endpoint URL" });
    }

    let finalToken = resolvedApiKey;
    if (!finalToken && !targetUrl.searchParams.has("key")) {
      return sendJson(res, 401, { success: false, error: "API Key is missing. Please enter and Save API Key in Admin Panel." });
    }

    if (resolvedTokenBased && resolvedTokenUrl && finalToken) {
      try {
        const tokenRes = await fetch(resolvedTokenUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            api_key: finalToken,
            username: finalToken.split(":")[0],
            password: finalToken.split(":")[1]
          })
        });
        if (tokenRes.ok) {
          const tokenJson: any = await tokenRes.json().catch(() => null);
          const obtained = tokenJson?.token || tokenJson?.access_token || tokenJson?.data?.token;
          if (obtained) finalToken = String(obtained);
        }
      } catch {}
    }

    if (!resolvedTokenBased && !targetUrl.searchParams.has("key") && finalToken) {
      targetUrl.searchParams.set("key", finalToken);
    }
    if (districtCode) targetUrl.searchParams.set("districtCode", String(districtCode));
    if (upazilaCode) targetUrl.searchParams.set("upazilaCode", String(upazilaCode));
    if (unionCode) targetUrl.searchParams.set("unionCode", String(unionCode));
    if (centerCode) targetUrl.searchParams.set("centerCode", String(centerCode));

    const reqHeaders: Record<string, string> = { Accept: "application/json, application/pdf" };
    if (resolvedTokenBased) {
      reqHeaders["Authorization"] = `Bearer ${finalToken}`;
    } else if (finalToken) {
      reqHeaders["X-API-KEY"] = finalToken;
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 45000);

    let apiRes: Response;
    try {
      apiRes = await fetch(targetUrl.toString(), {
        method: "GET",
        headers: reqHeaders,
        signal: controller.signal
      });
      if (apiRes.status === 405) {
        apiRes = await fetch(rawEndpoint, {
          method: "POST",
          headers: { ...reqHeaders, "Content-Type": "application/json" },
          body: JSON.stringify({ districtCode, upazilaCode, unionCode, centerCode, searchFields }),
          signal: controller.signal
        });
      }
    } finally {
      clearTimeout(timeoutId);
    }

    const buffer = Buffer.from(await apiRes.arrayBuffer());
    const rawText = buffer.toString("utf8").trim();
    let parsedJson: any = null;
    try {
      parsedJson = JSON.parse(rawText);
    } catch {
      return sendJson(res, apiRes.status >= 400 ? apiRes.status : 502, {
        success: false,
        error: rawText.slice(0, 300) || `Unexpected response (${apiRes.status})`
      });
    }

    return sendJson(res, apiRes.status >= 400 ? apiRes.status : 200, {
      success: apiRes.ok && parsedJson?.success !== false,
      data: parsedJson?.data ?? parsedJson
    });
  } catch (error: any) {
    console.error("Vercel smart-voter-search handler error:", error?.message || error);
    return sendJson(res, 502, {
      success: false,
      error: error?.name === "AbortError" ? "Smart Voter Search API request timed out" : (error?.message || "Failed to reach Smart Voter Search API provider")
    });
  }
}
