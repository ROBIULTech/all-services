let cachedExpressApp: any = null;

async function loadServerApp() {
  if (cachedExpressApp) return cachedExpressApp;
  // @ts-ignore - pre-bundled clean ESM module generated in /api/_server.mjs
  const serverMod = await import("./_server.mjs");
  cachedExpressApp = await serverMod.getApp();
  return cachedExpressApp;
}

export default async function handlerFn(req: any, res: any) {
  try {
    const app = await loadServerApp();

    // Vercel @vercel/node pre-parses JSON/urlencoded req.body and drains the stream.
    // Setting _body = true prevents Express body-parser from trying to re-read the stream.
    if (req.body !== undefined && req._body === undefined) {
      req._body = true;
    }

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const done = () => {
        if (!settled) {
          settled = true;
          resolve();
        }
      };

      if (typeof res.once === "function") {
        res.once("finish", done);
        res.once("close", done);
        res.once("error", (err: any) => {
          if (!settled) {
            settled = true;
            reject(err);
          }
        });
      }

      app(req, res, (err: any) => {
        if (!res.headersSent) {
          if (err) {
            res.statusCode = 500;
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify({ success: false, error: err?.message || "Internal server error" }));
          } else {
            res.statusCode = 404;
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify({ success: false, error: `Route not found: ${req.url}` }));
          }
        }
        done();
      });
    });
  } catch (err: any) {
    console.error("API index error:", err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ success: false, error: err?.message || "Server initialization error" }));
    }
  }
}
