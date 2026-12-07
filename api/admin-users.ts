// GET /api/admin-users - the list of registered Buldee accounts for buldee.ai/admin.
// Locked behind BULDEE_ACCESS_CODE (sent as x-buldee-code), like /api/setup, and refuses to
// answer when that code isn't set. Passwords, logos and company templates are never sent.
import { timingSafeEqual } from "node:crypto";
import { json } from "../lib/anthropic.js";
import { dbUrl, sql } from "../lib/accounts.js";

function codeOk(given: string, want: string): boolean {
  const a = Buffer.from(given), b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}
const str = (v: unknown) => (typeof v === "string" ? v.slice(0, 300) : "");

type Proj = Record<string, unknown>;
const run = (p: Proj) => ({
  job: str(p.job),
  date: str(p.uploadedAt) || str(p.date),
  tools: Array.isArray(p.tools) ? p.tools.filter((t) => typeof t === "string").slice(0, 10) : [],
  status: p.sample ? "sample" : str(p.status) || (p.live ? "running" : "done"),
  free: !!p.free,
});

export async function GET(req: Request): Promise<Response> {
  const want = process.env.BULDEE_ACCESS_CODE ?? "";
  if (!want) return json({ error: "no_access_code" }, 403);
  if (!codeOk(req.headers.get("x-buldee-code") ?? "", want)) return json({ error: "access_code" }, 401);
  if (!dbUrl()) return json({ error: "not_configured" }, 503);

  const { q, ready } = sql(); await ready;
  const rows = await q`SELECT email, verified, (pass_hash IS NOT NULL) AS has_password, profile - 'picture' - 'logo' AS profile,
                              projects, created_at, updated_at
                       FROM buldee_accounts ORDER BY created_at DESC`;
  const users = rows.map((r) => {
    const p = (r.profile || {}) as Record<string, unknown>;
    const projects = (Array.isArray(r.projects) ? r.projects : []) as Proj[];
    const runs = projects.filter((x) => x && typeof x === "object" && !x.sample).map(run);
    return {
      email: r.email as string,
      name: [str(p.first), str(p.last)].filter(Boolean).join(" ") || str(p.name),
      company: str(p.company),
      role: str(p.role),
      industry: str(p.industry),
      phone: str(p.phone),
      signIn: r.has_password ? "Email" : "Google / email link",
      verified: !!r.verified,
      createdAt: r.created_at,
      lastActive: r.updated_at,
      runCount: runs.length,
      freeRuns: runs.filter((x) => x.free).length,
      runs,
    };
  });
  return json({ ok: true, count: users.length, users });
}
