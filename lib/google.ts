// Google sign-in (OAuth 2.0 authorization code flow). Needs GOOGLE_CLIENT_ID and
// GOOGLE_CLIENT_SECRET in Vercel, from a Google Cloud "OAuth client ID" (Web application)
// whose authorized redirect URI is <site>/api/auth/google-callback.
export const STATE_COOKIE = "buldee_g_state";

export function googleConfig() {
  const id = process.env.GOOGLE_CLIENT_ID ?? "";
  const secret = process.env.GOOGLE_CLIENT_SECRET ?? "";
  return id && secret ? { id, secret } : null;
}

export function redirectUri(req: Request): string {
  const site = process.env.BULDEE_SITE_URL || new URL(req.url).origin;
  return site.replace(/\/$/, "") + "/api/auth/google-callback";
}

export function readCookie(req: Request, name: string): string {
  for (const part of (req.headers.get("cookie") ?? "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return "";
}

export function back(req: Request, error: string): Response {
  return new Response(null, { status: 302, headers: { location: new URL("/#signin-error=" + error, req.url).toString(), "cache-control": "no-store" } });
}
