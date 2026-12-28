// GET /api/admin-users - the list of registered Buldee accounts, and every job they ran
// (from each account's My projects), for buldee.ai/admin.
// Locked behind BULDEE_ACCESS_CODE (sent as x-buldee-code), like /api/setup, and refuses to
// answer when that code isn't set. Passwords, logos and company templates are never sent.
import { timingSafeEqual } from "node:crypto";
import { client, json } from "../lib/anthropic.js";
import { dbUrl, sql } from "../lib/accounts.js";
import { type Money, costBasis, runMoney } from "../lib/profit.js";

function codeOk(given: string, want: string): boolean {
  const a = Buffer.from(given), b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}
const str = (v: unknown) => (typeof v === "string" ? v.slice(0, 300) : "");

type Proj = Record<string, unknown>;
// What each run cost and was paid, by run id. It comes from the runs themselves: customers' own project
// lists don't carry the costs (see publicBill in lib/billing.ts) and are saved by their browser.
const MAX_SESSIONS = 2000;
async function runMoneyById(): Promise<{ money: Map<string, Money>; complete: boolean }> {
  const money = new Map<string, Money>();
  try {
    let n = 0;
    for await (const s of client.beta.sessions.list({ limit: 100, include_archived: true })) {
      money.set(s.id, runMoney(s));
      if (++n >= MAX_SESSIONS) return { money, complete: false };
    }
    return { money, complete: true };
  } catch (e) {
    console.error("admin: reading run costs failed", e);
    return { money, complete: false };
  }
}
const run = (p: Proj, money: Map<string, Money>) => {
  const files = (Array.isArray(p.files) ? p.files : []) as Record<string, unknown>[];
  return {
  job: str(p.job),
  runId: /^sesn_[A-Za-z0-9]+$/.test(str(p.runId)) ? str(p.runId) : "",
  date: str(p.uploadedAt) || str(p.date),
  tools: Array.isArray(p.tools) ? p.tools.filter((t) => typeof t === "string").slice(0, 10) : [],
  status: p.sample ? "sample" : str(p.status) || (p.live ? "running" : "done"),
  free: !!p.free,
  money: money.get(str(p.runId)) ?? null, // null: the run is gone, so its cost isn't known
  files: files.filter((f) => f && /^file_[A-Za-z0-9]+$/.test(str(f.id))).map((f) => ({ id: str(f.id), name: str(f.name) })).slice(0, 10),
  outs: Array.isArray(p.outs) ? p.outs.filter((o) => typeof o === "string").slice(0, 10) : [],
  };
};

export async function GET(req: Request): Promise<Response> {
  const want = (process.env.BULDEE_ACCESS_CODE ?? "").trim();
  if (!want) return json({ error: "no_access_code" }, 403);
  if (!codeOk((req.headers.get("x-buldee-code") ?? "").trim(), want)) return json({ error: "access_code" }, 401);
  if (!dbUrl()) return json({ error: "not_configured" }, 503);

  const { q, ready } = sql(); await ready;
  const { money, complete } = await runMoneyById();
  const rows = await q`SELECT email, verified, (pass_hash IS NOT NULL) AS has_password, profile - 'picture' - 'logo' AS profile,
                              projects, created_at, updated_at
                       FROM buldee_accounts ORDER BY created_at DESC`;
  const users = rows.map((r) => {
    const p = (r.profile || {}) as Record<string, unknown>;
    const projects = (Array.isArray(r.projects) ? r.projects : []) as Proj[];
    const runs = projects.filter((x) => x && typeof x === "object" && !x.sample).map((x) => run(x, money));
    return {
      email: r.email as string,
      name: [str(p.first), str(p.last)].filter(Boolean).join(" ") || str(p.name),
      company: str(p.company),
      role: str(p.role),
      industry: str(p.industry),
      phone: str(p.phone),
      address: [str(p.street), str(p.street2), str(p.city), [str(p.state), str(p.zip)].filter(Boolean).join(" ")].filter(Boolean).join(", "),
      country: str(p.country),
      language: str(p.lang),
      signIn: r.has_password ? "Email" : "Google / email link",
      verified: !!r.verified,
      createdAt: r.created_at,
      lastActive: r.updated_at,
      runCount: runs.length,
      freeRuns: runs.filter((x) => x.free).length,
      runs,
    };
  });
  return json({ ok: true, count: users.length, users, costsComplete: complete, costBasis: costBasis() });
}
