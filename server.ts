import express from "express";
import path from "path";
import fs from "fs";
import crypto from "crypto";
import cors from "cors";
import axios from "axios";
import dotenv from "dotenv";
import multer from "multer";
import FormData from "form-data";
import nodemailer from "nodemailer";
import dns from "dns/promises";
import {
  serverDb as db,
  collection,
  query,
  where,
  getDocs,
  doc,
  getDoc,
  addDoc,
  updateDoc,
  serverTimestamp,
  executeSupabaseDbOp,
  isSupabaseConfigured,
} from "./supabaseDbServer.ts";

dotenv.config();

function sanitizeApiKeyValue(raw: any): string {
  let val = String(raw || "").trim();
  val = val.replace(/^(?:x-api-key|api-key|authorization)\s*:\s*/i, "").trim();
  val = val.replace(/^bearer\s+/i, "").trim();
  val = val.replace(/^\??key=/i, "").trim();
  return val;
}

function normalizeDobToYyyyMmDd(raw: any): string {
  const bnToEnDigits = (s: string) =>
    s.replace(/[০-৯]/g, (d) => String("০১২৩৪৫৬৭৮৯".indexOf(d)));
  const cleaned = bnToEnDigits(String(raw || "")).trim();
  if (!cleaned) return "";

  const pad2 = (n: number) => String(n).padStart(2, "0");

  // Already YYYY-MM-DD, YYYY/MM/DD, or YYYY.MM.DD
  const ymd = cleaned.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (ymd) {
    const y = Number(ymd[1]);
    const m = Number(ymd[2]);
    const d = Number(ymd[3]);
    if (y >= 1900 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${pad2(m)}-${pad2(d)}`;
    }
  }

  // DD/MM/YYYY, DD-MM-YYYY, or DD.MM.YYYY (e.g. 20/12/1975)
  const dmy = cleaned.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (dmy) {
    const d = Number(dmy[1]);
    const m = Number(dmy[2]);
    const y = Number(dmy[3]);
    if (y >= 1900 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${pad2(m)}-${pad2(d)}`;
    }
  }

  // DD Mon YYYY (e.g. 20 Dec 1975)
  const dMonY = cleaned.match(/^(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})$/);
  if (dMonY) {
    const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
    const mIdx = months.indexOf(dMonY[2].slice(0, 3).toLowerCase());
    const d = Number(dMonY[1]);
    const y = Number(dMonY[3]);
    if (mIdx !== -1 && y >= 1900 && y <= 2100 && d >= 1 && d <= 31) {
      return `${y}-${pad2(mIdx + 1)}-${pad2(d)}`;
    }
  }

  return cleaned;
}

// Token cache to avoid repeated requests
const tokenCache: Record<string, { token: string, expiresAt: number }> = {};

async function getAccessToken(serviceName: string, tokenUrl: string, apiKey: string) {
  const cacheKey = `${serviceName}_${apiKey}`;
  const cached = tokenCache[cacheKey];
  
  // If token exists and is not expired (with 5 min buffer)
  if (cached && cached.expiresAt > Date.now() + 300000) {
    return cached.token;
  }

  try {
    console.log(`Fetching new token for ${serviceName} from ${tokenUrl}`);
    const response = await axios.post(tokenUrl, {
      api_key: apiKey,
      // Some providers might use different fields, we can adjust if needed
      username: apiKey.split(':')[0], 
      password: apiKey.split(':')[1]
    }, {
      headers: { 'Content-Type': 'application/json' }
    });

    // Handle different response formats (common ones)
    const token = response.data.token || response.data.access_token || response.data.data?.token;
    const expiresIn = response.data.expires_in || 3600; // Default 1 hour

    if (token) {
      tokenCache[cacheKey] = {
        token,
        expiresAt: Date.now() + (expiresIn * 1000)
      };
      return token;
    }
    return null;
  } catch (error: any) {
    console.error(`Error fetching token for ${serviceName}:`, error.message);
    return null;
  }
}

const uploadsDir = process.env.VERCEL
  ? path.join("/tmp", "uploads")
  : path.join(process.cwd(), "public", "uploads");
try {
  if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
  }
} catch (dirErr) {
  console.warn("Could not initialize uploadsDir:", dirErr);
}

const diskStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, uploadsDir);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname);
    const base = path.basename(file.originalname, ext).replace(/[^a-zA-Z0-9_\u0980-\u09FF-]/g, '_');
    cb(null, `${Date.now()}_${base}${ext}`);
  }
});

const upload = multer({ storage: multer.memoryStorage() });
const uploadToDisk = multer({ 
  storage: diskStorage,
  limits: { fileSize: 300 * 1024 * 1024 } // 300MB
});

let cachedApp: express.Express | null = null;

export async function getApp() {
  if (cachedApp) return cachedApp;
  const app = express();

  app.use(cors());
  app.use(express.json({ limit: '50mb' }));
  app.use(express.urlencoded({ limit: '50mb', extended: true }));
  app.use('/uploads', express.static(uploadsDir));

  // Database Gateway Endpoint (Supabase primary; automatic Firestore fallback if env vars unset)
  app.post("/api/db", async (req, res) => {
    try {
      const payload = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
      const data = await executeSupabaseDbOp(payload);
      return res.json({ success: true, data });
    } catch (error: any) {
      const msg = error?.message || "Database operation failed";
      const status = msg.startsWith("Invalid ") || msg.includes("required") || msg.startsWith("Unsupported ") ? 400 : 500;
      console.error("[/api/db] error:", msg);
      return res.status(status).json({ success: false, error: msg });
    }
  });

  // API Route for sending SMS
  app.post("/api/send-sms", async (req, res) => {
    const { message, token, adminPhone, isSmsNotifyActive } = req.body;
    
    // Check if SMS is globally active
    if (isSmsNotifyActive === false) {
      return res.status(200).json({ success: false, message: "SMS notification is disabled" });
    }

    // Use provided token or fallback to environment variable
    const API_TOKEN = token || process.env.SMS_GATEWAY_TOKEN;
    const ADMIN_PHONE = adminPhone || process.env.ADMIN_PHONE_NUMBER || "01811152997";

    if (!API_TOKEN || API_TOKEN === 'YOUR_SMS_GATEWAY_TOKEN' || API_TOKEN === '5000') {
      console.log("SMS Gateway Token not provided or is default. SMS notification skipped.");
      return res.status(200).json({ success: false, message: "SMS Gateway not configured" });
    }

    // Support for test/mock token to avoid invalid token errors during development
    
    try {
      // Example implementation for a common Bangladeshi SMS Gateway (e.g., GreenWeb)
      const response = await axios.get("http://api.greenweb.com.bd/api.php", {
        params: {
          token: API_TOKEN,
          to: ADMIN_PHONE,
          message: message
        },
        timeout: 5000 // Add timeout to avoid hanging
      });

      // GreenWeb returns plain text starting with "Error:" on failure
      if (typeof response.data === 'string' && response.data.startsWith('Error')) {
        // Just log it as a debug message rather than an error to avoid cluttering logs
        console.log(`[SMS Gateway] Could not send SMS: ${response.data.trim()}`);
        return res.status(200).json({ success: false, error: response.data });
      }

      console.log("[SMS Gateway] SMS sent successfully");
      res.json({ success: true, data: response.data });
    } catch (error: any) {
      console.log(`[SMS Gateway] Failed to send SMS: ${error.message || 'Unknown error'}`);
      res.status(200).json({ success: false, error: "Failed to send SMS" });
    }
  });

  // API Route for sending Email
  app.post("/api/send-email", async (req, res) => {
    const { to, subject, message, isEmailNotifyActive } = req.body;

    // Check if Email is globally active
    if (isEmailNotifyActive === false) {
      return res.status(200).json({ success: false, message: "Email notification is disabled" });
    }

    const SMTP_USER = process.env.SMTP_USER || "secure.node.admin@gmail.com";
    const SMTP_PASS = process.env.SMTP_PASS;
    const SMTP_HOST = process.env.SMTP_HOST || "smtp.gmail.com";
    const SMTP_PORT = parseInt(process.env.SMTP_PORT || "465");

    if (!SMTP_PASS) {
      console.log("SMTP Password (SMTP_PASS) not provided. Email notification skipped.");
      return res.status(200).json({ success: false, message: "SMTP not configured" });
    }

    try {
      const transporter = nodemailer.createTransport({
        host: SMTP_HOST,
        port: SMTP_PORT,
        secure: SMTP_PORT === 465, // true for 465, false for other ports
        auth: {
          user: SMTP_USER,
          pass: SMTP_PASS,
        },
      });

      const info = await transporter.sendMail({
        from: `"All Services Platform" <${SMTP_USER}>`,
        to: to || SMTP_USER, // Fallback to admin if no recipient
        subject: subject || "System Notification",
        text: message,
        html: `
          <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
            <div style="background: #4f46e5; color: white; padding: 20px; text-align: center;">
              <h1 style="margin: 0; font-size: 20px;">System Notification</h1>
            </div>
            <div style="padding: 30px; line-height: 1.6; color: #334155;">
              <p style="margin-top: 0;">${message.replace(/\n/g, '<br>')}</p>
            </div>
            <div style="background: #f8fafc; padding: 20px; text-align: center; font-size: 12px; color: #94a3b8; border-top: 1px solid #e2e8f0;">
              &copy; ${new Date().getFullYear()} All Services Platform. All rights reserved.
            </div>
          </div>
        `,
      });

      console.log("[Email Gateway] Email sent successfully:", info.messageId);
      res.json({ success: true, messageId: info.messageId });
    } catch (error: any) {
      console.error(`[Email Gateway] Failed to send Email:`, error);
      res.status(200).json({ success: false, error: "Failed to send Email", details: error.message });
    }
  });

  // Server-Side Email Authenticity Check (Format + Gmail rules + Disposable blocklist + Live DNS MX check, no email sent)
  const DISPOSABLE_EMAIL_DOMAINS = new Set([
    "tempmail.com", "temp-mail.org", "temp-mail.io", "mailinator.com", "10minutemail.com",
    "10minutemail.net", "guerrillamail.com", "guerrillamail.org", "guerrillamailblock.com",
    "grr.la", "sharklasers.com", "yopmail.com", "yopmail.fr", "yopmail.net", "dispostable.com",
    "trashmail.com", "trashmail.net", "fakeinbox.com", "getnada.com", "nada.email",
    "mohmal.com", "maildrop.cc", "throwawaymail.com", "emailondeck.com", "mintemail.com",
    "tempail.com", "fakemailgenerator.com", "burnermail.io", "mailnesia.com", "spamgourmet.com",
    "mytemp.email", "tempr.email", "pokemail.net", "crazymailing.com", "anonbox.net",
    "discard.email", "instant-mail.de", "inboxalias.com", "mailexpire.com", "mailcatch.com",
    "meltmail.com", "spambox.us", "wegwerfemail.de", "trash-mail.com", "dropmail.me",
    "moakt.com", "harakirimail.com", "incognitomail.org", "jetable.org", "kasmail.com",
    "mail-temporaire.fr", "mailnull.com", "mailsac.com", "nomail.xl.cx", "nowmymail.com",
    "oneoffemail.com", "opayq.com", "proxymail.eu", "rcpt.at", "rmqkr.net", "spam4.me",
    "spamavert.com", "spamfree24.org", "tempemail.co", "tempinbox.com", "tempmailaddress.com",
    "tmpmail.org", "tmpmail.net", "emailfake.com", "generator.email", "inboxbear.com"
  ]);

  function getFirebaseProjectId(): string {
    const envId = String(process.env.FIREBASE_PROJECT_ID || "").trim();
    if (envId) return envId;
    try {
      const cfgPath = path.join(process.cwd(), "firebase-applet-config.json");
      if (fs.existsSync(cfgPath)) {
        const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf-8"));
        if (cfg?.projectId) return String(cfg.projectId).trim();
      }
    } catch (_) {}
    return "gen-lang-client-0379653939";
  }

  let cachedFirebaseCerts: Record<string, string> = {};
  let cachedFirebaseCertsExpiresAt = 0;

  async function fetchFirebasePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
    if (!forceRefresh && cachedFirebaseCertsExpiresAt > Date.now() && Object.keys(cachedFirebaseCerts).length > 0) {
      return cachedFirebaseCerts;
    }
    const resp = await axios.get("https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com", {
      timeout: 8000,
    });
    const cacheControl = String(resp.headers?.["cache-control"] || "");
    const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
    const ttlMs = maxAgeMatch ? Number(maxAgeMatch[1]) * 1000 : 3600 * 1000;
    cachedFirebaseCerts = resp.data || {};
    cachedFirebaseCertsExpiresAt = Date.now() + ttlMs;
    return cachedFirebaseCerts;
  }

  async function verifyFirebaseIdToken(idToken: string): Promise<Record<string, any> | null> {
    try {
      const token = String(idToken || "").trim();
      const parts = token.split(".");
      if (parts.length !== 3) return null;
      const [headerB64, payloadB64, sigB64] = parts;
      const header = JSON.parse(Buffer.from(headerB64, "base64url").toString("utf-8"));
      const payload = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf-8"));

      const projectId = getFirebaseProjectId();
      const nowSec = Math.floor(Date.now() / 1000);
      if (header?.alg !== "RS256" || typeof header?.kid !== "string" || !header.kid) return null;
      if (payload?.aud !== projectId) return null;
      if (payload?.iss !== `https://securetoken.google.com/${projectId}`) return null;
      if (typeof payload?.sub !== "string" || !payload.sub) return null;
      if (typeof payload?.exp !== "number" || payload.exp <= nowSec - 30) return null;
      if (typeof payload?.iat !== "number" || payload.iat > nowSec + 300) return null;

      let certs = await fetchFirebasePublicCerts(false);
      let certPem = certs[header.kid];
      if (!certPem) {
        certs = await fetchFirebasePublicCerts(true);
        certPem = certs[header.kid];
      }
      if (!certPem) return null;

      const verifier = crypto.createVerify("RSA-SHA256");
      verifier.update(`${headerB64}.${payloadB64}`);
      verifier.end();
      const isValidSig = verifier.verify(certPem, Buffer.from(sigB64, "base64url"));
      if (!isValidSig) return null;
      return payload;
    } catch {
      return null;
    }
  }

  const SERVER_GOVT_OFFICIAL_PREFIXES = [
    "01320", "01321", "01322", "0171337", "0171338", "0171339", "0171336", "0171329",
    "017777", "01769", "01767", "01768", "01550", "01552", "01553", "01554",
    "017290", "018192", "019192", "017007", "017084", "017096",
  ];

  function validateWhatsAppServer(
    numberStr: string,
    blacklistedNumbers: string[] = [],
    blockGovtSeries = true
  ): { isValid: boolean; formatted: string; error?: string; isGovtSuspect?: boolean; reason?: string } {
    const raw = String(numberStr || "").trim();
    const digits = raw.replace(/\D/g, "");
    if (!digits || digits.length < 10) {
      return { isValid: false, formatted: "", error: "অনুগ্রহ করে একটি সঠিক ও সক্রিয় হোয়াটসঅ্যাপ নম্বর লিখুন।" };
    }
    if (/^(\d)\1+$/.test(digits)) {
      return { isValid: false, formatted: "", error: "ভুল বা ডামি নম্বর গ্রহণযোগ্য নয়! আপনার আসল হোয়াটসঅ্যাপ নম্বর দিন।" };
    }
    if (digits.includes("12345678") || digits.includes("98765432") || digits.includes("01234567")) {
      return { isValid: false, formatted: "", error: "ধারাবাহিক ডামি নম্বর দেওয়া যাবে না। অরিজিনাল হোয়াটসঅ্যাপ নম্বর দিন।" };
    }

    let formattedNumber = digits;
    if (digits.length === 13 && digits.startsWith("8801")) {
      formattedNumber = digits.substring(2);
    } else if (digits.length === 11 && digits.startsWith("01")) {
      formattedNumber = digits;
    }

    const isBlacklisted = (blacklistedNumbers || []).some((b) => {
      const cleanB = String(b || "").replace(/\D/g, "");
      if (!cleanB) return false;
      return formattedNumber.includes(cleanB) || cleanB.includes(formattedNumber);
    });
    if (isBlacklisted) {
      return {
        isValid: false,
        formatted: formattedNumber,
        error: "এই নম্বরটি সিস্টেম অ্যাডমিন দ্বারা নিষিদ্ধ (Blacklisted) করা হয়েছে!",
      };
    }

    if (blockGovtSeries) {
      const matchedGovt = SERVER_GOVT_OFFICIAL_PREFIXES.find((prefix) => formattedNumber.startsWith(prefix));
      if (matchedGovt) {
        return {
          isValid: false,
          formatted: formattedNumber,
          isGovtSuspect: true,
          reason: `প্রশাসন বা অফিশিয়াল CUG কোটা সিরিজ (${matchedGovt}) শনাক্ত হয়েছে`,
          error: "প্রশাসনিক বা অফিশিয়াল সিইউজি (Official CUG) মোবাইল নম্বর দিয়ে রেজিস্ট্রেশন অনুমোদিত নয়।",
        };
      }
    }

    if (formattedNumber.length === 11 && formattedNumber.startsWith("01")) {
      if (!["3", "4", "5", "6", "7", "8", "9"].includes(formattedNumber[2])) {
        return { isValid: false, formatted: "", error: "বাংলাদেশের সঠিক মোবাইল অপারেটর কোড দিন।" };
      }
      return { isValid: true, formatted: formattedNumber };
    }

    if (raw.startsWith("+") && digits.length >= 10 && digits.length <= 15) {
      return { isValid: true, formatted: "+" + digits };
    }

    return { isValid: false, formatted: "", error: "১১ ডিজিটের আসল ও সচল হোয়াটসঅ্যাপ নম্বর দিন।" };
  }

  async function validateEmailServerSide(rawEmail: unknown): Promise<{
    httpStatus?: number;
    success: boolean;
    valid: boolean;
    email?: string;
    domain?: string;
    mxHost?: string;
    reason?: string;
    message: string;
  }> {
    if (typeof rawEmail !== "string") {
      return { httpStatus: 400, success: false, valid: false, message: "অনুগ্রহ করে সঠিক ইমেইল অ্যাড্রেস লিখুন।" };
    }

    const cleanEmail = rawEmail.trim().toLowerCase();
    if (!cleanEmail || cleanEmail.length > 254 || cleanEmail.length < 6) {
      return { success: false, valid: false, message: "ইমেইল অ্যাড্রেসের দৈর্ঘ্য সঠিক নয়।" };
    }

    const emailRegex = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;
    if (!emailRegex.test(cleanEmail)) {
      return { success: false, valid: false, message: "ভুল ইমেইল ফরম্যাট! সঠিক ইমেইল অ্যাড্রেস লিখুন।" };
    }

    const parts = cleanEmail.split("@");
    if (parts.length !== 2) {
      return { success: false, valid: false, message: "ভুল ইমেইল ফরম্যাট!" };
    }

    const [localPart, domain] = parts;

    if (
      DISPOSABLE_EMAIL_DOMAINS.has(domain) ||
      /(tempmail|temp-mail|fakemail|trashmail|10minute|throwaway|guerrilla|mailinator|yopmail|discardmail|burnermail)/i.test(domain)
    ) {
      return {
        success: false,
        valid: false,
        reason: "disposable_domain",
        message: "টেম্পোরারি বা ফেক ইমেইল ডোমেইন শনাক্ত হয়েছে! আসল জিমেইল বা অফিশিয়াল ইমেইল দিন।"
      };
    }

    if (domain === "gmail.com" || domain === "googlemail.com") {
      const baseLocal = localPart.split("+")[0];
      if (
        !/^[a-z0-9.]+$/.test(baseLocal) ||
        baseLocal.startsWith(".") ||
        baseLocal.endsWith(".") ||
        baseLocal.includes("..")
      ) {
        return {
          success: false,
          valid: false,
          reason: "invalid_gmail_syntax",
          message: "এটি আসল Gmail ফরম্যাট নয়! Gmail নামের মাঝে ভুল চিহ্ন বা ডট রয়েছে।"
        };
      }

      const bareName = baseLocal.replace(/\./g, "");
      if (bareName.length < 6 || baseLocal.length > 30) {
        return {
          success: false,
          valid: false,
          reason: "invalid_gmail_length",
          message: "আসল Gmail নাম কমপক্ষে ৬ অক্ষরের হতে হবে (যেমন: yourname@gmail.com)।"
        };
      }

      if (
        /^(.)\1+$/.test(bareName) ||
        /^(test|fake|demo|admin|user|asdf|qwerty|123456|1234567|12345678|123456789|abcdef|xyz123|example|noreply|null|none|dummy|temp)\d*$/i.test(bareName)
      ) {
        return {
          success: false,
          valid: false,
          reason: "dummy_gmail_name",
          message: "ডামি বা ফেক Gmail নাম গ্রহণযোগ্য নয়! আপনার আসল জিমেইল অ্যাড্রেস দিন।"
        };
      }
    }

    try {
      const mxRecords = await Promise.race([
        dns.resolveMx(domain),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error("DNS timeout")), 5000))
      ]);

      const activeMx = (mxRecords || [])
        .filter((r) => r && typeof r.exchange === "string" && r.exchange.trim() !== "" && r.exchange.trim() !== ".")
        .sort((a, b) => a.priority - b.priority);

      if (activeMx.length === 0) {
        return {
          success: false,
          valid: false,
          reason: "no_mx_records",
          message: "এই ইমেইল ডোমেইনের কোনো সচল মেইল সার্ভার (MX) খুঁজে পাওয়া যায়নি!"
        };
      }

      return {
        success: true,
        valid: true,
        email: cleanEmail,
        domain,
        mxHost: activeMx[0].exchange,
        message: "সার্ভার ইমেইলের ডোমেইন, মেইল সার্ভার (MX) এবং ফরম্যাট সঠিক হিসেবে যাচাই করেছে।"
      };
    } catch (dnsErr: any) {
      if (dnsErr?.code === "ENOTFOUND" || dnsErr?.code === "ENODATA") {
        return {
          success: false,
          valid: false,
          reason: "invalid_domain",
          message: "ফেক বা অস্তিত্বহীন ইমেইল ডোমেইন! এই ডোমেইনে কোনো ইমেইল সার্ভার নেই।"
        };
      }
      return {
        success: false,
        valid: false,
        reason: "dns_lookup_failed",
        message: "ইমেইল ডোমেইনটি সার্ভার থেকে যাচাই করা যায়নি। অনুগ্রহ করে সঠিক ইমেইল দিন।"
      };
    }
  }

  app.post("/api/verify-email", async (req, res) => {
    const result = await validateEmailServerSide(req.body?.email);
    const { httpStatus, ...payload } = result;
    return res.status(httpStatus || 200).json(payload);
  });

  // Verified User Registration Endpoint (Enforces WhatsApp SMS OTP Token + Email Check on Server)
  app.post("/api/register-user", async (req, res) => {
    try {
      const {
        email,
        password,
        whatsapp,
        phoneIdToken,
        googleIdToken,
        registrationDevice,
        clientIp,
      } = req.body || {};

      const cleanEmail = String(email || "").trim().toLowerCase();
      if (!cleanEmail) {
        return res.status(400).json({ success: false, message: "অনুগ্রহ করে সঠিক ইমেইল অ্যাড্রেস লিখুন।" });
      }
      if (typeof password !== "string" || password.length < 6) {
        return res.status(400).json({ success: false, message: "পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।" });
      }

      // 1. Verify Google ID Token (if Google popup used) OR validate Email syntax + MX on server
      let verifiedGoogleUid = "";
      if (googleIdToken) {
        const googleClaims = await verifyFirebaseIdToken(String(googleIdToken));
        if (!googleClaims || String(googleClaims.email || "").trim().toLowerCase() !== cleanEmail) {
          return res.status(403).json({
            success: false,
            message: "Google ইমেইল ভেরিফিকেশন টোকেন সঠিক নয়। অনুগ্রহ করে আবার যাচাই করুন।"
          });
        }
        verifiedGoogleUid = String(googleClaims.sub || "");
      } else {
        const emailCheck = await validateEmailServerSide(cleanEmail);
        if (!emailCheck.valid) {
          return res.status(400).json({ success: false, message: emailCheck.message });
        }
      }

      // 2. Load global settings for blacklist & govt series check
      let blacklistedNumbers: string[] = [];
      let blockGovtSeries = true;
      try {
        const settingsSnap = await getDoc(doc(db, "settings", "global"));
        if (settingsSnap.exists()) {
          const s = settingsSnap.data() || {};
          if (Array.isArray(s.blacklistedNumbers)) blacklistedNumbers = s.blacklistedNumbers;
          if (s.blockGovtSeries === false) blockGovtSeries = false;
        }
      } catch (_) {}

      const phoneValidation = validateWhatsAppServer(String(whatsapp || ""), blacklistedNumbers, blockGovtSeries);
      if (!phoneValidation.isValid) {
        return res.status(400).json({
          success: false,
          message: phoneValidation.error || "সঠিক হোয়াটসঅ্যাপ নম্বর দিন।"
        });
      }

      // 3. Enforce genuine Firebase Phone Auth SMS OTP Token verification on server
      const phoneClaims = await verifyFirebaseIdToken(String(phoneIdToken || ""));
      if (!phoneClaims || !phoneClaims.phone_number) {
        return res.status(403).json({
          success: false,
          message: "হোয়াটসঅ্যাপ / ফোন নম্বর SMS OTP দিয়ে যাচাই করা হয়নি! পুনরায় SMS OTP কনফার্ম করুন।"
        });
      }

      const tokenPhoneDigits = String(phoneClaims.phone_number).replace(/\D/g, "");
      const submittedPhoneDigits = phoneValidation.formatted.replace(/\D/g, "");
      const tokenTail10 = tokenPhoneDigits.slice(-10);
      const submittedTail10 = submittedPhoneDigits.slice(-10);
      if (!tokenTail10 || tokenTail10 !== submittedTail10) {
        return res.status(403).json({
          success: false,
          message: "ভেরিফাই করা ফোন নম্বর ও প্রদত্ত হোয়াটসঅ্যাপ নম্বর মিলছে না!"
        });
      }

      // 4. Enforce unique email and phone on the server
      const dupEmailSnap = await getDocs(query(collection(db, "users"), where("email", "==", cleanEmail)));
      if (!dupEmailSnap.empty) {
        return res.status(409).json({
          success: false,
          message: "এই ইমেইল দিয়ে ইতিমধ্যে অ্যাকাউন্ট খোলা রয়েছে। অন্য ইমেইল ব্যবহার করুন বা লগইন করুন।"
        });
      }

      const phoneCandidates = Array.from(
        new Set([
          phoneValidation.formatted,
          submittedPhoneDigits,
          submittedPhoneDigits.startsWith("01") ? `88${submittedPhoneDigits}` : "",
          submittedPhoneDigits.startsWith("01") ? `+88${submittedPhoneDigits}` : "",
          String(phoneClaims.phone_number || ""),
        ].filter(Boolean))
      );
      for (const candidate of phoneCandidates) {
        const dupPhoneSnap = await getDocs(query(collection(db, "users"), where("whatsapp", "==", candidate)));
        if (!dupPhoneSnap.empty) {
          return res.status(409).json({
            success: false,
            message: "এই হোয়াটসঅ্যাপ নম্বর দিয়ে ইতিমধ্যে একটি অ্যাকাউন্ট রয়েছে! একই নম্বরে দুটি অ্যাকাউন্ট খোলা যাবে না।"
          });
        }
      }

      const forwardedIp = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
      const detectedIp = forwardedIp || String(req.socket?.remoteAddress || "").trim() || String(clientIp || "").trim();
      const newUserId = verifiedGoogleUid || String(phoneClaims.sub || "") || crypto.randomBytes(12).toString("base64url");
      const shortId = Math.floor(100000 + Math.random() * 900000).toString();
      const safeDevice = String(registrationDevice || req.headers["user-agent"] || "Unknown").slice(0, 140);

      const newProfile = {
        uid: newUserId,
        userId: shortId,
        email: cleanEmail,
        password,
        whatsapp: phoneValidation.formatted,
        isWhatsAppVerified: true,
        isEmailVerified: true,
        registrationIp: detectedIp,
        registrationDevice: safeDevice,
        isSuspiciousGovt: phoneValidation.isGovtSuspect || false,
        suspiciousReason: phoneValidation.reason || "",
        displayName: cleanEmail.split("@")[0] || "User",
        photoURL: `https://ui-avatars.com/api/?name=${encodeURIComponent(cleanEmail.split("@")[0] || "User")}&background=random`,
        role: "user",
        balance: 0,
        isPremium: false,
        isVerified: false,
        isApproved: false,
        createdAt: new Date().toISOString(),
      };

      await executeSupabaseDbOp(
        { op: "setDoc", collection: "users", id: newUserId, data: newProfile, merge: false },
        { allowSystemUserCreate: true }
      );

      return res.json({ success: true, profile: newProfile });
    } catch (error: any) {
      console.error("[/api/register-user] error:", error?.message || error);
      return res.status(500).json({
        success: false,
        message: error?.message || "অ্যাকাউন্ট তৈরি করতে সমস্যা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।"
      });
    }
  });

  // Helper to extract Google Drive file ID
  function extractGoogleDriveId(url: string): string | null {
    if (!url) return null;
    const m1 = url.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
    if (m1) return m1[1];
    const m2 = url.match(/[?&]id=([a-zA-Z0-9_-]+)/);
    if (m2) return m2[1];
    const m3 = url.match(/\/d\/([a-zA-Z0-9_-]+)/);
    if (m3) return m3[1];
    return null;
  }

  // Helper to check if file/url/title is ZIP or Excel (XL)
  function isZipOrExcel(text: string): boolean {
    if (!text) return false;
    const lower = text.toLowerCase();
    return (
      lower.endsWith('.zip') ||
      lower.endsWith('.rar') ||
      lower.endsWith('.xlsx') ||
      lower.endsWith('.xls') ||
      lower.endsWith('.csv') ||
      lower.includes('.zip?') ||
      lower.includes('.xlsx?') ||
      lower.includes('.xls?') ||
      lower.includes('zip') ||
      lower.includes('xl') ||
      lower.includes('excel') ||
      lower.includes('csv') ||
      lower.includes('sheet')
    );
  }

  // Stream Google Drive file or external URL securely without exposing raw URLs
  async function streamExternalResource(url: string, res: express.Response, downloadFilename: string, inline: boolean = false) {
    res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition, Content-Type, Content-Length');

    const driveId = extractGoogleDriveId(url);

    if (driveId) {
      if (inline) {
        return res.redirect(`https://drive.google.com/file/d/${driveId}/preview`);
      }

      // Try fetching direct stream from Google usercontent
      const driveUrls = [
        `https://drive.usercontent.google.com/download?id=${driveId}&export=download&authuser=0`,
        `https://drive.google.com/uc?export=download&id=${driveId}&confirm=t`
      ];

      let driveResponse: any = null;
      for (const dUrl of driveUrls) {
        try {
          const resp = await axios.get(dUrl, {
            responseType: 'stream',
            maxRedirects: 10,
            timeout: 30000,
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
              'Accept': '*/*'
            }
          });
          const cType = resp.headers['content-type'] || '';
          if (!cType.includes('text/html')) {
            driveResponse = resp;
            break;
          }
        } catch (_err) {
          // Try next URL
        }
      }

      if (driveResponse) {
        const streamContentType = driveResponse.headers['content-type'] || 'application/octet-stream';
        let ext = 'pdf';
        if (streamContentType.includes('pdf')) ext = 'pdf';
        else if (streamContentType.includes('jpeg') || streamContentType.includes('jpg')) ext = 'jpg';
        else if (streamContentType.includes('png')) ext = 'png';
        else if (streamContentType.includes('zip')) ext = 'zip';
        else if (downloadFilename.toLowerCase().includes('vector') || downloadFilename.toLowerCase().includes('ai')) ext = 'ai';
        else if (downloadFilename.toLowerCase().includes('zip')) ext = 'zip';

        let finalFilename = downloadFilename.trim();
        if (!finalFilename.includes('.')) {
          finalFilename = `${finalFilename}.${ext}`;
        }
        if (finalFilename.toLowerCase() === 'index' || finalFilename.toLowerCase().startsWith('index.')) {
          finalFilename = finalFilename.replace(/index/i, 'document');
        }

        const asciiSafe = finalFilename.replace(/[^a-zA-Z0-9_.-]/g, '_');
        const dispositionType = inline ? 'inline' : 'attachment';

        res.setHeader('Content-Type', streamContentType);
        res.setHeader('Content-Disposition', `${dispositionType}; filename="${asciiSafe}"; filename*=UTF-8''${encodeURIComponent(finalFilename)}`);
        if (driveResponse.headers['content-length']) {
          res.setHeader('Content-Length', driveResponse.headers['content-length']);
        }
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private, max-age=0');
        return driveResponse.data.pipe(res);
      } else {
        // Fallback: Redirect to direct Google Drive download endpoint
        return res.redirect(`https://drive.google.com/uc?export=download&id=${driveId}&confirm=t`);
      }
    }

    // Base64 Data URL
    if (url.startsWith('data:')) {
      const matches = url.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
      if (matches && matches.length === 3) {
        const contentType = matches[1];
        const buffer = Buffer.from(matches[2], 'base64');
        let ext = 'pdf';
        if (contentType.includes('jpeg') || contentType.includes('jpg')) ext = 'jpg';
        else if (contentType.includes('png')) ext = 'png';
        else if (contentType.includes('pdf')) ext = 'pdf';

        const finalFilename = downloadFilename.includes('.') ? downloadFilename : `${downloadFilename}.${ext}`;
        const asciiSafe = finalFilename.replace(/[^a-zA-Z0-9_.-]/g, '_');
        const dispositionType = inline ? 'inline' : 'attachment';

        res.setHeader('Content-Type', contentType);
        res.setHeader('Content-Disposition', `${dispositionType}; filename="${asciiSafe}"; filename*=UTF-8''${encodeURIComponent(finalFilename)}`);
        res.setHeader('Content-Length', buffer.length);
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private, max-age=0');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
        return res.send(buffer);
      }
    }

    // Local Disk File (/uploads/...)
    if (url.startsWith('/uploads/') || url.includes('/uploads/')) {
      const fname = path.basename(url.split('?')[0]);
      const filePath = path.join(uploadsDir, fname);
      if (fs.existsSync(filePath)) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private, max-age=0');
        res.setHeader('Pragma', 'no-cache');
        const ext = path.extname(fname).replace('.', '') || 'pdf';
        const finalFilename = downloadFilename.includes('.') ? downloadFilename : `${downloadFilename}.${ext}`;
        if (inline) {
          return res.sendFile(filePath);
        }
        return res.download(filePath, finalFilename);
      }
    }

    // Any generic external URL (Cloudinary, S3, Firebase Storage, Direct HTTP file)
    try {
      const response = await axios.get(url, {
        responseType: 'stream',
        maxRedirects: 10,
        timeout: 60000,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
        }
      });

      const streamContentType = response.headers['content-type'] || 'application/octet-stream';
      let ext = 'pdf';
      if (streamContentType.includes('pdf')) ext = 'pdf';
      else if (streamContentType.includes('jpeg') || streamContentType.includes('jpg')) ext = 'jpg';
      else if (streamContentType.includes('png')) ext = 'png';
      else if (streamContentType.includes('zip')) ext = 'zip';
      else {
        const urlExt = path.extname(url.split('?')[0]).replace('.', '');
        if (urlExt && urlExt.length <= 5) ext = urlExt;
      }

      const finalFilename = downloadFilename.includes('.') ? downloadFilename : `${downloadFilename}.${ext}`;
      const asciiSafe = finalFilename.replace(/[^a-zA-Z0-9_.-]/g, '_');
      const dispositionType = inline ? 'inline' : 'attachment';

      res.setHeader('Content-Type', streamContentType);
      res.setHeader('Content-Disposition', `${dispositionType}; filename="${asciiSafe}"; filename*=UTF-8''${encodeURIComponent(finalFilename)}`);
      if (response.headers['content-length']) {
        res.setHeader('Content-Length', response.headers['content-length']);
      }
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private, max-age=0');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      return response.data.pipe(res);
    } catch (_extErr) {
      // If external streaming fails, redirect to direct URL
      return res.redirect(url);
    }
  }

  // Secure File Download Endpoint - One-Time Protected without exposing raw URLs or opening new tabs
  app.get("/api/secure-download/:orderId", async (req, res) => {
    try {
      const { orderId } = req.params;
      const type = (req.query.type as string) || 'auto';
      let targetUrl = (req.query.url as string) || (req.query.targetUrl as string) || '';
      let serviceTitle = (req.query.title as string) || '';
      let orderData: any = null;

      if (!targetUrl && orderId && orderId !== 'direct') {
        try {
          const orderRef = doc(db, 'orders', orderId);
          const orderSnap = await getDoc(orderRef);

          if (orderSnap.exists()) {
            orderData = orderSnap.data();
            if (type === 'resultFile') {
              targetUrl = orderData.resultFile || orderData.successLink || '';
            } else if (type === 'successLink') {
              targetUrl = orderData.successLink || orderData.resultFile || '';
            } else {
              targetUrl = orderData.resultFile || orderData.successLink || '';
            }
            if (!serviceTitle) {
              serviceTitle = orderData.serviceTitle || 'result';
            }
          }
        } catch (dbErr: any) {
          console.warn("Firestore lookup skipped in secure-download (quota/offline):", dbErr.message);
        }
      }

      if (!targetUrl) {
        return res.status(404).json({ success: false, message: "ফাইল বা ডাউনলোড লিংক পাওয়া যায়নি।" });
      }

      // Check One-Time Download Limit for ZIP and Excel (XL) files
      const isZipOrXl = isZipOrExcel(targetUrl) || isZipOrExcel(serviceTitle);
      if (isZipOrXl && orderId && orderId !== 'direct') {
        if (orderData && (orderData.isDownloadExpired || (orderData.downloadCount || 0) >= 1)) {
          return res.status(403).json({
            success: false,
            locked: true,
            message: "এই ZIP/XL ফাইলটি ইতিমধ্যে একবার ডাউনলোড করা হয়েছে। নিয়ম অনুযায়ী এটি ১ বার ডাউনলোডের পর অটো-লক হয়ে গেছে।"
          });
        }
      }

      let cleanTitle = (serviceTitle || 'document').replace(/[^a-zA-Z0-9_\u0980-\u09FF.-]/g, '_');
      if (cleanTitle.toLowerCase().startsWith('index')) {
        cleanTitle = cleanTitle.replace(/^index/i, 'document');
      }

      let filename = cleanTitle;
      if (orderId && orderId !== 'direct') {
        const hasExt = cleanTitle.match(/\.([a-zA-Z0-9]{2,5})$/);
        if (hasExt) {
          const base = cleanTitle.substring(0, cleanTitle.length - hasExt[0].length);
          filename = `${base}_${orderId}.${hasExt[1]}`;
        } else {
          filename = `${cleanTitle}_${orderId}`;
        }
      }

      await streamExternalResource(targetUrl, res, filename, false);

      // If ZIP/XL and valid order, mark as downloaded and lock
      if (isZipOrXl && orderId && orderId !== 'direct') {
        try {
          const orderRef = doc(db, 'orders', orderId);
          await updateDoc(orderRef, {
            downloadCount: 1,
            isDownloadExpired: true,
            downloadedAt: serverTimestamp()
          });
        } catch (err) {}
      }
    } catch (error: any) {
      console.error("Secure download error:", error);
      if (!res.headersSent) {
        res.status(500).json({ success: false, message: "ফাইল ডাউনলোড সম্পন্ন করা যায়নি: " + (error.message || 'Error') });
      }
    }
  });

  // Secure In-App File Preview Endpoint (Streams inline for iframe / modal viewer)
  app.get("/api/secure-preview/:orderId", async (req, res) => {
    try {
      const { orderId } = req.params;
      const type = (req.query.type as string) || 'auto';
      let targetUrl = (req.query.url as string) || (req.query.targetUrl as string) || '';
      let serviceTitle = (req.query.title as string) || '';

      if (!targetUrl && orderId && orderId !== 'direct') {
        try {
          const orderRef = doc(db, 'orders', orderId);
          const orderSnap = await getDoc(orderRef);

          if (orderSnap.exists()) {
            const orderData = orderSnap.data();
            if (type === 'resultFile') {
              targetUrl = orderData.resultFile || orderData.successLink || '';
            } else if (type === 'successLink') {
              targetUrl = orderData.successLink || orderData.resultFile || '';
            } else {
              targetUrl = orderData.resultFile || orderData.successLink || '';
            }
            if (!serviceTitle) {
              serviceTitle = orderData.serviceTitle || 'preview';
            }

            // Record preview activity safely
            try {
              await updateDoc(orderRef, {
                lastViewedAt: serverTimestamp()
              });
            } catch (_) {}
          }
        } catch (dbErr: any) {
          console.warn("Firestore lookup skipped in secure-preview (quota/offline):", dbErr.message);
        }
      }

      if (!targetUrl) {
        return res.status(404).send("File not found");
      }

      const safeTitle = (serviceTitle || 'preview').replace(/[^a-zA-Z0-9_\u0980-\u09FF-]/g, '_');
      const filename = `${safeTitle}_${orderId}`;

      await streamExternalResource(targetUrl, res, filename, true);
    } catch (error: any) {
      console.error("Secure preview error:", error);
      if (!res.headersSent) {
        res.status(500).send("Preview Error: " + error.message);
      }
    }
  });

  // Image proxy for CORS-safe PDF/Canvas rendering of external NID photos/signatures
  app.get("/api/proxy-image", async (req, res) => {
    try {
      const target = String(req.query.url || "").trim();
      if (!target || (!target.startsWith("http://") && !target.startsWith("https://"))) {
        return res.status(400).send("Invalid URL");
      }
      const upstream = await axios.get(target, {
        responseType: "arraybuffer",
        timeout: 12000,
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"
        },
        validateStatus: () => true
      });
      if (upstream.status >= 400) {
        return res.status(upstream.status).send("Upstream error");
      }
      const contentType = String(upstream.headers["content-type"] || "image/png");
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Content-Type", contentType);
      res.setHeader("Cache-Control", "public, max-age=86400");
      return res.send(Buffer.from(upstream.data));
    } catch (err: any) {
      return res.status(502).send("Image proxy failed");
    }
  });

  const isSafeExternalPhotoUrl = (rawUrl: string): URL | null => {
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
  };

  const extractProviderMeta = (parsedJson: any, errorText?: string) => {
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
    const detectedCost = pickNum(
      parsedJson?.cost,
      parsedJson?.charge,
      parsedJson?.price,
      parsedJson?.rate,
      parsedJson?.fee,
      parsedJson?.deducted,
      parsedJson?.price_per_hit,
      d?.cost,
      d?.charge,
      d?.price,
      d?.rate,
      d?.fee,
      d?.deducted,
      m?.cost,
      m?.charge,
      b?.cost,
      b?.amount
    );
    const detectedBalance = pickNum(
      parsedJson?.balance,
      parsedJson?.remaining_balance,
      parsedJson?.wallet_balance,
      parsedJson?.credit,
      d?.balance,
      d?.remaining_balance,
      m?.balance
    );
    const rawCombined = String(
      errorText || parsedJson?.message || parsedJson?.error || ""
    );
    const normalizedErr = rawCombined.replace(/[০-৯]/g, (d) => String("০১২৩৪৫৬৭৮৯".indexOf(d)));
    const combinedErr = normalizedErr.toLowerCase();
    let finalDetectedBalance = detectedBalance;
    if (finalDetectedBalance === undefined && /ব্যালেন্স|balance/i.test(combinedErr)) {
      const mBal = combinedErr.match(/(?:ব্যালেন্স|balance)[^0-9]{0,20}([0-9]+(?:\.[0-9]+)?)/i);
      if (mBal) {
        const parsedBal = Number(mBal[1]);
        if (Number.isFinite(parsedBal) && parsedBal >= 0 && parsedBal < 1000000) {
          finalDetectedBalance = parsedBal;
        }
      }
    }
    const isProviderBalanceLow =
      /insufficient|low balance|no balance|recharge|credit|not enough fund|ব্যালেন্স|টাকা নেই|অপর্যাপ্ত/i.test(combinedErr) ||
      (finalDetectedBalance !== undefined && finalDetectedBalance <= 0);
    return {
      ...(detectedCost !== undefined ? { detectedCost } : {}),
      ...(finalDetectedBalance !== undefined ? { detectedBalance: finalDetectedBalance } : {}),
      ...(isProviderBalanceLow ? { isProviderBalanceLow: true } : {})
    };
  };

  const buildSafeProviderErrorResponse = (parsedJson: any, fallbackError: string) => {
    const rawMsg = String(parsedJson?.message || parsedJson?.error || fallbackError || "Service unavailable").trim();
    const providerMeta = extractProviderMeta(parsedJson, rawMsg);
    const safeError = providerMeta.isProviderBalanceLow
      ? "সার্ভারটি সাময়িকভাবে ব্যস্ত বা মেইনটেন্যান্সে আছে। দয়া করে কিছুক্ষণ পর আবার চেষ্টা করুন অথবা অ্যাডমিনের সাথে যোগাযোগ করুন।"
      : rawMsg;
    return {
      success: false,
      error: safeError,
      details: providerMeta.isProviderBalanceLow ? undefined : (parsedJson?.errors || undefined),
      _providerMeta: Object.keys(providerMeta).length ? providerMeta : undefined,
      isProviderBalanceLow: providerMeta.isProviderBalanceLow || undefined
    };
  };

  const parseApiPortalHtmlRates = (html: string) => {
    const results: Array<{ slug: string; title: string; rate: number; source: "html_catalog" | "smm_services" }> = [];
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
  };

  app.get("/api/service/server-copy", async (req, res) => {
    try {
      const rawPhotoUrl = String(req.query.photoUrl || "");
      const safeUrl = isSafeExternalPhotoUrl(rawPhotoUrl);
      if (!safeUrl) {
        return res.status(400).json({ success: false, error: "Invalid photo URL" });
      }
      const imgRes = await axios.get(safeUrl.toString(), {
        responseType: "arraybuffer",
        timeout: 15000,
        validateStatus: () => true
      });
      if (imgRes.status < 200 || imgRes.status >= 300) {
        return res.status(imgRes.status).end();
      }
      const ct = String(imgRes.headers["content-type"] || "image/jpeg").toLowerCase();
      if (!ct.startsWith("image/")) {
        return res.status(400).json({ success: false, error: "URL is not an image" });
      }
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Content-Type", ct);
      res.setHeader("Cache-Control", "public, max-age=86400");
      return res.send(Buffer.from(imgRes.data));
    } catch {
      return res.status(502).end();
    }
  });

  // Server Copy API
  app.post("/api/service/server-copy", async (req, res) => {
    const { nid, dob, apiKey, apiUrl, isTokenBased, tokenUrl } = req.body;
    const trimmedNid = String(nid || "").trim();
    const trimmedDob = normalizeDobToYyyyMmDd(dob);

    if (!trimmedNid || !trimmedDob) {
      return res.status(400).json({ success: false, error: "NID এবং জন্ম তারিখ (DOB) প্রয়োজন।" });
    }

    let resolvedApiKey = String(apiKey || process.env.SERVER_COPY_API_KEY || "").trim();
    let resolvedApiUrl = String(apiUrl || process.env.SERVER_COPY_API_URL || "").trim();
    let resolvedTokenBased = Boolean(isTokenBased);
    let resolvedTokenUrl = String(tokenUrl || "").trim();

    if (!resolvedApiKey || !resolvedApiUrl) {
      try {
        const settingsSnap = await getDoc(doc(db, "settings", "general"));
        if (settingsSnap.exists()) {
          const settingsData = settingsSnap.data() as any;
          if (!resolvedApiKey && settingsData?.serverCopyApiKey) {
            resolvedApiKey = String(settingsData.serverCopyApiKey).trim();
          }
          if (!resolvedApiUrl && settingsData?.serverCopyApiUrl) {
            resolvedApiUrl = String(settingsData.serverCopyApiUrl).trim();
          }
          if (!isTokenBased && settingsData?.isServerCopyTokenBased) {
            resolvedTokenBased = Boolean(settingsData.isServerCopyTokenBased);
          }
          if (!resolvedTokenUrl && settingsData?.serverCopyTokenUrl) {
            resolvedTokenUrl = String(settingsData.serverCopyTokenUrl).trim();
          }
        }
      } catch (err) {
        console.warn("Server Copy Firestore settings fallback failed:", err);
      }
    }

    if (!resolvedApiUrl) {
      return res.status(400).json({
        success: false,
        error: "Server Copy API Endpoint URL সেট করা নেই। Admin Panel থেকে Endpoint URL দিয়ে সেভ করুন।"
      });
    }

    let targetUrl: URL;
    try {
      targetUrl = new URL(resolvedApiUrl);
    } catch {
      return res.status(400).json({ success: false, error: "Invalid Server Copy API Endpoint URL" });
    }

    let finalToken = sanitizeApiKeyValue(resolvedApiKey);
    if (!finalToken && !targetUrl.searchParams.has("key")) {
      return res.status(401).json({ success: false, error: "API Key সেট করা নেই। Admin Panel থেকে API Key দিয়ে সেভ করুন।" });
    }

    if (resolvedTokenBased && resolvedTokenUrl && finalToken) {
      const token = await getAccessToken("server-copy", resolvedTokenUrl, finalToken);
      if (token) finalToken = token;
      else return res.status(401).json({ success: false, error: "Failed to obtain access token" });
    }

    if (!resolvedTokenBased && !targetUrl.searchParams.has("key") && finalToken) {
      targetUrl.searchParams.set("key", finalToken);
    }
    targetUrl.searchParams.set("nid", trimmedNid);
    targetUrl.searchParams.set("dob", trimmedDob);

    try {
      const reqHeaders: Record<string, string> = { Accept: "application/json, application/pdf" };
      if (resolvedTokenBased) {
        reqHeaders["Authorization"] = `Bearer ${finalToken}`;
      } else if (finalToken) {
        reqHeaders["X-API-KEY"] = finalToken;
      }

      let apiRes = await axios.get(targetUrl.toString(), {
        headers: reqHeaders,
        responseType: "arraybuffer",
        timeout: 45000,
        validateStatus: () => true
      });

      if (apiRes.status === 405) {
        apiRes = await axios.post(
          resolvedApiUrl,
          { nid: trimmedNid, dob: trimmedDob },
          {
            headers: { ...reqHeaders, "Content-Type": "application/json" },
            responseType: "arraybuffer",
            timeout: 45000,
            validateStatus: () => true
          }
        );
      }

      const buffer = Buffer.from(apiRes.data);
      const contentType = String(apiRes.headers["content-type"] || "").toLowerCase();
      const isPdfBinary = contentType.includes("application/pdf") || buffer.subarray(0, 5).toString("utf8") === "%PDF-";

      if (isPdfBinary) {
        let pdfResultUrl = "";
        if (process.env.VERCEL || buffer.length <= 750 * 1024) {
          pdfResultUrl = `data:application/pdf;base64,${buffer.toString("base64")}`;
        } else {
          const fileName = `servercopy_${Date.now()}.pdf`;
          fs.writeFileSync(path.join(uploadsDir, fileName), buffer);
          pdfResultUrl = `/uploads/${fileName}`;
        }
        return res.json({
          success: true,
          data: {
            message: "Server Copy PDF সফলভাবে পাওয়া গেছে!",
            nid: trimmedNid,
            dob: trimmedDob,
            pdfUrl: pdfResultUrl,
            documentUrl: pdfResultUrl
          }
        });
      }

      const rawText = buffer.toString("utf8").trim();
      let parsedJson: any = null;
      try {
        parsedJson = JSON.parse(rawText);
      } catch {
        return res.status(apiRes.status >= 400 ? apiRes.status : 502).json({
          success: false,
          error: rawText.slice(0, 300) || `Unexpected response (${apiRes.status})`
        });
      }

      if (apiRes.status >= 400 || parsedJson?.status === "error" || parsedJson?.success === false) {
        return res.status(apiRes.status >= 400 ? apiRes.status : 400).json(
          buildSafeProviderErrorResponse(parsedJson, "Server Copy API returned an error")
        );
      }

      const payload = parsedJson?.data ?? parsedJson;
      if (payload && typeof payload === "object" && !Array.isArray(payload) && !payload.photoDataUrl) {
        const candidatePhoto = String(payload.photo || payload.image || payload.picture || "").trim();
        const safePhotoUrl = isSafeExternalPhotoUrl(candidatePhoto);
        if (safePhotoUrl) {
          try {
            const pRes = await axios.get(safePhotoUrl.toString(), {
              responseType: "arraybuffer",
              timeout: 12000,
              validateStatus: () => true
            });
            if (pRes.status >= 200 && pRes.status < 300) {
              const pCt = String(pRes.headers["content-type"] || "image/jpeg").toLowerCase();
              if (pCt.startsWith("image/")) {
                const pBuf = Buffer.from(pRes.data);
                if (pBuf.length > 0 && pBuf.length <= 500 * 1024) {
                  payload.photoDataUrl = `data:${pCt};base64,${pBuf.toString("base64")}`;
                }
              }
            }
          } catch {
            // fallback to client photo proxy
          }
        }
      }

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
          if (process.env.VERCEL || base64Data.length <= 900 * 1024) {
            resolvedPdfUrl = `data:application/pdf;base64,${base64Data}`;
          } else {
            const fileName = `servercopy_${Date.now()}.pdf`;
            fs.writeFileSync(path.join(uploadsDir, fileName), Buffer.from(base64Data, "base64"));
            resolvedPdfUrl = `/uploads/${fileName}`;
          }
        }
      }

      if (!resolvedPdfUrl && payload && typeof payload === "object") {
        const jsonStr = JSON.stringify(payload, null, 2);
        resolvedPdfUrl = `data:application/json;charset=utf-8,${encodeURIComponent(jsonStr)}`;
      }

      const providerMeta = extractProviderMeta(parsedJson);
      return res.json({
        success: true,
        data: {
          message: parsedJson?.message || "Server Copy তথ্য সফলভাবে পাওয়া গেছে!",
          nid: trimmedNid,
          dob: trimmedDob,
          pdfUrl: resolvedPdfUrl,
          documentUrl: resolvedPdfUrl,
          result: payload,
          ...(Object.keys(providerMeta).length ? { _providerMeta: providerMeta } : {})
        }
      });
    } catch (error: any) {
      console.error("Server Copy API Error:", error?.message || error);
      return res.status(502).json({
        success: false,
        error: error?.message || "Failed to reach Server Copy API provider"
      });
    }
  });

  // Auto NID API
  app.post("/api/service/auto-nid", async (req, res) => {
    const { nid, dob, apiKey, apiUrl, isTokenBased, tokenUrl } = req.body;
    const trimmedNid = String(nid || "").trim();
    const trimmedDob = normalizeDobToYyyyMmDd(dob);
    if (!trimmedNid || !trimmedDob) return res.status(400).json({ success: false, error: "NID and DOB are required" });

    let resolvedApiKey = String(apiKey || process.env.AUTO_NID_API_KEY || "").trim();
    let resolvedApiUrl = String(apiUrl || process.env.AUTO_NID_API_URL || "").trim();

    if (!resolvedApiKey || !resolvedApiUrl) {
      try {
        const settingsSnap = await getDoc(doc(db, "settings", "general"));
        if (settingsSnap.exists()) {
          const settingsData = settingsSnap.data() as any;
          if (!resolvedApiKey && settingsData?.autoNidApiKey) {
            resolvedApiKey = String(settingsData.autoNidApiKey).trim();
          }
          if (!resolvedApiUrl && settingsData?.autoNidApiUrl) {
            resolvedApiUrl = String(settingsData.autoNidApiUrl).trim();
          }
        }
      } catch (err) {
        console.warn("Server Firestore settings fallback failed:", err);
      }
    }

    const rawEndpoint = resolvedApiUrl || "https://apiprotal.com/api/v1/autonidpdf";
    let targetUrl: URL;
    try {
      targetUrl = new URL(rawEndpoint);
    } catch {
      return res.status(400).json({ success: false, error: "Invalid Auto NID API URL" });
    }

    let finalToken = sanitizeApiKeyValue(resolvedApiKey);
    if (!finalToken && !targetUrl.searchParams.has("key")) {
      return res.status(401).json({ success: false, error: "API Key is missing. Please enter and Save API Key in Admin Panel." });
    }

    if (isTokenBased && tokenUrl && finalToken) {
      const token = await getAccessToken("auto-nid", tokenUrl, finalToken);
      if (token) finalToken = token;
    }

    if (!targetUrl.searchParams.has("key") && finalToken) {
      targetUrl.searchParams.set("key", finalToken);
    }
    targetUrl.searchParams.set("nid", trimmedNid);
    targetUrl.searchParams.set("dob", trimmedDob);

    try {
      const apiRes = await axios.get(targetUrl.toString(), {
        headers: { Accept: "application/json" },
        responseType: "arraybuffer",
        timeout: 45000,
        validateStatus: () => true
      });

      const buffer = Buffer.from(apiRes.data);
      const contentType = String(apiRes.headers["content-type"] || "").toLowerCase();
      const isPdfBinary = contentType.includes("application/pdf") || buffer.subarray(0, 5).toString("utf8") === "%PDF-";

      if (isPdfBinary) {
        let pdfResultUrl = "";
        if (process.env.VERCEL || buffer.length <= 750 * 1024) {
          pdfResultUrl = `data:application/pdf;base64,${buffer.toString("base64")}`;
        } else {
          const fileName = `autonid_${Date.now()}.pdf`;
          fs.writeFileSync(path.join(uploadsDir, fileName), buffer);
          pdfResultUrl = `/uploads/${fileName}`;
        }
        return res.json({
          success: true,
          data: {
            message: "Auto NID PDF generated successfully via API",
            nid: trimmedNid,
            dob: trimmedDob,
            pdfUrl: pdfResultUrl
          }
        });
      }

      const rawText = buffer.toString("utf8").trim();
      let parsedJson: any = null;
      try {
        parsedJson = JSON.parse(rawText);
      } catch {
        return res.status(apiRes.status >= 400 ? apiRes.status : 502).json({
          success: false,
          error: rawText.slice(0, 300) || `Unexpected response (${apiRes.status})`
        });
      }

      if (apiRes.status >= 400 || parsedJson?.status === "error" || parsedJson?.success === false) {
        return res.status(apiRes.status >= 400 ? apiRes.status : 400).json(
          buildSafeProviderErrorResponse(parsedJson, "Auto NID API returned an error")
        );
      }

      const payload = parsedJson?.data ?? parsedJson;
      let resolvedPdfUrl: string | null = null;
      const candidate =
        (typeof payload === "string" ? payload : null) ||
        payload?.pdfUrl ||
        payload?.pdf_url ||
        payload?.url ||
        payload?.pdf ||
        payload?.link ||
        payload?.file ||
        payload?.file_url ||
        parsedJson?.pdfUrl ||
        parsedJson?.pdf_url ||
        parsedJson?.url ||
        parsedJson?.pdf ||
        null;

      if (typeof candidate === "string" && candidate.trim()) {
        const trimmed = candidate.trim();
        if (trimmed.startsWith("http://") || trimmed.startsWith("https://") || trimmed.startsWith("/")) {
          resolvedPdfUrl = trimmed;
        } else if (trimmed.startsWith("data:application/pdf;base64,") || trimmed.startsWith("JVBERi0")) {
          const base64Data = trimmed.replace(/^data:application\/pdf;base64,/, "");
          if (process.env.VERCEL || base64Data.length <= 900 * 1024) {
            resolvedPdfUrl = `data:application/pdf;base64,${base64Data}`;
          } else {
            const fileName = `autonid_${Date.now()}.pdf`;
            fs.writeFileSync(path.join(uploadsDir, fileName), Buffer.from(base64Data, "base64"));
            resolvedPdfUrl = `/uploads/${fileName}`;
          }
        }
      }

      if (!resolvedPdfUrl && payload && typeof payload === "object") {
        const jsonStr = JSON.stringify(payload, null, 2);
        resolvedPdfUrl = `data:application/json;charset=utf-8,${encodeURIComponent(jsonStr)}`;
      }

      const providerMeta = extractProviderMeta(parsedJson);
      return res.json({
        success: true,
        data: {
          message: parsedJson?.message || "Auto NID generated successfully via API",
          nid: trimmedNid,
          dob: trimmedDob,
          pdfUrl: resolvedPdfUrl,
          result: payload,
          ...(Object.keys(providerMeta).length ? { _providerMeta: providerMeta } : {})
        }
      });
    } catch (error: any) {
      console.error("Auto NID API request failed:", error?.message || error);
      return res.status(502).json({
        success: false,
        error: "Failed to reach Auto NID API provider"
      });
    }
  });

  // Auto Sign Copy API
  app.post("/api/service/auto-sign", async (req, res) => {
    const { nid, apiKey, isTokenBased, tokenUrl } = req.body;
    if (!nid) return res.status(400).json({ success: false, error: "NID is required" });
    if (!apiKey) return res.status(401).json({ success: false, error: "API Key is missing" });
    
    let finalToken = sanitizeApiKeyValue(apiKey);
    if (isTokenBased && tokenUrl) {
      const token = await getAccessToken("auto-sign", tokenUrl, apiKey);
      if (token) finalToken = token;
    }

    await new Promise(resolve => setTimeout(resolve, 2000));
    res.json({
      success: true,
      data: {
        message: "Auto Sign Copy generated successfully via API",
        pdfUrl: "https://example.com/mock-sign-copy.pdf",
        nid: nid
      }
    });
  });

  // Info Verification & Biometric Checker API
  app.post("/api/service/info-verify", async (req, res) => {
    const { category, number, phone, dob, apiKey, apiUrl, isTokenBased, tokenUrl } = req.body;
    const trimmedPhone = String(phone || "").trim();
    const trimmedNumber = String(number || trimmedPhone || "").trim();
    const trimmedCategory = String(category || "").trim();
    const trimmedDob = normalizeDobToYyyyMmDd(dob);
    if (!trimmedNumber && !trimmedPhone) {
      return res.status(400).json({ success: false, error: "যাচাইয়ের জন্য ফোন নম্বর বা তথ্য লিখুন।" });
    }

    let resolvedApiKey = String(apiKey || process.env.INFO_VERIFY_API_KEY || process.env.BIOMETRIC_CHECKER_API_KEY || "").trim();
    let resolvedApiUrl = String(apiUrl || process.env.INFO_VERIFY_API_URL || process.env.BIOMETRIC_CHECKER_API_URL || "").trim();
    let resolvedTokenBased = Boolean(isTokenBased);
    let resolvedTokenUrl = String(tokenUrl || "").trim();

    if (!resolvedApiKey || !resolvedApiUrl) {
      try {
        const settingsSnap = await getDoc(doc(db, "settings", "general"));
        if (settingsSnap.exists()) {
          const settingsData = settingsSnap.data() as any;
          if (!resolvedApiKey && settingsData?.infoVerifyApiKey) {
            resolvedApiKey = String(settingsData.infoVerifyApiKey).trim();
          }
          if (!resolvedApiUrl && settingsData?.infoVerifyApiUrl) {
            resolvedApiUrl = String(settingsData.infoVerifyApiUrl).trim();
          }
          if (!isTokenBased && settingsData?.isInfoVerifyTokenBased) {
            resolvedTokenBased = Boolean(settingsData.isInfoVerifyTokenBased);
          }
          if (!resolvedTokenUrl && settingsData?.infoVerifyTokenUrl) {
            resolvedTokenUrl = String(settingsData.infoVerifyTokenUrl).trim();
          }
        }
      } catch (err) {
        console.warn("Info Verify / Biometric Firestore settings fallback failed:", err);
      }
    }

    if (!resolvedApiUrl) {
      return res.status(400).json({
        success: false,
        error: "Info Verification / Biometric Checker API Endpoint URL সেট করা নেই। Admin Panel থেকে Endpoint URL দিয়ে সেভ করুন।"
      });
    }

    let targetUrl: URL;
    try {
      targetUrl = new URL(resolvedApiUrl);
    } catch {
      return res.status(400).json({ success: false, error: "Invalid Info Verification / Biometric Checker API Endpoint URL" });
    }

    let finalToken = sanitizeApiKeyValue(resolvedApiKey);
    if (!finalToken && !targetUrl.searchParams.has("key")) {
      return res.status(401).json({ success: false, error: "API Key সেট করা নেই। Admin Panel থেকে API Key দিয়ে সেভ করুন।" });
    }

    if (resolvedTokenBased && resolvedTokenUrl && finalToken) {
      const token = await getAccessToken("info-verify", resolvedTokenUrl, finalToken);
      if (token) finalToken = token;
      else return res.status(401).json({ success: false, error: "Failed to obtain access token" });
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

    try {
      const reqHeaders: Record<string, string> = { Accept: "application/json, application/pdf" };
      if (resolvedTokenBased) {
        reqHeaders["Authorization"] = `Bearer ${finalToken}`;
      } else if (finalToken) {
        reqHeaders["X-API-KEY"] = finalToken;
      }

      let apiRes = await axios.get(targetUrl.toString(), {
        headers: reqHeaders,
        responseType: "arraybuffer",
        timeout: 45000,
        validateStatus: () => true
      });

      // If provider validates specific parameter alias (e.g. mobile, phone, msisdn, nid, dob)
      if (apiRes.status === 422 || apiRes.status === 400) {
        const errText = Buffer.from(apiRes.data).toString("utf8").toLowerCase();
        const retryAliases: Array<"mobile" | "phone" | "msisdn" | "nid" | "tin" | "sim" | "dob" | "date_of_birth" | "birth_date"> = ["phone", "mobile", "msisdn", "nid", "sim", "dob", "date_of_birth", "birth_date"];
        const matchedAlias = retryAliases.find((alias) => errText.includes(alias));
        if (matchedAlias && !targetUrl.searchParams.has(matchedAlias)) {
          const aliasValue =
            matchedAlias === "dob" || matchedAlias === "date_of_birth" || matchedAlias === "birth_date"
              ? trimmedDob
              : (effectivePhone || trimmedNumber);
          if (aliasValue) {
            targetUrl.searchParams.set(matchedAlias, aliasValue);
            apiRes = await axios.get(targetUrl.toString(), {
              headers: reqHeaders,
              responseType: "arraybuffer",
              timeout: 45000,
              validateStatus: () => true
            });
          }
        }
      }

      if (apiRes.status === 405) {
        apiRes = await axios.post(
          resolvedApiUrl,
          {
            category: trimmedCategory,
            phone: effectivePhone || undefined,
            number: trimmedNumber,
            dob: trimmedDob || undefined,
            mobile: effectivePhone || (/^(\+?88)?01\d{9}$/.test(trimmedNumber) ? trimmedNumber : undefined),
            nid: /^\d{10,17}$/.test(trimmedNumber) ? trimmedNumber : undefined
          },
          {
            headers: { ...reqHeaders, "Content-Type": "application/json" },
            responseType: "arraybuffer",
            timeout: 45000,
            validateStatus: () => true
          }
        );
      }

      const buffer = Buffer.from(apiRes.data);
      const contentType = String(apiRes.headers["content-type"] || "").toLowerCase();
      const isPdfBinary = contentType.includes("application/pdf") || buffer.subarray(0, 5).toString("utf8") === "%PDF-";

      if (isPdfBinary) {
        let pdfResultUrl = "";
        if (process.env.VERCEL || buffer.length <= 750 * 1024) {
          pdfResultUrl = `data:application/pdf;base64,${buffer.toString("base64")}`;
        } else {
          const fileName = `infoverify_${Date.now()}.pdf`;
          fs.writeFileSync(path.join(uploadsDir, fileName), buffer);
          pdfResultUrl = `/uploads/${fileName}`;
        }
        return res.json({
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
        return res.status(apiRes.status >= 400 ? apiRes.status : 502).json({
          success: false,
          error: rawText.slice(0, 300) || `Unexpected response (${apiRes.status})`
        });
      }

      if (apiRes.status >= 400 || parsedJson?.status === "error" || parsedJson?.success === false) {
        return res.status(apiRes.status >= 400 ? apiRes.status : 400).json(
          buildSafeProviderErrorResponse(parsedJson, "Info Verification / Biometric Checker API returned an error")
        );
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
          if (process.env.VERCEL || base64Data.length <= 900 * 1024) {
            resolvedPdfUrl = `data:application/pdf;base64,${base64Data}`;
          } else {
            const fileName = `infoverify_${Date.now()}.pdf`;
            fs.writeFileSync(path.join(uploadsDir, fileName), Buffer.from(base64Data, "base64"));
            resolvedPdfUrl = `/uploads/${fileName}`;
          }
        }
      }

      if (!resolvedPdfUrl && payload && typeof payload === "object") {
        const jsonStr = JSON.stringify(payload, null, 2);
        resolvedPdfUrl = `data:application/json;charset=utf-8,${encodeURIComponent(jsonStr)}`;
      }

      const providerMeta = extractProviderMeta(parsedJson);
      return res.json({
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
      console.error("Info Verify / Biometric API Error:", error?.message || error);
      return res.status(502).json({
        success: false,
        error: error?.message || "Failed to reach Info Verification / Biometric Checker API provider"
      });
    }
  });

  // Smart Voter Search API
  app.post("/api/service/smart-voter-search", async (req, res) => {
    const { districtCode, upazilaCode, unionCode, centerCode, searchFields, apiKey, isTokenBased, tokenUrl } = req.body;
    
    if (!apiKey) return res.status(401).json({ success: false, error: "API Key is missing" });
    
    let finalToken = sanitizeApiKeyValue(apiKey);
    if (isTokenBased && tokenUrl) {
      console.log("Using token-based auth for Smart Voter Search");
      const token = await getAccessToken("smart-voter-search", tokenUrl, apiKey);
      if (token) finalToken = token;
      else return res.status(401).json({ success: false, error: "Failed to obtain access token" });
    }

    try {
      console.log(`Calling Smart Voter Search API with district: ${districtCode}, upazila: ${upazilaCode}`);
      
      // Replace this URL with the actual provider endpoint
      const providerUrl = process.env.SMART_VOTER_API_URL || 'https://api.provider.com/v1/voter-search';
      
      const response = await axios.post(providerUrl, {
        districtCode,
        upazilaCode,
        unionCode,
        centerCode,
        searchFields
      }, {
        headers: {
          'Authorization': isTokenBased ? `Bearer ${finalToken}` : undefined,
          'X-API-KEY': !isTokenBased ? apiKey : undefined,
          'Content-Type': 'application/json'
        }
      });

      console.log('API Provider Response:', response.data);

      res.json({ success: true, data: response.data });
    } catch (error: any) {
      console.error("Smart Voter Search API Error:", error.response?.data || error.message);
      res.status(500).json({ 
        success: false, 
        error: error.response?.data?.message || "Failed to search voter via API" 
      });
    }
  });

  // Voter List Download API
  app.post("/api/service/voter-list", async (req, res) => {
    const { areaName, area, name, constituency, query, apiKey, apiUrl, isTokenBased, tokenUrl } = req.body || {};
    const trimmedArea = String(areaName || area || name || constituency || query || "").trim();
    if (!trimmedArea) {
      return res.status(400).json({ success: false, error: "আসন বা ভোটার এলাকার নাম প্রয়োজন (Area name required)" });
    }

    let resolvedApiKey = String(apiKey || process.env.VOTER_LIST_API_KEY || "").trim();
    let resolvedApiUrl = String(apiUrl || process.env.VOTER_LIST_API_URL || "").trim();
    let resolvedTokenBased = Boolean(isTokenBased);
    let resolvedTokenUrl = String(tokenUrl || "").trim();

    if (!resolvedApiKey || !resolvedApiUrl) {
      try {
        const settingsSnap = await getDoc(doc(db, "settings", "general"));
        if (settingsSnap.exists()) {
          const settingsData = settingsSnap.data() as any;
          if (!resolvedApiKey && settingsData?.voterListApiKey) {
            resolvedApiKey = String(settingsData.voterListApiKey).trim();
          }
          if (!resolvedApiUrl && settingsData?.voterListApiUrl) {
            resolvedApiUrl = String(settingsData.voterListApiUrl).trim();
          }
          if (!isTokenBased && settingsData?.isVoterListTokenBased) {
            resolvedTokenBased = Boolean(settingsData.isVoterListTokenBased);
          }
          if (!resolvedTokenUrl && settingsData?.voterListTokenUrl) {
            resolvedTokenUrl = String(settingsData.voterListTokenUrl).trim();
          }
        }
      } catch (err) {
        console.warn("Voter list Firestore settings fallback failed:", err);
      }
    }

    const rawEndpoint = resolvedApiUrl || "https://apiprotal.com/api/v1/voterlist";
    let targetUrl: URL;
    try {
      targetUrl = new URL(rawEndpoint);
    } catch {
      return res.status(400).json({ success: false, error: "Invalid Voter List API Endpoint URL" });
    }

    let finalToken = sanitizeApiKeyValue(resolvedApiKey);
    if (!finalToken && !targetUrl.searchParams.has("key")) {
      return res.status(401).json({ success: false, error: "API Key সেট করা নেই। Admin Panel থেকে API Key দিয়ে সেভ করুন।" });
    }

    if (resolvedTokenBased && resolvedTokenUrl && finalToken) {
      const token = await getAccessToken("voter-list", resolvedTokenUrl, finalToken);
      if (token) finalToken = token;
      else return res.status(401).json({ success: false, error: "Failed to obtain access token" });
    }

    if (!resolvedTokenBased && !targetUrl.searchParams.has("key") && finalToken) {
      targetUrl.searchParams.set("key", finalToken);
    }
    targetUrl.searchParams.set("name", trimmedArea);
    targetUrl.searchParams.set("area", trimmedArea);

    try {
      const reqHeaders: Record<string, string> = { Accept: "application/json, application/pdf" };
      if (resolvedTokenBased) {
        reqHeaders["Authorization"] = `Bearer ${finalToken}`;
      } else if (finalToken) {
        reqHeaders["X-API-KEY"] = finalToken;
      }

      let apiRes = await axios.get(targetUrl.toString(), {
        headers: reqHeaders,
        responseType: "arraybuffer",
        timeout: 45000,
        validateStatus: () => true
      });

      // Fallback to POST if provider strictly rejects GET
      if (apiRes.status === 405) {
        apiRes = await axios.post(
          rawEndpoint,
          { name: trimmedArea, areaName: trimmedArea, seatName: trimmedArea },
          {
            headers: { ...reqHeaders, "Content-Type": "application/json" },
            responseType: "arraybuffer",
            timeout: 45000,
            validateStatus: () => true
          }
        );
      }

      const buffer = Buffer.from(apiRes.data);
      const contentType = String(apiRes.headers["content-type"] || "").toLowerCase();
      const isPdfBinary = contentType.includes("application/pdf") || buffer.subarray(0, 5).toString("utf8") === "%PDF-";

      if (isPdfBinary) {
        let pdfResultUrl = "";
        if (process.env.VERCEL || buffer.length <= 750 * 1024) {
          pdfResultUrl = `data:application/pdf;base64,${buffer.toString("base64")}`;
        } else {
          const fileName = `voterlist_${Date.now()}.pdf`;
          fs.writeFileSync(path.join(uploadsDir, fileName), buffer);
          pdfResultUrl = `/uploads/${fileName}`;
        }
        return res.json({
          success: true,
          data: {
            message: "ভোটার লিস্ট PDF সফলভাবে পাওয়া গেছে!",
            name: trimmedArea,
            pdfUrl: pdfResultUrl
          }
        });
      }

      const rawText = buffer.toString("utf8").trim();
      let parsedJson: any = null;
      try {
        parsedJson = JSON.parse(rawText);
      } catch {
        return res.status(apiRes.status >= 400 ? apiRes.status : 502).json({
          success: false,
          error: rawText.slice(0, 300) || `Unexpected response (${apiRes.status})`
        });
      }

      if (apiRes.status >= 400 || parsedJson?.status === "error" || parsedJson?.success === false) {
        return res.status(apiRes.status >= 400 ? apiRes.status : 400).json(
          buildSafeProviderErrorResponse(parsedJson, "Voter List API returned an error")
        );
      }

      const payload = parsedJson?.data ?? parsedJson;
      let resolvedPdfUrl: string | null = null;
      const candidate =
        (typeof payload === "string" ? payload : null) ||
        payload?.pdfUrl ||
        payload?.pdf_url ||
        payload?.download_url ||
        payload?.downloadUrl ||
        payload?.url ||
        payload?.pdf ||
        payload?.link ||
        payload?.file ||
        payload?.file_url ||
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
          if (process.env.VERCEL || base64Data.length <= 900 * 1024) {
            resolvedPdfUrl = `data:application/pdf;base64,${base64Data}`;
          } else {
            const fileName = `voterlist_${Date.now()}.pdf`;
            fs.writeFileSync(path.join(uploadsDir, fileName), Buffer.from(base64Data, "base64"));
            resolvedPdfUrl = `/uploads/${fileName}`;
          }
        }
      }

      if (!resolvedPdfUrl && payload && typeof payload === "object") {
        const jsonStr = JSON.stringify(payload, null, 2);
        resolvedPdfUrl = `data:application/json;charset=utf-8,${encodeURIComponent(jsonStr)}`;
      }

      const providerMeta = extractProviderMeta(parsedJson);
      return res.json({
        success: true,
        data: {
          message: parsedJson?.message || "ভোটার লিস্ট সফলভাবে পাওয়া গেছে!",
          name: trimmedArea,
          pdfUrl: resolvedPdfUrl,
          result: payload,
          ...(Object.keys(providerMeta).length ? { _providerMeta: providerMeta } : {})
        }
      });
    } catch (error: any) {
      console.error("Voter List API Error:", error?.message || error);
      return res.status(502).json({
        success: false,
        error: error?.message || "Failed to reach Voter List API provider"
      });
    }
  });

  // TIN Certificate API
  app.post("/api/service/tin-certificate", async (req, res) => {
    const { tin, apiKey, apiUrl, isTokenBased, tokenUrl } = req.body;
    const trimmedTin = String(tin || "").trim();
    if (!trimmedTin) {
      return res.status(400).json({ success: false, error: "TIN নম্বর প্রয়োজন (TIN number is required)" });
    }

    let resolvedApiKey = String(apiKey || process.env.TIN_CERT_API_KEY || "").trim();
    let resolvedApiUrl = String(apiUrl || process.env.TIN_CERT_API_URL || "").trim();
    let resolvedTokenBased = Boolean(isTokenBased);
    let resolvedTokenUrl = String(tokenUrl || "").trim();

    if (!resolvedApiKey || !resolvedApiUrl) {
      try {
        const settingsSnap = await getDoc(doc(db, "settings", "general"));
        if (settingsSnap.exists()) {
          const settingsData = settingsSnap.data() as any;
          if (!resolvedApiKey && settingsData?.tinCertApiKey) {
            resolvedApiKey = String(settingsData.tinCertApiKey).trim();
          }
          if (!resolvedApiUrl && settingsData?.tinCertApiUrl) {
            resolvedApiUrl = String(settingsData.tinCertApiUrl).trim();
          }
          if (!isTokenBased && settingsData?.isTinCertTokenBased) {
            resolvedTokenBased = Boolean(settingsData.isTinCertTokenBased);
          }
          if (!resolvedTokenUrl && settingsData?.tinCertTokenUrl) {
            resolvedTokenUrl = String(settingsData.tinCertTokenUrl).trim();
          }
        }
      } catch (err) {
        console.warn("TIN Certificate Firestore settings fallback failed:", err);
      }
    }

    const rawEndpoint = resolvedApiUrl || "https://apiprotal.com/api/v1/tin";
    let targetUrl: URL;
    try {
      targetUrl = new URL(rawEndpoint);
    } catch {
      return res.status(400).json({ success: false, error: "Invalid TIN Certificate API Endpoint URL" });
    }

    let finalToken = sanitizeApiKeyValue(resolvedApiKey);
    if (!finalToken && !targetUrl.searchParams.has("key")) {
      return res.status(401).json({ success: false, error: "API Key সেট করা নেই। Admin Panel থেকে API Key দিয়ে সেভ করুন।" });
    }

    if (resolvedTokenBased && resolvedTokenUrl && finalToken) {
      const token = await getAccessToken("tin-certificate", resolvedTokenUrl, finalToken);
      if (token) finalToken = token;
      else return res.status(401).json({ success: false, error: "Failed to obtain access token" });
    }

    if (!resolvedTokenBased && !targetUrl.searchParams.has("key") && finalToken) {
      targetUrl.searchParams.set("key", finalToken);
    }
    targetUrl.searchParams.set("tin", trimmedTin);

    try {
      const reqHeaders: Record<string, string> = { Accept: "application/json, application/pdf" };
      if (resolvedTokenBased) {
        reqHeaders["Authorization"] = `Bearer ${finalToken}`;
      } else if (finalToken) {
        reqHeaders["X-API-KEY"] = finalToken;
      }

      let apiRes = await axios.get(targetUrl.toString(), {
        headers: reqHeaders,
        responseType: "arraybuffer",
        timeout: 45000,
        validateStatus: () => true
      });

      if (apiRes.status === 405) {
        apiRes = await axios.post(
          rawEndpoint,
          { tin: trimmedTin },
          {
            headers: { ...reqHeaders, "Content-Type": "application/json" },
            responseType: "arraybuffer",
            timeout: 45000,
            validateStatus: () => true
          }
        );
      }

      const buffer = Buffer.from(apiRes.data);
      const contentType = String(apiRes.headers["content-type"] || "").toLowerCase();
      const isPdfBinary = contentType.includes("application/pdf") || buffer.subarray(0, 5).toString("utf8") === "%PDF-";

      if (isPdfBinary) {
        let pdfResultUrl = "";
        if (process.env.VERCEL || buffer.length <= 750 * 1024) {
          pdfResultUrl = `data:application/pdf;base64,${buffer.toString("base64")}`;
        } else {
          const fileName = `tincert_${Date.now()}.pdf`;
          fs.writeFileSync(path.join(uploadsDir, fileName), buffer);
          pdfResultUrl = `/uploads/${fileName}`;
        }
        return res.json({
          success: true,
          data: {
            message: "TIN সার্টিফিকেট PDF সফলভাবে পাওয়া গেছে!",
            tin: trimmedTin,
            pdfUrl: pdfResultUrl
          }
        });
      }

      const rawText = buffer.toString("utf8").trim();
      let parsedJson: any = null;
      try {
        parsedJson = JSON.parse(rawText);
      } catch {
        return res.status(apiRes.status >= 400 ? apiRes.status : 502).json({
          success: false,
          error: rawText.slice(0, 300) || `Unexpected response (${apiRes.status})`
        });
      }

      if (apiRes.status >= 400 || parsedJson?.status === "error" || parsedJson?.success === false) {
        return res.status(apiRes.status >= 400 ? apiRes.status : 400).json(
          buildSafeProviderErrorResponse(parsedJson, "TIN Certificate API returned an error")
        );
      }

      const payload = parsedJson?.data ?? parsedJson;
      let resolvedPdfUrl: string | null = null;
      const candidate =
        (typeof payload === "string" ? payload : null) ||
        payload?.pdfUrl ||
        payload?.pdf_url ||
        payload?.download_url ||
        payload?.downloadUrl ||
        payload?.downloadLink ||
        payload?.download ||
        payload?.certificate_url ||
        payload?.certificate ||
        payload?.tin_pdf ||
        payload?.documentUrl ||
        payload?.document_url ||
        payload?.document ||
        payload?.pdf_base64 ||
        payload?.pdfBase64 ||
        payload?.base64 ||
        payload?.url ||
        payload?.pdf ||
        payload?.link ||
        payload?.file ||
        payload?.file_url ||
        parsedJson?.pdfUrl ||
        parsedJson?.pdf_url ||
        parsedJson?.download_url ||
        parsedJson?.downloadUrl ||
        parsedJson?.certificate_url ||
        parsedJson?.certificate ||
        parsedJson?.pdf_base64 ||
        parsedJson?.base64 ||
        parsedJson?.url ||
        parsedJson?.pdf ||
        null;

      if (typeof candidate === "string" && candidate.trim()) {
        const trimmed = candidate.trim();
        if (trimmed.startsWith("http://") || trimmed.startsWith("https://") || trimmed.startsWith("/")) {
          resolvedPdfUrl = trimmed;
        } else if (
          trimmed.startsWith("data:application/pdf;base64,") ||
          trimmed.startsWith("data:application/octet-stream;base64,") ||
          trimmed.startsWith("JVBERi0")
        ) {
          const base64Data = trimmed.replace(/^data:application\/[^;]+;base64,/, "").replace(/\s+/g, "");
          if (process.env.VERCEL || base64Data.length <= 900 * 1024) {
            resolvedPdfUrl = `data:application/pdf;base64,${base64Data}`;
          } else {
            const fileName = `tincert_${Date.now()}.pdf`;
            fs.writeFileSync(path.join(uploadsDir, fileName), Buffer.from(base64Data, "base64"));
            resolvedPdfUrl = `/uploads/${fileName}`;
          }
        }
      }

      if (!resolvedPdfUrl && payload && typeof payload === "object") {
        const jsonStr = JSON.stringify(payload, null, 2);
        resolvedPdfUrl = `data:application/json;charset=utf-8,${encodeURIComponent(jsonStr)}`;
      }

      const providerMeta = extractProviderMeta(parsedJson);
      return res.json({
        success: true,
        data: {
          message: parsedJson?.message || "TIN তথ্য সফলভাবে পাওয়া গেছে!",
          tin: trimmedTin,
          pdfUrl: resolvedPdfUrl,
          result: payload,
          ...(Object.keys(providerMeta).length ? { _providerMeta: providerMeta } : {})
        }
      });
    } catch (error: any) {
      console.error("TIN Certificate API Error:", error?.message || error);
      return res.status(502).json({
        success: false,
        error: error?.message || "Failed to reach TIN Certificate API provider"
      });
    }
  });

  // NID User Pass Set API
  app.post("/api/service/nid-pass-set", async (req, res) => {
    const { nid, dob, token: securityToken, apiKey, apiUrl, isTokenBased, tokenUrl } = req.body;
    const trimmedNid = String(nid || "").trim();
    const trimmedDob = normalizeDobToYyyyMmDd(dob);
    const trimmedSecurityToken = String(securityToken || "").trim();

    if (!trimmedNid || !trimmedDob || !trimmedSecurityToken) {
      return res.status(400).json({
        success: false,
        error: "NID Number, Date of Birth (DOB), এবং Security Token প্রয়োজন।"
      });
    }

    let resolvedApiKey = String(apiKey || process.env.NID_PASS_SET_API_KEY || "").trim();
    let resolvedApiUrl = String(apiUrl || process.env.NID_PASS_SET_API_URL || "").trim();
    let resolvedTokenBased = Boolean(isTokenBased);
    let resolvedTokenUrl = String(tokenUrl || "").trim();

    if (!resolvedApiKey || !resolvedApiUrl) {
      try {
        const settingsSnap = await getDoc(doc(db, "settings", "general"));
        if (settingsSnap.exists()) {
          const settingsData = settingsSnap.data() as any;
          if (!resolvedApiKey && settingsData?.nidPassSetApiKey) {
            resolvedApiKey = String(settingsData.nidPassSetApiKey).trim();
          }
          if (!resolvedApiUrl && settingsData?.nidPassSetApiUrl) {
            resolvedApiUrl = String(settingsData.nidPassSetApiUrl).trim();
          }
          if (!isTokenBased && settingsData?.isNidPassSetTokenBased) {
            resolvedTokenBased = Boolean(settingsData.isNidPassSetTokenBased);
          }
          if (!resolvedTokenUrl && settingsData?.nidPassSetTokenUrl) {
            resolvedTokenUrl = String(settingsData.nidPassSetTokenUrl).trim();
          }
        }
      } catch (err) {
        console.warn("NID User Pass Set Firestore settings fallback failed:", err);
      }
    }

    if (!resolvedApiUrl) {
      return res.status(400).json({
        success: false,
        error: "NID User Pass Set API Endpoint URL সেট করা নেই। Admin Panel থেকে URL সেভ করুন।"
      });
    }

    let targetUrl: URL;
    try {
      targetUrl = new URL(resolvedApiUrl);
    } catch {
      return res.status(400).json({ success: false, error: "Invalid NID User Pass Set API Endpoint URL" });
    }

    let finalToken = sanitizeApiKeyValue(resolvedApiKey);
    if (!finalToken && !targetUrl.searchParams.has("key")) {
      return res.status(401).json({ success: false, error: "API Key সেট করা নেই। Admin Panel থেকে API Key দিয়ে সেভ করুন।" });
    }

    if (resolvedTokenBased && resolvedTokenUrl && finalToken) {
      const authTok = await getAccessToken("nid-pass-set", resolvedTokenUrl, finalToken);
      if (authTok) finalToken = authTok;
      else return res.status(401).json({ success: false, error: "Failed to obtain access token" });
    }

    try {
      const getUrl = new URL(targetUrl.toString());
      if (!resolvedTokenBased && !getUrl.searchParams.has("key") && finalToken) {
        getUrl.searchParams.set("key", finalToken);
      }
      getUrl.searchParams.set("nid", trimmedNid);
      getUrl.searchParams.set("dob", trimmedDob);
      getUrl.searchParams.set("token", trimmedSecurityToken);

      const getHeaders: Record<string, string> = { Accept: "application/json, application/pdf" };
      if (resolvedTokenBased) {
        getHeaders["Authorization"] = `Bearer ${finalToken}`;
      } else if (finalToken) {
        getHeaders["X-API-KEY"] = finalToken;
      }

      let apiRes = await axios.get(getUrl.toString(), {
        headers: getHeaders,
        responseType: "arraybuffer",
        timeout: 45000,
        validateStatus: () => true
      });

      if (apiRes.status === 405) {
        const postUrl = new URL(targetUrl.toString());
        if (!resolvedTokenBased && !postUrl.searchParams.has("key") && finalToken) {
          postUrl.searchParams.set("key", finalToken);
        }
        apiRes = await axios.post(
          postUrl.toString(),
          {
            nid: trimmedNid,
            dob: trimmedDob,
            token: trimmedSecurityToken
          },
          {
            headers: { ...getHeaders, "Content-Type": "application/json" },
            responseType: "arraybuffer",
            timeout: 45000,
            validateStatus: () => true
          }
        );
      }

      const buffer = Buffer.from(apiRes.data);
      const contentType = String(apiRes.headers["content-type"] || "").toLowerCase();
      const isPdfBinary = contentType.includes("application/pdf") || buffer.subarray(0, 5).toString("utf8") === "%PDF-";

      if (isPdfBinary) {
        let pdfResultUrl = "";
        if (process.env.VERCEL || buffer.length <= 750 * 1024) {
          pdfResultUrl = `data:application/pdf;base64,${buffer.toString("base64")}`;
        } else {
          const fileName = `nidpass_${Date.now()}.pdf`;
          fs.writeFileSync(path.join(uploadsDir, fileName), buffer);
          pdfResultUrl = `/uploads/${fileName}`;
        }
        return res.json({
          success: true,
          data: {
            message: "NID User Pass Set সফল হয়েছে!",
            nid: trimmedNid,
            dob: trimmedDob,
            pdfUrl: pdfResultUrl
          }
        });
      }

      const rawText = buffer.toString("utf8").trim();
      let parsedJson: any = null;
      try {
        parsedJson = JSON.parse(rawText);
      } catch {
        return res.status(apiRes.status >= 400 ? apiRes.status : 502).json({
          success: false,
          error: rawText.slice(0, 300) || `Unexpected response (${apiRes.status})`
        });
      }

      if (apiRes.status >= 400 || parsedJson?.status === "error" || parsedJson?.success === false) {
        return res.status(apiRes.status >= 400 ? apiRes.status : 400).json(
          buildSafeProviderErrorResponse(parsedJson, "NID User Pass Set API returned an error")
        );
      }

      const payload = parsedJson?.data ?? parsedJson;
      let resolvedPdfUrl: string | null = null;
      const candidate =
        (typeof payload === "string" ? payload : null) ||
        payload?.pdfUrl ||
        payload?.pdf_url ||
        payload?.download_url ||
        payload?.downloadUrl ||
        payload?.url ||
        payload?.pdf ||
        payload?.link ||
        payload?.file ||
        payload?.file_url ||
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
          if (process.env.VERCEL || base64Data.length <= 900 * 1024) {
            resolvedPdfUrl = `data:application/pdf;base64,${base64Data}`;
          } else {
            const fileName = `nidpass_${Date.now()}.pdf`;
            fs.writeFileSync(path.join(uploadsDir, fileName), Buffer.from(base64Data, "base64"));
            resolvedPdfUrl = `/uploads/${fileName}`;
          }
        }
      }

      if (!resolvedPdfUrl && payload && typeof payload === "object") {
        const jsonStr = JSON.stringify(payload, null, 2);
        resolvedPdfUrl = `data:application/json;charset=utf-8,${encodeURIComponent(jsonStr)}`;
      }

      const providerMeta = extractProviderMeta(parsedJson);
      return res.json({
        success: true,
        data: {
          message: parsedJson?.message || "NID User Pass Set সফল হয়েছে!",
          nid: trimmedNid,
          dob: trimmedDob,
          pdfUrl: resolvedPdfUrl,
          result: payload,
          ...(Object.keys(providerMeta).length ? { _providerMeta: providerMeta } : {})
        }
      });
    } catch (error: any) {
      console.error("NID User Pass Set API Error:", error?.message || error);
      return res.status(502).json({
        success: false,
        error: error?.message || "Failed to reach NID User Pass Set API provider"
      });
    }
  });

  // Full Server Copy (NID Verify) API
  app.post("/api/service/nid-verify", async (req, res) => {
    const { nid, dob, apiKey, apiUrl, isTokenBased, tokenUrl } = req.body || {};
    const trimmedNid = String(nid || "").trim();
    const trimmedDob = normalizeDobToYyyyMmDd(dob);

    if (!trimmedNid || !trimmedDob) {
      return res.status(400).json({ success: false, error: "NID এবং জন্ম তারিখ (DOB) প্রয়োজন।" });
    }

    let resolvedApiKey = String(apiKey || process.env.NID_VERIFY_API_KEY || "").trim();
    let resolvedApiUrl = String(apiUrl || process.env.NID_VERIFY_API_URL || "").trim();
    let resolvedTokenBased = Boolean(isTokenBased);
    let resolvedTokenUrl = String(tokenUrl || "").trim();

    if (!resolvedApiKey || !resolvedApiUrl) {
      try {
        const settingsSnap = await getDoc(doc(db, "settings", "general"));
        if (settingsSnap.exists()) {
          const settingsData = settingsSnap.data() as any;
          if (!resolvedApiKey && settingsData?.nidVerifyApiKey) {
            resolvedApiKey = String(settingsData.nidVerifyApiKey).trim();
          }
          if (!resolvedApiUrl && settingsData?.nidVerifyApiUrl) {
            resolvedApiUrl = String(settingsData.nidVerifyApiUrl).trim();
          }
          if (!isTokenBased && settingsData?.isNidVerifyTokenBased) {
            resolvedTokenBased = Boolean(settingsData.isNidVerifyTokenBased);
          }
          if (!resolvedTokenUrl && settingsData?.nidVerifyTokenUrl) {
            resolvedTokenUrl = String(settingsData.nidVerifyTokenUrl).trim();
          }
        }
      } catch (err) {
        console.warn("NID Verify Firestore settings fallback failed:", err);
      }
    }

    const rawEndpoint = resolvedApiUrl || "https://apiprotal.com/api/v1/nid-verify";
    let targetUrl: URL;
    try {
      targetUrl = new URL(rawEndpoint);
    } catch {
      return res.status(400).json({ success: false, error: "Invalid Server Copy (NID Verify) API Endpoint URL" });
    }

    let finalToken = sanitizeApiKeyValue(resolvedApiKey);
    if (!finalToken && !targetUrl.searchParams.has("key")) {
      return res.status(401).json({ success: false, error: "API Key সেট করা নেই। Admin Panel থেকে API Key দিয়ে সেভ করুন।" });
    }

    if (resolvedTokenBased && resolvedTokenUrl && finalToken) {
      const authTok = await getAccessToken("nid-verify", resolvedTokenUrl, finalToken);
      if (authTok) finalToken = authTok;
      else return res.status(401).json({ success: false, error: "Failed to obtain access token" });
    }

    if (!resolvedTokenBased && !targetUrl.searchParams.has("key") && finalToken) {
      targetUrl.searchParams.set("key", finalToken);
    }
    targetUrl.searchParams.set("nid", trimmedNid);
    targetUrl.searchParams.set("dob", trimmedDob);

    try {
      const reqHeaders: Record<string, string> = { Accept: "application/json, application/pdf" };
      if (resolvedTokenBased) {
        reqHeaders["Authorization"] = `Bearer ${finalToken}`;
      } else if (finalToken) {
        reqHeaders["X-API-KEY"] = finalToken;
      }

      let apiRes = await axios.get(targetUrl.toString(), {
        headers: reqHeaders,
        responseType: "arraybuffer",
        timeout: 45000,
        validateStatus: () => true
      });

      if (apiRes.status === 405) {
        apiRes = await axios.post(
          rawEndpoint,
          { nid: trimmedNid, dob: trimmedDob },
          {
            headers: { ...reqHeaders, "Content-Type": "application/json" },
            responseType: "arraybuffer",
            timeout: 45000,
            validateStatus: () => true
          }
        );
      }

      const buffer = Buffer.from(apiRes.data);
      const contentType = String(apiRes.headers["content-type"] || "").toLowerCase();
      const isPdfBinary = contentType.includes("application/pdf") || buffer.subarray(0, 5).toString("utf8") === "%PDF-";

      if (isPdfBinary) {
        let pdfResultUrl = "";
        if (process.env.VERCEL || buffer.length <= 750 * 1024) {
          pdfResultUrl = `data:application/pdf;base64,${buffer.toString("base64")}`;
        } else {
          const fileName = `nidverify_${Date.now()}.pdf`;
          fs.writeFileSync(path.join(uploadsDir, fileName), buffer);
          pdfResultUrl = `/uploads/${fileName}`;
        }
        return res.json({
          success: true,
          data: {
            message: "সার্ভার কপি PDF সফলভাবে পাওয়া গেছে!",
            nid: trimmedNid,
            dob: trimmedDob,
            pdfUrl: pdfResultUrl,
            documentUrl: pdfResultUrl
          }
        });
      }

      const rawText = buffer.toString("utf8").trim();
      let parsedJson: any = null;
      try {
        parsedJson = JSON.parse(rawText);
      } catch {
        return res.status(apiRes.status >= 400 ? apiRes.status : 502).json({
          success: false,
          error: rawText.slice(0, 300) || `Unexpected response (${apiRes.status})`
        });
      }

      if (apiRes.status >= 400 || parsedJson?.status === "error" || parsedJson?.success === false) {
        return res.status(apiRes.status >= 400 ? apiRes.status : 400).json(
          buildSafeProviderErrorResponse(parsedJson, "Server Copy (NID Verify) API returned an error")
        );
      }

      const payload = parsedJson?.data ?? parsedJson;
      if (payload && typeof payload === "object" && !Array.isArray(payload) && !payload.photoDataUrl) {
        const candidatePhoto = String(payload.photo || payload.image || payload.picture || payload.photoUrl || "").trim();
        const safePhotoUrl = isSafeExternalPhotoUrl(candidatePhoto);
        if (safePhotoUrl) {
          try {
            const pRes = await axios.get(safePhotoUrl.toString(), {
              responseType: "arraybuffer",
              timeout: 12000,
              validateStatus: () => true
            });
            if (pRes.status >= 200 && pRes.status < 300) {
              const pCt = String(pRes.headers["content-type"] || "image/jpeg").toLowerCase();
              if (pCt.startsWith("image/")) {
                const pBuf = Buffer.from(pRes.data);
                if (pBuf.length > 0 && pBuf.length <= 500 * 1024) {
                  payload.photoDataUrl = `data:${pCt};base64,${pBuf.toString("base64")}`;
                }
              }
            }
          } catch {
            // fallback to client photo proxy
          }
        }
      }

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
          if (process.env.VERCEL || base64Data.length <= 900 * 1024) {
            resolvedPdfUrl = `data:application/pdf;base64,${base64Data}`;
          } else {
            const fileName = `nidverify_${Date.now()}.pdf`;
            fs.writeFileSync(path.join(uploadsDir, fileName), Buffer.from(base64Data, "base64"));
            resolvedPdfUrl = `/uploads/${fileName}`;
          }
        }
      }

      if (!resolvedPdfUrl && payload && typeof payload === "object") {
        const jsonStr = JSON.stringify(payload, null, 2);
        resolvedPdfUrl = `data:application/json;charset=utf-8,${encodeURIComponent(jsonStr)}`;
      }

      const providerMeta = extractProviderMeta(parsedJson);
      return res.json({
        success: true,
        data: {
          message: parsedJson?.message || "সার্ভার কপি তথ্য সফলভাবে পাওয়া গেছে!",
          nid: trimmedNid,
          dob: trimmedDob,
          pdfUrl: resolvedPdfUrl,
          documentUrl: resolvedPdfUrl,
          result: payload,
          ...(Object.keys(providerMeta).length ? { _providerMeta: providerMeta } : {})
        }
      });
    } catch (error: any) {
      console.error("Server Copy (NID Verify) API Error:", error?.message || error);
      return res.status(502).json({
        success: false,
        error: error?.message || "Failed to reach Server Copy API provider"
      });
    }
  });

  // NID to TIN Checker API
  app.post("/api/service/nid-to-tin", async (req, res) => {
    const { nid, dob, apiKey, apiUrl, isTokenBased, tokenUrl } = req.body || {};
    const trimmedNid = String(nid || "").trim();
    const trimmedDob = normalizeDobToYyyyMmDd(dob);

    if (!trimmedNid) {
      return res.status(400).json({ success: false, error: "এনআইডি (NID) নম্বর প্রয়োজন।" });
    }

    let resolvedApiKey = String(apiKey || process.env.NID_TO_TIN_API_KEY || "").trim();
    let resolvedApiUrl = String(apiUrl || process.env.NID_TO_TIN_API_URL || "").trim();
    let resolvedTokenBased = Boolean(isTokenBased);
    let resolvedTokenUrl = String(tokenUrl || "").trim();

    if (!resolvedApiKey || !resolvedApiUrl) {
      try {
        const settingsSnap = await getDoc(doc(db, "settings", "general"));
        if (settingsSnap.exists()) {
          const settingsData = settingsSnap.data() as any;
          if (!resolvedApiKey && settingsData?.nidToTinApiKey) {
            resolvedApiKey = String(settingsData.nidToTinApiKey).trim();
          }
          if (!resolvedApiUrl && settingsData?.nidToTinApiUrl) {
            resolvedApiUrl = String(settingsData.nidToTinApiUrl).trim();
          }
          if (!isTokenBased && settingsData?.isNidToTinTokenBased) {
            resolvedTokenBased = Boolean(settingsData.isNidToTinTokenBased);
          }
          if (!resolvedTokenUrl && settingsData?.nidToTinTokenUrl) {
            resolvedTokenUrl = String(settingsData.nidToTinTokenUrl).trim();
          }
        }
      } catch (err) {
        console.warn("NID to TIN Firestore settings fallback failed:", err);
      }
    }

    const rawEndpoint = resolvedApiUrl || "https://apiprotal.com/api/v1/nidtotinck";
    let targetUrl: URL;
    try {
      targetUrl = new URL(rawEndpoint);
    } catch {
      return res.status(400).json({ success: false, error: "Invalid NID to TIN Checker API Endpoint URL" });
    }

    let finalToken = sanitizeApiKeyValue(resolvedApiKey);
    if (!finalToken && !targetUrl.searchParams.has("key")) {
      return res.status(401).json({ success: false, error: "API Key সেট করা নেই। Admin Panel থেকে API Key দিয়ে সেভ করুন।" });
    }

    if (resolvedTokenBased && resolvedTokenUrl && finalToken) {
      const authTok = await getAccessToken("nid-to-tin", resolvedTokenUrl, finalToken);
      if (authTok) finalToken = authTok;
      else return res.status(401).json({ success: false, error: "Failed to obtain access token" });
    }

    if (!resolvedTokenBased && !targetUrl.searchParams.has("key") && finalToken) {
      targetUrl.searchParams.set("key", finalToken);
    }
    targetUrl.searchParams.set("nid", trimmedNid);
    if (trimmedDob) {
      targetUrl.searchParams.set("dob", trimmedDob);
    }

    try {
      const reqHeaders: Record<string, string> = { Accept: "application/json, application/pdf" };
      if (resolvedTokenBased) {
        reqHeaders["Authorization"] = `Bearer ${finalToken}`;
      } else if (finalToken) {
        reqHeaders["X-API-KEY"] = finalToken;
      }

      let apiRes = await axios.get(targetUrl.toString(), {
        headers: reqHeaders,
        responseType: "arraybuffer",
        timeout: 45000,
        validateStatus: () => true
      });

      if (apiRes.status === 405) {
        const postBody: Record<string, string> = { nid: trimmedNid };
        if (trimmedDob) postBody.dob = trimmedDob;
        apiRes = await axios.post(rawEndpoint, postBody, {
          headers: { ...reqHeaders, "Content-Type": "application/json" },
          responseType: "arraybuffer",
          timeout: 45000,
          validateStatus: () => true
        });
      } else if (apiRes.status === 400 || apiRes.status === 422) {
        const errText = Buffer.from(apiRes.data).toString("utf8").toLowerCase();
        const alias = ["nidNumber", "nid_no", "nid_number", "number"].find(
          (k) => errText.includes(k.toLowerCase()) && !targetUrl.searchParams.has(k)
        );
        if (alias) {
          targetUrl.searchParams.set(alias, trimmedNid);
          apiRes = await axios.get(targetUrl.toString(), {
            headers: reqHeaders,
            responseType: "arraybuffer",
            timeout: 45000,
            validateStatus: () => true
          });
        }
      }

      const buffer = Buffer.from(apiRes.data);
      const contentType = String(apiRes.headers["content-type"] || "").toLowerCase();
      const isPdfBinary = contentType.includes("application/pdf") || buffer.subarray(0, 5).toString("utf8") === "%PDF-";

      if (isPdfBinary) {
        let pdfResultUrl = "";
        if (process.env.VERCEL || buffer.length <= 750 * 1024) {
          pdfResultUrl = `data:application/pdf;base64,${buffer.toString("base64")}`;
        } else {
          const fileName = `nidtotin_${Date.now()}.pdf`;
          fs.writeFileSync(path.join(uploadsDir, fileName), buffer);
          pdfResultUrl = `/uploads/${fileName}`;
        }
        return res.json({
          success: true,
          data: {
            message: "NID থেকে TIN তথ্য সফলভাবে পাওয়া গেছে!",
            nid: trimmedNid,
            dob: trimmedDob || undefined,
            pdfUrl: pdfResultUrl,
            documentUrl: pdfResultUrl
          }
        });
      }

      const rawText = buffer.toString("utf8").trim();
      let parsedJson: any = null;
      try {
        parsedJson = JSON.parse(rawText);
      } catch {
        return res.status(apiRes.status >= 400 ? apiRes.status : 502).json({
          success: false,
          error: rawText.slice(0, 300) || `Unexpected response (${apiRes.status})`
        });
      }

      if (apiRes.status >= 400 || parsedJson?.status === "error" || parsedJson?.success === false) {
        return res.status(apiRes.status >= 400 ? apiRes.status : 400).json(
          buildSafeProviderErrorResponse(parsedJson, "NID to TIN Checker API returned an error")
        );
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
        } else if (
          trimmed.startsWith("data:application/pdf;base64,") ||
          trimmed.startsWith("data:application/octet-stream;base64,") ||
          trimmed.startsWith("JVBERi0")
        ) {
          const base64Data = trimmed.replace(/^data:application\/[^;]+;base64,/, "").replace(/\s+/g, "");
          if (process.env.VERCEL || base64Data.length <= 900 * 1024) {
            resolvedPdfUrl = `data:application/pdf;base64,${base64Data}`;
          } else {
            const fileName = `nidtotin_${Date.now()}.pdf`;
            fs.writeFileSync(path.join(uploadsDir, fileName), Buffer.from(base64Data, "base64"));
            resolvedPdfUrl = `/uploads/${fileName}`;
          }
        }
      }

      if (!resolvedPdfUrl && payload && typeof payload === "object") {
        const jsonStr = JSON.stringify(payload, null, 2);
        resolvedPdfUrl = `data:application/json;charset=utf-8,${encodeURIComponent(jsonStr)}`;
      }

      const extractedTin = String(
        payload?.tin ||
        payload?.TIN ||
        payload?.tinNumber ||
        payload?.tin_number ||
        payload?.tin_no ||
        parsedJson?.tin ||
        parsedJson?.TIN ||
        ""
      ).trim();

      const providerMeta = extractProviderMeta(parsedJson);
      return res.json({
        success: true,
        data: {
          message: parsedJson?.message || "NID থেকে TIN তথ্য সফলভাবে পাওয়া গেছে!",
          nid: trimmedNid,
          dob: trimmedDob || undefined,
          tin: extractedTin || undefined,
          pdfUrl: resolvedPdfUrl,
          documentUrl: resolvedPdfUrl,
          result: payload,
          ...(Object.keys(providerMeta).length ? { _providerMeta: providerMeta } : {})
        }
      });
    } catch (error: any) {
      console.error("NID to TIN Checker API Error:", error?.message || error);
      return res.status(502).json({
        success: false,
        error: error?.message || "Failed to reach NID to TIN Checker API provider"
      });
    }
  });

  // Nagad PIN Reset API
  app.post("/api/service/nagad-pin-reset", async (req, res) => {
    const { mobile, number, phone, apiKey, apiUrl, isTokenBased, tokenUrl } = req.body || {};
    const rawDigits = String(mobile || number || phone || "").replace(/[^0-9]/g, "");
    const cleanMobile = rawDigits.startsWith("8801") ? rawDigits.slice(2) : rawDigits;

    if (!/^01\d{9}$/.test(cleanMobile)) {
      return res.status(400).json({ success: false, error: "সঠিক ১১ ডিজিটের নগদ অ্যাকাউন্ট নম্বর দিন (যেমন: 01870000000)।" });
    }

    let resolvedApiKey = String(apiKey || process.env.NAGAD_PIN_RESET_API_KEY || "").trim();
    let resolvedApiUrl = String(apiUrl || process.env.NAGAD_PIN_RESET_API_URL || "").trim();
    let resolvedTokenBased = Boolean(isTokenBased);
    let resolvedTokenUrl = String(tokenUrl || "").trim();

    if (!resolvedApiKey || !resolvedApiUrl) {
      try {
        const settingsSnap = await getDoc(doc(db, "settings", "general"));
        if (settingsSnap.exists()) {
          const settingsData = settingsSnap.data() as any;
          if (!resolvedApiKey && settingsData?.nagadPinResetApiKey) {
            resolvedApiKey = String(settingsData.nagadPinResetApiKey).trim();
          }
          if (!resolvedApiUrl && settingsData?.nagadPinResetApiUrl) {
            resolvedApiUrl = String(settingsData.nagadPinResetApiUrl).trim();
          }
          if (!isTokenBased && settingsData?.isNagadPinResetTokenBased) {
            resolvedTokenBased = Boolean(settingsData.isNagadPinResetTokenBased);
          }
          if (!resolvedTokenUrl && settingsData?.nagadPinResetTokenUrl) {
            resolvedTokenUrl = String(settingsData.nagadPinResetTokenUrl).trim();
          }
        }
      } catch (err) {
        console.warn("Nagad PIN Reset Firestore settings fallback failed:", err);
      }
    }

    const rawEndpoint = resolvedApiUrl || "https://apiprotal.com/api/v1/nagadpinreset";
    let targetUrl: URL;
    try {
      targetUrl = new URL(rawEndpoint);
    } catch {
      return res.status(400).json({ success: false, error: "Invalid Nagad PIN Reset API Endpoint URL" });
    }

    let finalToken = sanitizeApiKeyValue(resolvedApiKey);
    if (!finalToken && !targetUrl.searchParams.has("key")) {
      return res.status(401).json({ success: false, error: "API Key সেট করা নেই। Admin Panel থেকে API Key দিয়ে সেভ করুন।" });
    }

    if (resolvedTokenBased && resolvedTokenUrl && finalToken) {
      const authTok = await getAccessToken("nagad-pin-reset", resolvedTokenUrl, finalToken);
      if (authTok) finalToken = authTok;
      else return res.status(401).json({ success: false, error: "Failed to obtain access token" });
    }

    if (!resolvedTokenBased && !targetUrl.searchParams.has("key") && finalToken) {
      targetUrl.searchParams.set("key", finalToken);
    }
    targetUrl.searchParams.set("number", cleanMobile);

    try {
      const reqHeaders: Record<string, string> = { Accept: "application/json, application/pdf" };
      if (resolvedTokenBased) {
        reqHeaders["Authorization"] = `Bearer ${finalToken}`;
      } else if (finalToken) {
        reqHeaders["X-API-KEY"] = finalToken;
      }

      let apiRes = await axios.get(targetUrl.toString(), {
        headers: reqHeaders,
        responseType: "arraybuffer",
        timeout: 45000,
        validateStatus: () => true
      });

      if (apiRes.status === 405) {
        apiRes = await axios.post(
          rawEndpoint,
          { number: cleanMobile, mobile: cleanMobile, phone: cleanMobile },
          {
            headers: { ...reqHeaders, "Content-Type": "application/json" },
            responseType: "arraybuffer",
            timeout: 45000,
            validateStatus: () => true
          }
        );
      } else if (apiRes.status === 400 || apiRes.status === 422) {
        const errText = Buffer.from(apiRes.data).toString("utf8").toLowerCase();
        const alias = ["mobile", "phone", "msisdn", "account", "nagad_number", "mobile_number"].find(
          (k) => errText.includes(k) && !targetUrl.searchParams.has(k)
        );
        if (alias) {
          targetUrl.searchParams.set(alias, cleanMobile);
          apiRes = await axios.get(targetUrl.toString(), {
            headers: reqHeaders,
            responseType: "arraybuffer",
            timeout: 45000,
            validateStatus: () => true
          });
        }
      }

      const buffer = Buffer.from(apiRes.data);
      const contentType = String(apiRes.headers["content-type"] || "").toLowerCase();
      const isPdfBinary = contentType.includes("application/pdf") || buffer.subarray(0, 5).toString("utf8") === "%PDF-";

      if (isPdfBinary) {
        let pdfResultUrl = "";
        if (process.env.VERCEL || buffer.length <= 750 * 1024) {
          pdfResultUrl = `data:application/pdf;base64,${buffer.toString("base64")}`;
        } else {
          const fileName = `nagadpin_${Date.now()}.pdf`;
          fs.writeFileSync(path.join(uploadsDir, fileName), buffer);
          pdfResultUrl = `/uploads/${fileName}`;
        }
        return res.json({
          success: true,
          data: {
            message: "নগদ পিন রিসেট রিকোয়েস্ট সফলভাবে সম্পন্ন হয়েছে!",
            mobile: cleanMobile,
            pdfUrl: pdfResultUrl,
            documentUrl: pdfResultUrl
          }
        });
      }

      const rawText = buffer.toString("utf8").trim();
      let parsedJson: any = null;
      try {
        parsedJson = JSON.parse(rawText);
      } catch {
        return res.status(apiRes.status >= 400 ? apiRes.status : 502).json({
          success: false,
          error: rawText.slice(0, 300) || `Unexpected response (${apiRes.status})`
        });
      }

      if (apiRes.status >= 400 || parsedJson?.status === "error" || parsedJson?.success === false) {
        return res.status(apiRes.status >= 400 ? apiRes.status : 400).json(
          buildSafeProviderErrorResponse(parsedJson, "Nagad PIN Reset API returned an error")
        );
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
        } else if (
          trimmed.startsWith("data:application/pdf;base64,") ||
          trimmed.startsWith("data:application/octet-stream;base64,") ||
          trimmed.startsWith("JVBERi0")
        ) {
          const base64Data = trimmed.replace(/^data:application\/[^;]+;base64,/, "").replace(/\s+/g, "");
          if (process.env.VERCEL || base64Data.length <= 900 * 1024) {
            resolvedPdfUrl = `data:application/pdf;base64,${base64Data}`;
          } else {
            const fileName = `nagadpin_${Date.now()}.pdf`;
            fs.writeFileSync(path.join(uploadsDir, fileName), Buffer.from(base64Data, "base64"));
            resolvedPdfUrl = `/uploads/${fileName}`;
          }
        }
      }

      if (!resolvedPdfUrl && payload && typeof payload === "object") {
        const jsonStr = JSON.stringify(payload, null, 2);
        resolvedPdfUrl = `data:application/json;charset=utf-8,${encodeURIComponent(jsonStr)}`;
      }

      const providerMeta = extractProviderMeta(parsedJson);
      return res.json({
        success: true,
        data: {
          message: parsedJson?.message || payload?.message || "নগদ পিন রিসেট রিকোয়েস্ট সফলভাবে সম্পন্ন হয়েছে!",
          mobile: cleanMobile,
          pdfUrl: resolvedPdfUrl,
          documentUrl: resolvedPdfUrl,
          result: payload,
          ...(Object.keys(providerMeta).length ? { _providerMeta: providerMeta } : {})
        }
      });
    } catch (error: any) {
      console.error("Nagad PIN Reset API Error:", error?.message || error);
      return res.status(502).json({
        success: false,
        error: error?.message || "Failed to reach Nagad PIN Reset API provider"
      });
    }
  });

  // Zero-Cost Provider Rate Monitor & Loss Protection Check
  app.post("/api/service/rate-check", async (req, res) => {
    try {
      const { providerCatalogUrl, providerApiUrl, providerApiKey } = req.body || {};
      const catalogUrlRaw = String(providerCatalogUrl || "https://apiprotal.com").trim() || "https://apiprotal.com";
      const safeCatalogUrl = isSafeExternalPhotoUrl(catalogUrlRaw);
      if (!safeCatalogUrl) {
        return res.status(400).json({ success: false, error: "Invalid or restricted provider catalog URL" });
      }

      const ratesByPath: Record<string, number> = {};
      const services: Array<{ slug: string; title: string; rate: number; source: "html_catalog" | "smm_services" }> = [];
      const warnings: string[] = [];

      try {
        const htmlRes = await axios.get(safeCatalogUrl.toString(), {
          headers: {
            "User-Agent": "Mozilla/5.0 (compatible; RateMonitor/1.0)",
            "Accept": "text/html,application/json"
          },
          timeout: 15000,
          validateStatus: () => true
        });
        if (htmlRes.status >= 200 && htmlRes.status < 300) {
          const text = typeof htmlRes.data === "string" ? htmlRes.data : JSON.stringify(htmlRes.data);
          if (typeof htmlRes.data === "object" && htmlRes.data !== null) {
            const list = Array.isArray(htmlRes.data) ? htmlRes.data : Array.isArray(htmlRes.data?.data) ? htmlRes.data.data : [];
            for (const item of list) {
              const rate = Number(item?.rate ?? item?.price ?? item?.cost);
              const slug = String(item?.slug || item?.endpoint || item?.service || "").trim().toLowerCase();
              const title = String(item?.name || item?.title || slug).trim();
              if (slug && Number.isFinite(rate)) {
                ratesByPath[slug] = rate;
                services.push({ slug, title, rate, source: "html_catalog" });
              }
            }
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
      }

      const smmUrlRaw = String(providerApiUrl || "").trim();
      const smmKey = String(providerApiKey || "").trim();
      const smmRatesById: Record<string, { name: string; rate: number }> = {};

      if (smmUrlRaw && smmKey) {
        const safeSmmUrl = isSafeExternalPhotoUrl(smmUrlRaw);
        if (safeSmmUrl) {
          try {
            const params = new URLSearchParams();
            params.append("key", smmKey);
            params.append("action", "services");
            const smmRes = await axios.post(safeSmmUrl.toString(), params, {
              headers: { "Content-Type": "application/x-www-form-urlencoded" },
              timeout: 15000,
              validateStatus: () => true
            });
            if (smmRes.status >= 200 && smmRes.status < 300 && smmRes.data) {
              const list = Array.isArray(smmRes.data) ? smmRes.data : Array.isArray(smmRes.data?.data) ? smmRes.data.data : [];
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
          }
        }
      }

      return res.json({
        success: true,
        checkedAt: new Date().toISOString(),
        catalogUrl: safeCatalogUrl.origin,
        ratesByPath,
        smmRatesById,
        services,
        warnings
      });
    } catch (error: any) {
      return res.status(500).json({
        success: false,
        error: error?.message || "Failed to check provider rates"
      });
    }
  });

  // NID Verification API
  app.post("/api/verify-nid", async (req, res) => {
    const { nid, dob, useMock, porichoyApiKey } = req.body;

    if (!nid || !dob) {
      return res.status(400).json({ success: false, error: "NID and Date of Birth (dob) are required" });
    }

    // --- APPROACH 1: MOCK API (For Testing) ---
    if (useMock) {
      console.log("Using Mock NID API for:", nid);
      // Simulate API delay
      await new Promise(resolve => setTimeout(resolve, 1500));

      // Return fake data if NID is 10 or 17 digits
      if (nid.length === 10 || nid.length === 17) {
        return res.json({
          success: true,
          data: {
            nidNumber: nid,
            pin: "1990" + nid.substring(0, 6) + "XXXX",
            nameEn: "John Doe",
            nameBn: "জন ডোয়",
            fatherName: "Richard Doe",
            motherName: "Jane Doe",
            dob: dob,
            bloodGroup: "O+",
            address: "House 12, Road 5, Block C, Banani, Dhaka",
            photoUrl: "https://api.dicebear.com/7.x/avataaars/svg?seed=" + nid // Fake photo
          }
        });
      } else {
        return res.status(404).json({ success: false, error: "NID not found in mock database" });
      }
    }

    // --- APPROACH 2: REAL API INTEGRATION (e.g., Porichoy API) ---
    try {
      const API_KEY = porichoyApiKey || process.env.PORCHOY_API_KEY; // Use provided key or fallback to env
      
      if (!API_KEY) {
        return res.status(500).json({ 
          success: false, 
          error: "Real API key is not configured in Admin Settings. Please use useMock=true for testing." 
        });
      }

      // Using the exact payload structure provided for Porichoy Autofill API
      const response = await axios.post(
        "https://api.porichoybd.com/sandbox-api/v2/verifications/autofill", 
        {
          nidNumber: nid,
          dateOfBirth: dob, // Format usually YYYY-MM-DD
          englishTranslation: true
        },
        {
          headers: {
            "x-api-key": API_KEY,
            "Content-Type": "application/json"
          }
        }
      );

      // Return the real data
      return res.json({
        success: true,
        data: response.data
      });

    } catch (error: any) {
      console.error("Real NID API Error:", error.response?.data || error.message);
      return res.status(500).json({ 
        success: false, 
        error: error.response?.data?.message || "Failed to verify NID with real API" 
      });
    }
  });

  // Image Upload API Demo (enkimaa.com)
  app.post("/api/upload-image", upload.single("image"), async (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ success: false, error: "No image file provided" });
      }

      console.log("Received image upload request. File size:", req.file.size);

      const useMock = req.body.useMock === 'true';
      const enkimaaApiKey = req.body.enkimaaApiKey;

      if (useMock) {
        console.log("Using Mock Image Upload API");
        await new Promise(resolve => setTimeout(resolve, 1500));
        return res.json({
          success: true,
          status: 200,
          data: {
            message: "Mock upload successful",
            fileName: req.file.originalname,
            fileSize: req.file.size,
            mockUrl: "https://mock-image-server.com/uploads/" + Date.now() + ".jpg"
          }
        });
      }

      // Create a FormData object to send to the external API
      const formData = new FormData();
      
      // The exact field name depends on the target API. 'ImageFile' or 'file' or 'image'
      // We use 'file' as a common default, but if enkimaa expects 'ImageFile', change it here.
      formData.append("file", req.file.buffer, {
        filename: req.file.originalname || "upload.jpg",
        contentType: req.file.mimetype || "image/jpeg",
      });

      const headers: any = { ...formData.getHeaders() };
      const API_KEY = enkimaaApiKey || process.env.ENKIMAA_API_KEY;
      if (API_KEY) {
        headers["Authorization"] = `Bearer ${API_KEY}`;
      }

      // Vercel-ready safe pattern: Backend calls the external API
      const response = await axios.post(
        "https://nid.enkimaa.com/API/upload/ImageFile",
        formData,
        {
          headers: headers,
          // Don't throw on error status codes so we can inspect the response
          validateStatus: () => true,
        }
      );

      console.log("External API Response Status:", response.status);
      
      // Try to parse response as JSON, fallback to text
      let responseData = response.data;
      if (typeof responseData === 'string') {
        try {
          responseData = JSON.parse(responseData);
        } catch (e) {
          // Keep as string if not valid JSON
        }
      }

      return res.status(response.status).json({
        success: response.status >= 200 && response.status < 300,
        status: response.status,
        data: responseData
      });

    } catch (error: any) {
      console.error("Image Upload API Error:", error.message);
      
      let errorMessage = error.message || "Failed to upload image to external API";
      if (error.code === 'ENOTFOUND') {
        errorMessage = `The domain ${error.hostname} could not be found. The external API is offline, blocked, or no longer exists.`;
      }

      return res.status(500).json({
        success: false,
        error: errorMessage,
        code: error.code
      });
    }
  });

  // API Reselling Forwarding
  app.post("/api/reseller/forward", async (req, res) => {
    const { providerUrl, apiKey, orderData } = req.body;
    
    if (!providerUrl || !apiKey || !orderData) {
      return res.status(400).json({ success: false, error: "Missing required parameters" });
    }

    try {
      console.log(`Forwarding order to ${providerUrl} with serviceId: ${orderData.providerServiceId}`);
      
      console.log('Forwarding order to:', providerUrl, 'with serviceId:', orderData.providerServiceId, 'API Key:', apiKey.substring(0, 5) + '***');
      
      const params = new URLSearchParams();
      params.append('key', apiKey);
      params.append('action', 'add');
      params.append('service', orderData.providerServiceId || '');
      params.append('link', orderData.data || '');
      params.append('quantity', '1');

      const response = await axios.post(providerUrl, params, {
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded'
        }
      });

      console.log('API Provider Response:', response.data);

      if (response.data.error) {
        return res.json({ success: false, error: response.data.error });
      }

      res.json({ success: true, data: response.data });
    } catch (error: any) {
      console.error("API Reselling Error Details:", error.response?.data || error.message);
      res.status(200).json({ 
        success: false, 
        error: error.response?.data || error.message || "Failed to forward order to provider" 
      });
    }
  });

  // Local Disk File Upload Route (Supports up to 300MB: PDF, Images, Word, Excel, ZIP, etc.)
  app.post("/api/upload", (req, res) => {
    uploadToDisk.single('file')(req, res, (err) => {
      if (err) {
        console.error("[Upload API] Multer error:", err);
        return res.status(400).json({ 
          success: false, 
          error: `ফাইল আপলোড ত্রুটি: ${err.message || 'Invalid upload'}` 
        });
      }

      if (!req.file) {
        return res.status(400).json({ success: false, error: "কোন ফাইল পাওয়া যায়নি" });
      }

      const fileUrl = `/uploads/${req.file.filename}`;
      console.log(`[Upload API] Saved file: ${fileUrl} (${(req.file.size / (1024 * 1024)).toFixed(2)} MB)`);
      
      return res.json({ 
        success: true, 
        url: fileUrl, 
        filename: req.file.originalname, 
        size: req.file.size,
        mimetype: req.file.mimetype 
      });
    });
  });

  // Base64 direct upload route (Fallback for environments where multipart proxying has issues)
  app.post("/api/upload-base64", (req, res) => {
    try {
      const { base64, filename } = req.body;
      if (!base64 || typeof base64 !== 'string') {
        return res.status(400).json({ success: false, error: "base64 ডেটা পাওয়া যায়নি" });
      }

      // Extract format and data
      const matches = base64.match(/^data:([A-Za-z-+\/]+);base64,(.+)$/);
      let buffer: Buffer;
      let ext = '.png';
      
      if (matches && matches.length === 3) {
        const mime = matches[1];
        buffer = Buffer.from(matches[2], 'base64');
        if (mime.includes('pdf')) ext = '.pdf';
        else if (mime.includes('jpeg') || mime.includes('jpg')) ext = '.jpg';
        else if (mime.includes('png')) ext = '.png';
        else if (mime.includes('webp')) ext = '.webp';
        else if (mime.includes('word') || mime.includes('docx')) ext = '.docx';
        else if (mime.includes('excel') || mime.includes('xlsx')) ext = '.xlsx';
        else if (mime.includes('zip')) ext = '.zip';
        else ext = '.' + (mime.split('/')[1] || 'bin');
      } else {
        buffer = Buffer.from(base64, 'base64');
      }

      const originalName = filename ? path.basename(filename) : `file_${Date.now()}${ext}`;
      const safeBase = originalName.replace(/[^a-zA-Z0-9_\u0980-\u09FF.-]/g, '_');
      const savedFileName = `${Date.now()}_${safeBase}`;
      const filePath = path.join(uploadsDir, savedFileName);

      fs.writeFileSync(filePath, buffer);
      const fileUrl = `/uploads/${savedFileName}`;
      console.log(`[Upload API] Saved base64 file to disk: ${fileUrl} (${(buffer.length / (1024 * 1024)).toFixed(2)} MB)`);

      return res.json({
        success: true,
        url: fileUrl,
        filename: originalName,
        size: buffer.length
      });
    } catch (error: any) {
      console.error("[Upload Base64] Error:", error);
      res.status(500).json({ success: false, error: error.message || "Failed to save base64 file" });
    }
  });

  // Reseller API - Place Order
  app.post("/api/v1/order", async (req, res) => {
    const apiKey = req.headers['x-api-key'];
    const { serviceId, data } = req.body;

    if (!apiKey) return res.status(401).json({ success: false, error: "API Key is required" });
    if (!serviceId || !data) return res.status(400).json({ success: false, error: "serviceId and data are required" });

    try {
      // Find user by API Key
      const usersRef = collection(db, 'users');
      const q = query(usersRef, where('apiKey', '==', apiKey));
      const querySnapshot = await getDocs(q);

      if (querySnapshot.empty) {
        return res.status(401).json({ success: false, error: "Invalid API Key" });
      }

      const userDoc = querySnapshot.docs[0];
      const userProfile = userDoc.data();

      if (userProfile.isBlocked) {
        return res.status(403).json({ success: false, error: "User is blocked" });
      }

      if (userProfile.isApiEnabled === false) {
        return res.status(403).json({ success: false, error: "API access is disabled for this user" });
      }

      // Find service
      const productRef = doc(db, 'products', serviceId.toString());
      const productSnap = await getDoc(productRef);

      if (!productSnap.exists()) {
        return res.status(404).json({ success: false, error: "Service not found" });
      }

      const product = productSnap.data();
      
      // Calculate price
      const price = product.price;

      if (userProfile.balance < price) {
        return res.status(400).json({ success: false, error: "Insufficient balance" });
      }

      // Place order
      const newOrder = {
        uid: userProfile.uid,
        userEmail: userProfile.email,
        serviceId: product.id,
        serviceTitle: product.titleBn,
        status: 'pending',
        data: data,
        price: price,
        createdAt: serverTimestamp()
      };

      const orderRef = await addDoc(collection(db, 'orders'), newOrder);

      // Deduct balance
      await updateDoc(userDoc.ref, {
        balance: userProfile.balance - price
      });

      res.json({ 
        success: true, 
        orderId: orderRef.id,
        message: "Order placed successfully" 
      });

    } catch (error: any) {
      console.error("Reseller API Error:", error.message);
      res.status(500).json({ success: false, error: "Internal server error" });
    }
  });

  // Reseller API - Check Balance
  app.get("/api/v1/balance", async (req, res) => {
    const apiKey = req.headers['x-api-key'];

    if (!apiKey) return res.status(401).json({ success: false, error: "API Key is required" });

    try {
      const usersRef = collection(db, 'users');
      const q = query(usersRef, where('apiKey', '==', apiKey));
      const querySnapshot = await getDocs(q);

      if (querySnapshot.empty) {
        return res.status(401).json({ success: false, error: "Invalid API Key" });
      }

      const userProfile = querySnapshot.docs[0].data();

      if (userProfile.isBlocked) {
        return res.status(403).json({ success: false, error: "User is blocked" });
      }

      if (userProfile.isApiEnabled === false) {
        return res.status(403).json({ success: false, error: "API access is disabled for this user" });
      }

      res.json({ 
        success: true, 
        balance: userProfile.balance,
        currency: "BDT"
      });
    } catch (error: any) {
      res.status(500).json({ success: false, error: "Internal server error" });
    }
  });

  // Never fall through to SPA HTML on unknown /api/* routes
  app.all("/api/*", (_req, res) => {
    res.status(404).json({ success: false, error: "API endpoint not found" });
  });

  // Never fall through to SPA HTML on unknown /api/* routes
  app.all("/api/*", (_req, res) => {
    res.status(404).json({ success: false, error: "API endpoint not found" });
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production" && !process.env.VERCEL) {
    const vitePkg = "vite";
    const { createServer: createViteServer } = await import(/* @vite-ignore */ vitePkg);
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else if (!process.env.VERCEL) {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  cachedApp = app;
  return app;
}

async function startServer() {
  const app = await getApp();
  const PORT = process.env.PORT ? parseInt(process.env.PORT) : 3000;
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

if (!process.env.VERCEL) {
  startServer();
}
