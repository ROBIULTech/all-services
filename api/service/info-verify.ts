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

function extractProviderMeta(parsedJson: any, errorText?: string) {
  const pickNum = (...vals: any[]): number | undefined => {
    for (const v of vals) {
      if (v === null || v === undefined || v === "") continue;
      const n = typeof v === "number" ? v : Number(String(v).replace(/[^0-9.-]/g, ""));
      if (Number.isFinite(n) && n >= 0 && n < 1000000) return n;
    }
    return undefined;
  };
  const d = parsedJson?.data && typeof parsedJson.data === "object" ? parsedJson.data : {};
  const m = parsedJson?.meta && typeof parsedJson.meta === "object" ? parsedJson.meta : {};
  const b = parsedJson?.billing && typeof parsedJson.billing === "object" ? parsedJson.billing : {};
  const detectedCost = pickNum(parsedJson?.cost, parsedJson?.charge, parsedJson?.price, parsedJson?.rate, parsedJson?.fee, parsedJson?.deducted, parsedJson?.price_per_hit, d?.cost, d?.charge, d?.price, d?.rate, d?.fee, d?.deducted, m?.cost, m?.charge, b?.cost, b?.amount);
  const detectedBalance = pickNum(parsedJson?.balance, parsedJson?.remaining_balance, parsedJson?.wallet_balance, parsedJson?.credit, d?.balance, d?.remaining_balance, m?.balance);
  const combinedErr = String(errorText || parsedJson?.message || parsedJson?.error || "").toLowerCase();
  const isProviderBalanceLow = /insufficient|low balance|no balance|recharge|credit|not enough fund|ব্যালেন্স|টাকা নেই/i.test(combinedErr) || (detectedBalance !== undefined && detectedBalance <= 0);
  return { ...(detectedCost !== undefined ? { detectedCost } : {}), ...(detectedBalance !== undefined ? { detectedBalance } : {}), ...(isProviderBalanceLow ? { isProviderBalanceLow: true } : {}) };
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
      apiKey: fields.infoVerifyApiKey?.stringValue?.trim() || "",
      apiUrl: fields.infoVerifyApiUrl?.stringValue?.trim() || "",
      isTokenBased: Boolean(fields.isInfoVerifyTokenBased?.booleanValue),
      tokenUrl: fields.infoVerifyTokenUrl?.stringValue?.trim() || ""
    };
  } catch {
    return {};
  }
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
    const { category, number, phone, dob, apiKey, apiUrl, isTokenBased, tokenUrl } = body || {};
    const trimmedPhone = String(phone || "").trim();
    const trimmedNumber = String(number || trimmedPhone || "").trim();
    const trimmedCategory = String(category || "").trim();
    const trimmedDob = String(dob || "").trim();

    if (!trimmedNumber && !trimmedPhone) {
      return sendJson(res, 400, { success: false, error: "যাচাইয়ের জন্য ফোন নম্বর বা তথ্য লিখুন।" });
    }

    let resolvedApiKey = String(apiKey || process.env.INFO_VERIFY_API_KEY || process.env.BIOMETRIC_CHECKER_API_KEY || "").trim();
    let resolvedApiUrl = String(apiUrl || process.env.INFO_VERIFY_API_URL || process.env.BIOMETRIC_CHECKER_API_URL || "").trim();
    let resolvedTokenBased = Boolean(isTokenBased);
    let resolvedTokenUrl = String(tokenUrl || "").trim();

    if (!resolvedApiKey || !resolvedApiUrl) {
      const cfg = await fetchFirestoreConfig();
      if (!resolvedApiKey && cfg.apiKey) resolvedApiKey = cfg.apiKey;
      if (!resolvedApiUrl && cfg.apiUrl) resolvedApiUrl = cfg.apiUrl;
      if (!isTokenBased && cfg.isTokenBased) resolvedTokenBased = cfg.isTokenBased;
      if (!resolvedTokenUrl && cfg.tokenUrl) resolvedTokenUrl = cfg.tokenUrl;
    }

    if (!resolvedApiUrl) {
      return sendJson(res, 400, {
        success: false,
        error: "Info Verification / Biometric Checker API Endpoint URL সেট করা নেই। Admin Panel থেকে Endpoint URL দিয়ে সেভ করুন।"
      });
    }

    let targetUrl: URL;
    try {
      targetUrl = new URL(resolvedApiUrl);
    } catch {
      return sendJson(res, 400, { success: false, error: "Invalid Info Verification / Biometric Checker API Endpoint URL" });
    }

    let finalToken = resolvedApiKey;
    if (!finalToken && !targetUrl.searchParams.has("key")) {
      return sendJson(res, 401, { success: false, error: "API Key সেট করা নেই। Admin Panel থেকে API Key দিয়ে সেভ করুন।" });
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
    const isBiometricOrPhone =
      trimmedCategory.toLowerCase().includes("biometric") ||
      trimmedCategory.toLowerCase().includes("mobile") ||
      Boolean(trimmedPhone);
    const effectivePhone = trimmedPhone || (isBiometricOrPhone ? trimmedNumber : "");
    if (effectivePhone && !targetUrl.searchParams.has("phone")) {
      targetUrl.searchParams.set("phone", effectivePhone);
    }
    if (trimmedNumber && !targetUrl.searchParams.has("number")) {
      targetUrl.searchParams.set("number", trimmedNumber);
    }
    if (trimmedNumber && trimmedNumber !== effectivePhone && /^\d{10,17}$/.test(trimmedNumber) && !targetUrl.searchParams.has("nid")) {
      targetUrl.searchParams.set("nid", trimmedNumber);
    }
    if (trimmedDob && !targetUrl.searchParams.has("dob")) {
      targetUrl.searchParams.set("dob", trimmedDob);
    }
    if (trimmedCategory && !targetUrl.searchParams.has("category")) {
      targetUrl.searchParams.set("category", trimmedCategory);
    }

    const reqHeaders: Record<string, string> = { Accept: "application/json, application/pdf" };
    if (resolvedTokenBased) {
      reqHeaders["Authorization"] = `Bearer ${finalToken}`;
    } else if (finalToken) {
      reqHeaders["X-API-KEY"] = finalToken;
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 45000);

    let apiRes: Response;
    let buffer: Buffer;
    try {
      apiRes = await fetch(targetUrl.toString(), {
        method: "GET",
        headers: reqHeaders,
        signal: controller.signal
      });
      buffer = Buffer.from(await apiRes.arrayBuffer());

      if (apiRes.status === 422 || apiRes.status === 400) {
        const errText = buffer.toString("utf8").toLowerCase();
        const retryAliases = ["phone", "mobile", "msisdn", "nid", "sim", "dob", "date_of_birth", "birth_date"] as const;
        const matchedAlias = retryAliases.find((alias) => errText.includes(alias));
        if (matchedAlias && !targetUrl.searchParams.has(matchedAlias)) {
          const aliasValue =
            matchedAlias === "dob" || matchedAlias === "date_of_birth" || matchedAlias === "birth_date"
              ? trimmedDob
              : (effectivePhone || trimmedNumber);
          if (aliasValue) {
            targetUrl.searchParams.set(matchedAlias, aliasValue);
            apiRes = await fetch(targetUrl.toString(), {
              method: "GET",
              headers: reqHeaders,
              signal: controller.signal
            });
            buffer = Buffer.from(await apiRes.arrayBuffer());
          }
        }
      }

      if (apiRes.status === 405) {
        apiRes = await fetch(resolvedApiUrl, {
          method: "POST",
          headers: { ...reqHeaders, "Content-Type": "application/json" },
          body: JSON.stringify({
            category: trimmedCategory,
            phone: effectivePhone || undefined,
            number: trimmedNumber,
            dob: trimmedDob || undefined,
            mobile: effectivePhone || (/^(\+?88)?01\d{9}$/.test(trimmedNumber) ? trimmedNumber : undefined),
            nid: /^\d{10,17}$/.test(trimmedNumber) ? trimmedNumber : undefined
          }),
          signal: controller.signal
        });
        buffer = Buffer.from(await apiRes.arrayBuffer());
      }
    } finally {
      clearTimeout(timeoutId);
    }

    const contentType = String(apiRes.headers.get("content-type") || "").toLowerCase();
    const isPdfBinary = contentType.includes("application/pdf") || buffer.subarray(0, 5).toString("utf8") === "%PDF-";

    if (isPdfBinary) {
      const pdfResultUrl = `data:application/pdf;base64,${buffer.toString("base64")}`;
      return sendJson(res, 200, {
        success: true,
        data: {
          message: "তথ্য যাচাই / Biometric ফলাফল সফলভাবে পাওয়া গেছে!",
          category: trimmedCategory,
          number: trimmedNumber,
          pdfUrl: pdfResultUrl,
          documentUrl: pdfResultUrl,
          details: { status: "Verified", pdfUrl: pdfResultUrl }
        }
      });
    }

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

    if (apiRes.status >= 400 || parsedJson?.status === "error" || parsedJson?.success === false) {
      const providerMeta = extractProviderMeta(parsedJson);
      return sendJson(res, apiRes.status >= 400 ? apiRes.status : 400, {
        success: false,
        error: parsedJson?.message || parsedJson?.error || "Info Verification / Biometric Checker API returned an error",
        details: parsedJson?.errors || undefined,
        _providerMeta: Object.keys(providerMeta).length ? providerMeta : undefined,
        isProviderBalanceLow: providerMeta.isProviderBalanceLow || undefined
      });
    }

    const payload = parsedJson?.data ?? parsedJson;
    let resolvedPdfUrl: string | null = null;
    const candidate =
      (typeof payload === "string" ? payload : null) ||
      payload?.documentUrl ||
      payload?.pdfUrl ||
      payload?.pdf_url ||
      payload?.download_url ||
      payload?.downloadUrl ||
      payload?.url ||
      payload?.pdf ||
      payload?.link ||
      payload?.file ||
      payload?.file_url ||
      parsedJson?.documentUrl ||
      parsedJson?.pdfUrl ||
      parsedJson?.pdf_url ||
      parsedJson?.download_url ||
      parsedJson?.url ||
      parsedJson?.pdf ||
      null;

    if (typeof candidate === "string" && candidate.trim()) {
      const trimmed = candidate.trim();
      if (trimmed.startsWith("http://") || trimmed.startsWith("https://") || trimmed.startsWith("/")) {
        resolvedPdfUrl = trimmed;
      } else if (trimmed.startsWith("data:application/pdf;base64,") || trimmed.startsWith("JVBERi0")) {
        const base64Data = trimmed.replace(/^data:application\/pdf;base64,/, "");
        resolvedPdfUrl = `data:application/pdf;base64,${base64Data}`;
      }
    }

    if (!resolvedPdfUrl && payload && typeof payload === "object") {
      const jsonStr = JSON.stringify(payload, null, 2);
      resolvedPdfUrl = `data:application/json;charset=utf-8,${encodeURIComponent(jsonStr)}`;
    }

    const providerMeta = extractProviderMeta(parsedJson);
    return sendJson(res, 200, {
      success: true,
      data: {
        message: parsedJson?.message || "তথ্য যাচাই / Biometric ফলাফল সফলভাবে পাওয়া গেছে!",
        category: trimmedCategory,
        number: trimmedNumber,
        details: payload,
        pdfUrl: resolvedPdfUrl,
        documentUrl: resolvedPdfUrl,
        ...(Object.keys(providerMeta).length ? { _providerMeta: providerMeta } : {})
      }
    });
  } catch (error: any) {
    console.error("Vercel info-verify handler error:", error?.message || error);
    return sendJson(res, 502, {
      success: false,
      error: error?.name === "AbortError" ? "Info Verification / Biometric API request timed out" : (error?.message || "Failed to reach Info Verification / Biometric Checker API provider")
    });
  }
}
