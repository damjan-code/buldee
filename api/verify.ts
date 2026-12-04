// GET /api/verify?t=<token> - checks the link from the registration confirmation email.
// On the first good check it also sends the welcome email (lib/welcome.ts).
import { json } from "../lib/anthropic.js";
import { readToken } from "../lib/confirm.js";
import { sendWelcome } from "../lib/welcome.js";

// One welcome per confirmation link per instance (no database), so reloading the link doesn't resend it.
const welcomed = new Set<string>();

export async function GET(req: Request): Promise<Response> {
  const t = new URL(req.url).searchParams.get("t") ?? "";
  const r = readToken(t);
  if (!("email" in r)) return json({ ok: false, error: r.error }, 400);
  let welcome = false;
  if (!r.reset && !welcomed.has(t)) {
    welcomed.add(t);
    welcome = await sendWelcome(r.email, r.first).catch(() => false);
  }
  return json({ ok: true, email: r.email, welcome });
}
