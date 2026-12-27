// POST /api/register - sends the registration confirmation email with a link the person must click
// before their login works (see api/verify.ts).
// Body: { email, first?, company?, reset? } (reset: true sends a login link instead, for "Forgot user name or password?"). Uses Resend (https://resend.com):
// RESEND_API_KEY and BULDEE_EMAIL_FROM (e.g. "Buldee <hello@buldee.ai>", on a domain verified in Resend).
import { json } from "../lib/anthropic.js";
import { homePath, modeOf } from "../lib/live.js";
import { makeToken } from "../lib/confirm.js";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const clip = (s: unknown, n: number) => (typeof s === "string" ? s.replace(/[\r\n\t]+/g, " ").trim().slice(0, n) : "");

// Light guard against using this endpoint to spam: a few sends per address and per IP per instance.
const seen = new Map<string, { n: number; t: number }>();
function limited(key: string, max: number): boolean {
  const now = Date.now(), hit = seen.get(key);
  if (!hit || now - hit.t > 3600_000) { seen.set(key, { n: 1, t: now }); return false; }
  hit.n++; return hit.n > max;
}

export async function POST(req: Request): Promise<Response> {
  const key = process.env.RESEND_API_KEY, from = process.env.BULDEE_EMAIL_FROM;
  if (!key || !from) return json({ sent: false, error: "not_configured" }, 503);

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const email = clip(body.email, 200).toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ sent: false, error: "bad_email" }, 400);
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "?";
  if (limited("e:" + email, 2) || limited("i:" + ip, 5)) return json({ sent: false, error: "rate_limited" }, 429);

  const first = esc(clip(body.first, 40)), company = esc(clip(body.company, 80));
  const site = process.env.BULDEE_SITE_URL ?? "https://buldee.ai", home = site + homePath(modeOf(req));
  if (body.reset === true) {
    const rlink = `${home}?confirm=${encodeURIComponent(makeToken(email, 3, "", true))}`;
    return send(key, from, email, "Your Buldee login link", resetHtml(rlink), resetText(rlink));
  }
  const link = `${home}?confirm=${encodeURIComponent(makeToken(email, 3, clip(body.first, 40)))}`;
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;color:#13203a;max-width:560px">
<p style="font-size:28px;font-weight:800;margin:0 0 16px">Buld<span style="color:#c97a12">ee</span></p>
<p>Hi${first ? " " + first : ""},</p>
<p>Thanks for registering${company ? " " + company : ""} at Buldee. Please confirm your email address to activate your account. Your login works once you've confirmed.</p>
<p><a href="${link}" style="display:inline-block;background:#1f4e9e;color:#fff;padding:10px 18px;border-radius:999px;text-decoration:none;font-weight:600">Confirm my email</a></p>
<p style="color:#5b6678;font-size:13px">The link works for 3 days. After that, register again to get a new one.</p>
<p style="color:#5b6678;font-size:13px">If you didn't register at Buldee, you can ignore this email.</p>
</div>`;
  const text = `Hi${first ? " " + clip(body.first, 40) : ""},\n\nThanks for registering at Buldee${company ? " (" + clip(body.company, 80) + ")" : ""}. Please confirm your email address to activate your account. Your login works once you've confirmed.\n\nConfirm my email: ${link}\n\nThe link works for 3 days.\n\nIf you didn't register at Buldee, you can ignore this email.`;

  return send(key, from, email, "Confirm your email to activate your Buldee account", html, text);
}

// "Forgot user name or password?" (body.reset): same signed link, which logs the person in when clicked.
const resetHtml = (link: string) => `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;color:#13203a;max-width:560px">
<p style="font-size:28px;font-weight:800;margin:0 0 16px">Buld<span style="color:#c97a12">ee</span></p>
<p>Hi,</p>
<p>Someone asked for a login link for this email address at Buldee. Your user name is this email address. Click below to log in.</p>
<p><a href="${link}" style="display:inline-block;background:#1f4e9e;color:#fff;padding:10px 18px;border-radius:999px;text-decoration:none;font-weight:600">Log in to Buldee</a></p>
<p style="color:#5b6678;font-size:13px">The link works for 3 days. If you didn't ask for it, you can ignore this email.</p>
</div>`;
const resetText = (link: string) => `Hi,\n\nSomeone asked for a login link for this email address at Buldee. Your user name is this email address.\n\nLog in to Buldee: ${link}\n\nThe link works for 3 days. If you didn't ask for it, you can ignore this email.`;

async function send(key: string, from: string, to: string, subject: string, html: string, text: string): Promise<Response> {
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({ from, to: [to], subject, html, text }),
  });
  if (!r.ok) return json({ sent: false, error: "send_failed" }, 502);
  return json({ sent: true });
}
