// GET /api/verify?t=<token> - checks the link from the registration confirmation email.
import { json } from "../lib/anthropic.js";
import { readToken } from "../lib/confirm.js";

export async function GET(req: Request): Promise<Response> {
  const r = readToken(new URL(req.url).searchParams.get("t") ?? "");
  return "email" in r ? json({ ok: true, email: r.email }) : json({ ok: false, error: r.error }, 400);
}
