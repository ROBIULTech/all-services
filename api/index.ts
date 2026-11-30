import serverless from "serverless-http";
// @ts-ignore
import { getApp } from "../server.ts";

let handler: any;

export default async function handlerFn(req: any, res: any) {
  try {
    if (!handler) {
      const app = await getApp();
      handler = serverless(app);
    }
    return await handler(req, res);
  } catch (err: any) {
    console.error("API index error:", err);
    res.statusCode = 500;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ success: false, error: err?.message || "Server initialization error" }));
  }
}
