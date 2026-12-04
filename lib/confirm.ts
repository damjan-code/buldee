// Signed, expiring confirmation tokens for registration emails (no database needed).
import { createHmac, timingSafeEqual } from "node:crypto";

const secret = () => {
  const s = process.env.BULDEE_EMAIL_SECRET || process.env.RESEND_API_KEY;
  return s ? "buldee-confirm:" + s : "";
};
const b64 = (b: Buffer | string) => Buffer.from(b).toString("base64url");
const sig = (data: string) => b64(createHmac("sha256", secret()).update(data).digest());

// reset: a "Forgot user name or password?" login link (no welcome email when it's used).
export function makeToken(email: string, days = 3, first = "", reset = false): string {
  const data = b64(JSON.stringify({ e: email, x: Date.now() + days * 864e5, ...(first ? { f: first } : {}), ...(reset ? { r: 1 } : {}) }));
  return `${data}.${sig(data)}`;
}

export function readToken(token: string): { email: string; first: string; reset: boolean } | { error: "invalid" | "expired" } {
  const [data, s] = (token || "").split(".");
  if (!data || !s || !secret()) return { error: "invalid" };
  const want = Buffer.from(sig(data)), got = Buffer.from(s);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return { error: "invalid" };
  try {
    const { e, x, f, r } = JSON.parse(Buffer.from(data, "base64url").toString());
    if (typeof e !== "string" || typeof x !== "number") return { error: "invalid" };
    if (Date.now() > x) return { error: "expired" };
    return { email: e, first: typeof f === "string" ? f : "", reset: r === 1 };
  } catch { return { error: "invalid" }; }
}
