// GET /api/auth/google-callback - Google sends the visitor back here after sign-in. Swaps the
// one-time code for the account's verified name and email, then signs them in to their Buldee
// account (created on first sign-in) and returns them to the page.
import { googleConfig, redirectUri, readCookie, back, STATE_COOKIE } from "../../lib/google.js";
import { dbUrl, googleAccount, makeSession, normEmail } from "../../lib/accounts.js";

export async function GET(req: Request): Promise<Response> {
  const cfg = googleConfig();
  if (!cfg) return back(req, "google_not_configured");
  const q = new URL(req.url).searchParams;
  if (q.get("error")) return back(req, "google_cancelled");
  const code = q.get("code") ?? "", state = q.get("state") ?? "";
  if (!code || !state || state !== readCookie(req, STATE_COOKIE)) return back(req, "google_state");

  const tr = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code, client_id: cfg.id, client_secret: cfg.secret, redirect_uri: redirectUri(req), grant_type: "authorization_code" }),
  });
  const tok = (await tr.json().catch(() => ({}))) as { id_token?: string };
  if (!tr.ok || !tok.id_token) { console.error("google token exchange failed", tr.status); return back(req, "google_failed"); }

  // The ID token came straight from Google's token endpoint over TLS, so its claims can be read without re-verifying the signature.
  let c: { aud?: string; iss?: string; email?: string; email_verified?: boolean; name?: string; given_name?: string; family_name?: string; picture?: string };
  try { c = JSON.parse(Buffer.from(tok.id_token.split(".")[1], "base64url").toString("utf8")); } catch { return back(req, "google_failed"); }
  if (c.aud !== cfg.id || !/^(https:\/\/)?accounts\.google\.com$/.test(c.iss ?? "") || !c.email) return back(req, "google_failed");
  if (!c.email_verified) return back(req, "google_unverified");

  const email = normEmail(c.email);
  const user = { via: "Google", name: c.name || email, first: c.given_name || "", last: c.family_name || "", email, verified: true, picture: c.picture ?? null };
  // With the accounts database on, sign in to the server account (same one as email login for this address).
  let token = "";
  if (dbUrl()) {
    try { await googleAccount(email, { first: c.given_name, last: c.family_name, name: c.name, picture: c.picture ?? null }); token = makeSession(email); }
    catch (e) { console.error("google account save failed", e); }
  }
  const js = (v: unknown) => JSON.stringify(v).replace(/</g, "\\u003c");
  const html = `<!doctype html><meta charset="utf-8"><title>Signing in…</title><script>try{${token ? `localStorage.setItem("buldee-session",${js(token)});` : ""}localStorage.setItem("buldee-user",JSON.stringify(${js(user)}));}catch(e){}location.replace("/#signed-in");</script>`;
  return new Response(html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "set-cookie": `${STATE_COOKIE}=; Path=/api/auth; Max-Age=0; HttpOnly; Secure; SameSite=Lax`,
    },
  });
}
