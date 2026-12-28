// Buldee accounts, kept in Postgres (Neon on Vercel: Storage > Create Database > Neon).
// The table is created on first use. Each row holds one person's login (email +
// scrypt password hash), their profile, their company template and their project list,
// so the same info comes back on any browser or device.
import { neon } from "@neondatabase/serverless";
import { createHmac, randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

export const dbUrl = () => process.env.DATABASE_URL || process.env.POSTGRES_URL || "";

let ready: Promise<void> | null = null;
export function sql() {
  const q = neon(dbUrl());
  if (!ready) {
    ready = q`CREATE TABLE IF NOT EXISTS buldee_accounts (
      email text PRIMARY KEY,
      pass_hash text,
      verified boolean NOT NULL DEFAULT false,
      profile jsonb NOT NULL DEFAULT '{}'::jsonb,
      company jsonb,
      projects jsonb NOT NULL DEFAULT '[]'::jsonb,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      terms jsonb NOT NULL DEFAULT '[]'::jsonb
    )`
      // Each time the person agreed to the terms: [{version, at}], newest last. Tables made before it existed get it here.
      .then(() => q`ALTER TABLE buldee_accounts ADD COLUMN IF NOT EXISTS terms jsonb NOT NULL DEFAULT '[]'::jsonb`)
      .then(() => undefined).catch((e) => { ready = null; throw e; });
  }
  return { q, ready };
}

export type Account = { email: string; verified: boolean; profile: Record<string, unknown>; company: Record<string, unknown> | null; projects: unknown[] };

export const normEmail = (e: unknown) => (typeof e === "string" ? e.trim().toLowerCase() : "");
export const validEmail = (e: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) && e.length <= 200;

// New passwords: at least 9 characters with a number and a symbol (Damjan 2026-12-27). Checked only when one
// is set, so people with an older, shorter password can still log in. public/index.html has the same rule.
export const strongPassword = (pw: string) => pw.length >= 9 && pw.length <= 200 && /\d/.test(pw) && /[^\p{L}\p{M}\p{N}\s]/u.test(pw);

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const h = await scrypt(pw, salt, 32);
  return `s1$${salt.toString("base64url")}$${h.toString("base64url")}`;
}
export async function checkPassword(pw: string, stored: string | null): Promise<boolean> {
  const [v, s, h] = (stored || "").split("$");
  if (v !== "s1" || !s || !h) return false;
  const want = Buffer.from(h, "base64url");
  const got = await scrypt(pw, Buffer.from(s, "base64url"), want.length);
  return timingSafeEqual(want, got);
}

// Signed session token (30 days). Secret: BULDEE_SESSION_SECRET, else the database URL,
// which is already secret and always set when accounts are on.
const secret = () => "buldee-session:" + (process.env.BULDEE_SESSION_SECRET || dbUrl());
const sign = (d: string) => createHmac("sha256", secret()).update(d).digest("base64url");
export function makeSession(email: string, days = 30): string {
  const d = Buffer.from(JSON.stringify({ e: email, x: Date.now() + days * 864e5 })).toString("base64url");
  return `${d}.${sign(d)}`;
}
export function readSession(req: Request): string | null {
  const t = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  const [d, s] = t.split(".");
  if (!d || !s || !dbUrl()) return null;
  const want = Buffer.from(sign(d)), got = Buffer.from(s);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    const { e, x } = JSON.parse(Buffer.from(d, "base64url").toString());
    return typeof e === "string" && typeof x === "number" && Date.now() < x ? e : null;
  } catch { return null; }
}

export function toAccount(r: Record<string, unknown>): Account {
  return { email: r.email as string, verified: !!r.verified, profile: (r.profile as Record<string, unknown>) || {}, company: (r.company as Record<string, unknown>) || null, projects: (r.projects as unknown[]) || [] };
}

export async function getAccount(email: string): Promise<(Account & { pass_hash: string | null }) | null> {
  const { q, ready } = sql(); await ready;
  const rows = await q`SELECT * FROM buldee_accounts WHERE email = ${email}`;
  return rows[0] ? { ...toAccount(rows[0]), pass_hash: (rows[0].pass_hash as string) || null } : null;
}

// Marks an email confirmed (from the confirmation or login-link email); creates the row if needed.
export async function markVerified(email: string): Promise<void> {
  const { q, ready } = sql(); await ready;
  await q`INSERT INTO buldee_accounts (email, verified, profile) VALUES (${email}, true, ${JSON.stringify({ email })}::jsonb)
          ON CONFLICT (email) DO UPDATE SET verified = true, updated_at = now()`;
}

// Google sign-in: Google has already checked the email, so the account is created (or marked
// confirmed) without a password. Name details from Google only fill fields the person hasn't set.
export async function googleAccount(email: string, g: { first?: string; last?: string; name?: string; picture?: string | null }): Promise<void> {
  const fromGoogle: Record<string, unknown> = { email };
  if (g.first) fromGoogle.first = g.first;
  if (g.last) fromGoogle.last = g.last;
  if (g.name) fromGoogle.name = g.name;
  if (g.picture) fromGoogle.picture = g.picture;
  const { q, ready } = sql(); await ready;
  await q`INSERT INTO buldee_accounts (email, verified, profile) VALUES (${email}, true, ${JSON.stringify(fromGoogle)}::jsonb)
          ON CONFLICT (email) DO UPDATE SET verified = true, profile = ${JSON.stringify(fromGoogle)}::jsonb || buldee_accounts.profile, updated_at = now()`;
}
