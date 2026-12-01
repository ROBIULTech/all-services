import type { IncomingMessage, ServerResponse } from "http";

export default async function handler(req: IncomingMessage & { query?: any; url?: string }, res: ServerResponse) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return;
  }

  try {
    const reqUrl = new URL(req.url || "/", "http://localhost");
    const target = String(req.query?.url || reqUrl.searchParams.get("url") || "").trim();
    if (!target || (!target.startsWith("http://") && !target.startsWith("https://"))) {
      res.statusCode = 400;
      res.end("Invalid URL");
      return;
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 12000);
    let upstream: Response;
    try {
      upstream = await fetch(target, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
        },
        signal: controller.signal
      });
    } finally {
      clearTimeout(timeoutId);
    }

    if (!upstream.ok) {
      res.statusCode = upstream.status;
      res.end("Upstream error");
      return;
    }

    const contentType = upstream.headers.get("content-type") || "image/png";
    const buffer = Buffer.from(await upstream.arrayBuffer());
    res.statusCode = 200;
    res.setHeader("Content-Type", contentType);
    res.setHeader("Cache-Control", "public, max-age=86400");
    res.end(buffer);
  } catch (err: any) {
    res.statusCode = 502;
    res.end("Image proxy failed");
  }
}
