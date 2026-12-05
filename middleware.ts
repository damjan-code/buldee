// Private-testing gate: until Buldee opens to the public, every page and API
// call needs the site username and password. Defaults: username "admin" and
// the password whose SHA-256 is DEFAULT_PASS_SHA256 (the repo is public, so only
// the hash is kept here). SITE_USERNAME / SITE_PASSWORD in Vercel override them;
// SITE_GATE=off turns the gate off.
//
// POST /site-login checks the form and sets a cookie (30 days);
// GET /site-logout clears it.

export const config = { matcher: "/:path*" };

const COOKIE = "buldee_site";
const DEFAULT_USER = "admin";
const DEFAULT_PASS_SHA256 = "ecac2381e2775fdcc29481facf93ab5d129d66dbf98bd491b1e8a6669d736465";
const enc = new TextEncoder();

async function sha256hex(s: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s)));
  return Array.from(d, b => b.toString(16).padStart(2, "0")).join("");
}

// Cookie value: HMAC keyed with the password hash, so changing the password logs everyone out.
async function token(user: string, passHash: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(passHash), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode("buldee-site:" + user)));
  let s = "";
  for (const b of sig) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

function cookie(req: Request, name: string): string {
  const m = (req.headers.get("cookie") || "").match(new RegExp("(?:^|;\\s*)" + name + "=([^;]*)"));
  return m ? decodeURIComponent(m[1]) : "";
}

function safeNext(v: string | null): string {
  return v && v.startsWith("/") && !v.startsWith("//") ? v : "/";
}

function esc(s: string): string {
  return s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);
}

function page(next: string, error: boolean, status = 401): Response {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Buldee</title><meta name="robots" content="noindex">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wght@800&family=IBM+Plex+Sans:wght@400;600&display=swap">
<style>
:root{--bg:#f3f5f8;--surface:#fff;--ink:#152234;--muted:#5b6778;--line:#d9dfe7;--navy:#1f477b;--navy-ink:#fff;--amber:#c77d14;--err:#b42318}
@media (prefers-color-scheme:dark){:root{--bg:#0f151d;--surface:#17202b;--ink:#e6ebf2;--muted:#9aa6b6;--line:#2a3644;--navy:#7fa8e0;--navy-ink:#0f151d;--amber:#e8a346;--err:#f97066}}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:16px;background:var(--bg);color:var(--ink);font:15px/1.5 "IBM Plex Sans",system-ui,sans-serif}
main{width:100%;max-width:400px;text-align:center}
h1{font:800 clamp(56px,14vw,88px)/1 "Archivo",system-ui,sans-serif;letter-spacing:-.03em;margin:0 0 8px}
h1 i{font-style:normal;color:var(--amber)}
p.sub{color:var(--muted);margin:0 0 24px}
form{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:22px;display:grid;gap:12px;text-align:left}
label{font-size:14px;color:var(--muted)}
input{font:inherit;width:100%;border:1px solid var(--line);border-radius:6px;padding:9px 11px;background:var(--surface);color:var(--ink);margin-top:4px}
input:focus-visible,button:focus-visible{outline:2px solid var(--navy);outline-offset:2px}
button{font:inherit;font-weight:600;padding:10px;border-radius:999px;border:1px solid var(--navy);background:var(--navy);color:var(--navy-ink);cursor:pointer;margin-top:4px}
.err{color:var(--err);font-size:14px;margin:0}
</style></head><body><main>
<h1>Buld<i>ee</i></h1>
<p class="sub">Buldee is in private testing. Please log in.</p>
<form method="post" action="/site-login">
<input type="hidden" name="next" value="${esc(next)}">
<label>Username<input name="username" autocomplete="username" required autofocus></label>
<label>Password<input name="password" type="password" autocomplete="current-password" required></label>
${error ? '<p class="err" role="alert">That username or password is not right.</p>' : ""}
<button>Log in</button>
</form>
</main></body></html>`;
  return new Response(html, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}

export default async function middleware(req: Request): Promise<Response | undefined> {
  if ((process.env.SITE_GATE || "").toLowerCase() === "off") return undefined;
  const user = process.env.SITE_USERNAME || DEFAULT_USER;
  const passHash = process.env.SITE_PASSWORD ? await sha256hex(process.env.SITE_PASSWORD) : DEFAULT_PASS_SHA256;

  const url = new URL(req.url);
  const good = await token(user, passHash);

  if (url.pathname === "/site-logout") {
    return new Response(null, { status: 303, headers: { location: "/", "set-cookie": `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax` } });
  }

  if (url.pathname === "/site-login" && req.method === "POST") {
    const f = await req.formData().catch(() => null);
    const u = String(f?.get("username") ?? "").trim();
    const p = String(f?.get("password") ?? "");
    const next = safeNext(String(f?.get("next") ?? "/"));
    if (u && p && same(u, user) && same(await sha256hex(p), passHash)) {
      return new Response(null, { status: 303, headers: { location: next, "set-cookie": `${COOKIE}=${good}; Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=Lax` } });
    }
    return page(next, true);
  }

  if (same(cookie(req, COOKIE), good)) return undefined; // signed in: carry on

  // App files the phone fetches on its own, without the login cookie (install icon, offline page).
  if (/^\/(manifest\.webmanifest|sw\.js|offline\.html|app-bridge\.js|icons\/[\w.-]+\.png)$/.test(url.pathname)) return undefined;

  if (url.pathname.startsWith("/api/")) {
    return new Response(JSON.stringify({ error: "site_locked" }), { status: 401, headers: { "content-type": "application/json" } });
  }
  return page(url.pathname + url.search, false);
}
