// GET /api/auth/google - sends the visitor to Google's own sign-in page, where they
// enter their Gmail address and password. Google returns them to /api/auth/google-callback.
import { randomBytes } from "node:crypto";
import { googleConfig, redirectUri, back, STATE_COOKIE } from "../../lib/google.js";

export async function GET(req: Request): Promise<Response> {
  const cfg = googleConfig();
  if (!cfg) return back(req, "google_not_configured");
  const state = randomBytes(24).toString("base64url");
  const u = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  u.search = new URLSearchParams({
    client_id: cfg.id,
    redirect_uri: redirectUri(req),
    response_type: "code",
    scope: "openid email profile",
    state,
    prompt: "select_account",
  }).toString();
  return new Response(null, {
    status: 302,
    headers: {
      location: u.toString(),
      "cache-control": "no-store",
      "set-cookie": `${STATE_COOKIE}=${state}; Path=/api/auth; Max-Age=600; HttpOnly; Secure; SameSite=Lax`,
    },
  });
}
