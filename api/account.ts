// Buldee accounts API (Postgres via DATABASE_URL; see lib/accounts.ts).
// POST {action:"register", email, password, profile, company, terms}  -> creates the account; terms is the
//      version of /terms the person agreed to, saved with the time (lib/terms.ts)
// POST {action:"login", email, password}                       -> { token, account }
// GET  (Authorization: Bearer <token>)                         -> { account }
// PUT  (Bearer) {profile?, company?, projects?, password?}     -> saves, returns { account }
// Without a database it answers 503 not_configured and the page keeps working from the browser.
import { json } from "../lib/anthropic.js";
import { publicProjects } from "../lib/billing.js";
import { TERMS_VERSION } from "../lib/terms.js";
import { checkPassword, dbUrl, getAccount, hashPassword, makeSession, normEmail, readSession, sql, strongPassword, toAccount, validEmail } from "../lib/accounts.js";

const emailOn = () => !!process.env.RESEND_API_KEY && !!process.env.BULDEE_EMAIL_FROM;
const size = (v: unknown) => JSON.stringify(v ?? null).length;
const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const publicAcct = (a: Awaited<ReturnType<typeof getAccount>>) => (a ? { email: a.email, verified: a.verified, profile: a.profile, company: a.company, projects: publicProjects(a.projects) } : null);

function tooBig(b: Record<string, unknown>): string | null {
  if (b.profile !== undefined && size(b.profile) > 150_000) return "profile";
  if (b.company !== undefined && size(b.company) > 3_000_000) return "company";
  if (b.projects !== undefined && size(b.projects) > 300_000) return "projects";
  return null;
}

export async function POST(req: Request): Promise<Response> {
  if (!dbUrl()) return json({ error: "not_configured" }, 503);
  let b: Record<string, unknown>;
  try { b = (await req.json()) as Record<string, unknown>; } catch { return json({ error: "bad_request" }, 400); }
  const email = normEmail(b.email), pw = typeof b.password === "string" ? b.password : "";
  if (!validEmail(email)) return json({ error: "bad_email" }, 400);

  if (b.action === "register") {
    if (!strongPassword(pw)) return json({ error: "weak_password" }, 400);
    // Only the version now on /terms counts: a page left open since before a change has to be reloaded.
    if (b.terms !== TERMS_VERSION) return json({ error: "terms" }, 400);
    const big = tooBig(b); if (big) return json({ error: "too_large", field: big }, 413);
    const old = await getAccount(email);
    if (old && old.pass_hash && (old.verified || !emailOn())) return json({ error: "exists" }, 409);
    const profile = { ...(obj(b.profile) || {}), email };
    const company = obj(b.company);
    const hash = await hashPassword(pw);
    const verified = !emailOn();
    const agreed = JSON.stringify([{ version: TERMS_VERSION, at: new Date().toISOString() }]);
    const { q, ready } = sql(); await ready;
    await q`INSERT INTO buldee_accounts (email, pass_hash, verified, profile, company, terms)
            VALUES (${email}, ${hash}, ${verified}, ${JSON.stringify(profile)}::jsonb, ${company ? JSON.stringify(company) : null}::jsonb, ${agreed}::jsonb)
            ON CONFLICT (email) DO UPDATE SET pass_hash = EXCLUDED.pass_hash, profile = EXCLUDED.profile,
              company = COALESCE(EXCLUDED.company, buldee_accounts.company),
              terms = buldee_accounts.terms || EXCLUDED.terms, updated_at = now()`;
    const a = await getAccount(email);
    // With email set up, the login only works after the confirmation link is clicked.
    return json({ ok: true, needsConfirm: !verified && !(a && a.verified), ...(a && a.verified ? { token: makeSession(email), account: publicAcct(a) } : {}) });
  }

  if (b.action === "login") {
    const a = await getAccount(email);
    if (!a || !a.pass_hash) return json({ error: "no_account" }, 401);
    if (!(await checkPassword(pw, a.pass_hash))) return json({ error: "bad_login" }, 401);
    if (emailOn() && !a.verified) return json({ error: "unverified" }, 403);
    return json({ ok: true, token: makeSession(email), account: publicAcct(a) });
  }
  return json({ error: "bad_request" }, 400);
}

export async function GET(req: Request): Promise<Response> {
  if (!dbUrl()) return json({ error: "not_configured" }, 503);
  const email = readSession(req);
  if (!email) return json({ error: "signed_out" }, 401);
  const a = await getAccount(email);
  if (!a) return json({ error: "signed_out" }, 401);
  return json({ ok: true, account: publicAcct(a) });
}

export async function PUT(req: Request): Promise<Response> {
  if (!dbUrl()) return json({ error: "not_configured" }, 503);
  const email = readSession(req);
  if (!email) return json({ error: "signed_out" }, 401);
  let b: Record<string, unknown>;
  try { b = (await req.json()) as Record<string, unknown>; } catch { return json({ error: "bad_request" }, 400); }
  const big = tooBig(b); if (big) return json({ error: "too_large", field: big }, 413);
  const { q, ready } = sql(); await ready;
  const profile = obj(b.profile), company = b.company === null ? null : obj(b.company), projects = Array.isArray(b.projects) ? b.projects.slice(0, 50) : null;
  // The login email can't be changed here: it is the account's key.
  if (profile) await q`UPDATE buldee_accounts SET profile = ${JSON.stringify({ ...profile, email })}::jsonb, updated_at = now() WHERE email = ${email}`;
  if (company || b.company === null) await q`UPDATE buldee_accounts SET company = ${company ? JSON.stringify(company) : null}::jsonb, updated_at = now() WHERE email = ${email}`;
  if (projects) await q`UPDATE buldee_accounts SET projects = ${JSON.stringify(projects)}::jsonb, updated_at = now() WHERE email = ${email}`;
  if (typeof b.password === "string") {
    if (!strongPassword(b.password)) return json({ error: "weak_password" }, 400);
    await q`UPDATE buldee_accounts SET pass_hash = ${await hashPassword(b.password)}, updated_at = now() WHERE email = ${email}`;
  }
  const rows = await q`SELECT * FROM buldee_accounts WHERE email = ${email}`;
  if (!rows[0]) return json({ error: "signed_out" }, 401);
  const a = toAccount(rows[0]);
  return json({ ok: true, account: { ...a, projects: publicProjects(a.projects) } });
}
