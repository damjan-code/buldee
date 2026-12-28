// Pay per run: a person saves a card once (Stripe Checkout, setup mode), and after each run
// finishes Buldee charges that card what the run cost (Claude, Vercel, GitHub and Stripe), plus 5%
// overhead, plus the Buldee markup (30% by default) on top of all of that.
// There is no database yet, so the run itself (its Anthropic session metadata) records who pays
// and whether it was charged, and Stripe holds the card.
import Stripe from "stripe";
import { createHmac, timingSafeEqual } from "node:crypto";
import { client } from "./anthropic.js";
import { type Mode, modeOf } from "./live.js";

// buldee.ai/live charges real cards, so it only takes live keys: STRIPE_LIVE_SECRET_KEY, or
// STRIPE_SECRET_KEY once that is a live key too. The normal site uses STRIPE_SECRET_KEY, test or live.
const secretKey = (mode: Mode): string => {
  const site = (process.env.STRIPE_SECRET_KEY ?? "").trim();
  if (mode === "site") return site;
  return [(process.env.STRIPE_LIVE_SECRET_KEY ?? "").trim(), site].find((k) => /^(sk|rk)_live_/.test(k)) ?? "";
};
export const publishableKey = (mode: Mode): string => {
  const site = (process.env.STRIPE_PUBLISHABLE_KEY ?? "").trim();
  if (mode === "site") return site;
  return [(process.env.STRIPE_LIVE_PUBLISHABLE_KEY ?? "").trim(), site].find((k) => k.startsWith("pk_live_")) ?? "";
};

// Payments made with a Stripe test key are practice: no money moves.
export const testCards = (mode: Mode) => /^(sk|rk)_test_/.test(secretKey(mode));

export const billingOn = (mode: Mode) => !!secretKey(mode);

// Why card payments aren't working on /live, in words for the person setting it up; null when they are.
// Says only what kind of value was saved, never any of the value itself.
function kindOfKey(v: string): string {
  if (/^["']/.test(v)) return "a value with quotation marks around it";
  const m = /^(sk|rk|pk)_(test|live)_/.exec(v);
  if (!m) return "something that isn't a Stripe API key";
  return `a ${m[2]} ${m[1] === "pk" ? "publishable" : m[1] === "rk" ? "restricted" : "secret"} key (${m[0]}...)`;
}
export async function liveProblem(): Promise<string | null> {
  if (!billingOn("live")) {
    const v = (process.env.STRIPE_LIVE_SECRET_KEY ?? "").trim();
    return v ? `STRIPE_LIVE_SECRET_KEY in Vercel holds ${kindOfKey(v)}. It needs the live secret key, which starts with sk_live_.`
      : "STRIPE_LIVE_SECRET_KEY is empty or missing in Vercel.";
  }
  try {
    await stripe("live").customers.list({ limit: 1 });
  } catch (e) {
    const type = (e as { type?: string }).type;
    if (type === "StripeAuthenticationError") return "Stripe doesn't accept the key in STRIPE_LIVE_SECRET_KEY. It may be cut off, expired or deleted.";
    if (type === "StripePermissionError") return "The key in STRIPE_LIVE_SECRET_KEY isn't allowed to read customers. Use the full secret key (sk_live_).";
    return "Stripe couldn't be reached to check the key. Reload to try again.";
  }
  if (!publishableKey("live")) {
    const v = (process.env.STRIPE_LIVE_PUBLISHABLE_KEY ?? "").trim();
    return v ? `STRIPE_LIVE_PUBLISHABLE_KEY in Vercel holds ${kindOfKey(v)}. It needs the live publishable key, which starts with pk_live_.`
      : "STRIPE_LIVE_PUBLISHABLE_KEY is empty or missing in Vercel.";
  }
  return null;
}

const envNumber = (name: string, fallback: number, min: number, max: number) => {
  const raw = process.env[name]?.trim();
  const v = Number(raw);
  return raw && Number.isFinite(v) && v >= min && v <= max ? v : fallback;
};

// Buldee's markup, in percent, on top of the run's costs and overhead.
export const MARKUP_PERCENT = envNumber("BULDEE_MARKUP_PERCENT", 30, 0, 500);
// Overhead, in percent, on top of the run's costs. Covers what isn't counted per run (database, domain).
export const OVERHEAD_PERCENT = envNumber("BULDEE_OVERHEAD_PERCENT", 5, 0, 100);
// Vercel and GitHub are monthly bills, so each paid run carries an equal share of them.
export const VERCEL_MONTHLY_CENTS = envNumber("BULDEE_VERCEL_MONTHLY_CENTS", 2000, 0, 1000000);
export const GITHUB_MONTHLY_CENTS = envNumber("BULDEE_GITHUB_MONTHLY_CENTS", 0, 0, 1000000);
// Database and domain, for the admin page's profit only: in the price they are covered by the overhead.
// Estimate: Neon Launch about $2.83 a month, buldee.ai about $159.99 a year.
export const HOSTING_MONTHLY_CENTS = envNumber("BULDEE_HOSTING_MONTHLY_CENTS", 1616, 0, 1000000);
export const RUNS_PER_MONTH = envNumber("BULDEE_RUNS_PER_MONTH", 50, 1, 1000000);
// Stripe's fee on a US card: 2.9% of the charge plus $0.30.
export const STRIPE_PERCENT = envNumber("BULDEE_STRIPE_PERCENT", 2.9, 0, 10);
export const STRIPE_FIXED_CENTS = envNumber("BULDEE_STRIPE_FIXED_CENTS", 30, 0, 1000);

// Recorded on each run when it starts, so a run is charged by the price the person was shown.
// Runs without it started under the earlier price: the Anthropic cost plus the markup.
export const PRICING = "costs";

// Stripe can't charge a card less than $0.50, so smaller runs are not charged.
export const MIN_CHARGE_CENTS = 50;

const _stripe: Partial<Record<Mode, Stripe>> = {};
export const stripe = (mode: Mode) => (_stripe[mode] ??= new Stripe(secretKey(mode)));

export const siteUrl = () => (process.env.BULDEE_SITE_URL || "https://buldee.ai").replace(/\/+$/, "");

// The page keeps a signed token for its Stripe customer, so nobody can bill someone else's card.
// Tokens from /live are signed apart: its customers don't exist under the normal site's test key.
const key = (mode: Mode) => (mode === "live" ? "buldee-billing-live:" : "buldee-billing:") + (process.env.BULDEE_EMAIL_SECRET || secretKey(mode));
const sign = (cus: string, mode: Mode) => createHmac("sha256", key(mode)).update(cus).digest("base64url");
export const billingToken = (cus: string, mode: Mode) => `${cus}.${sign(cus, mode)}`;
export function customerFromToken(token: string | null | undefined, mode: Mode): string | null {
  const m = /^(cus_[A-Za-z0-9]+)\.([A-Za-z0-9_-]+)$/.exec(token ?? "");
  if (!m) return null;
  const a = Buffer.from(sign(m[1], mode)), b = Buffer.from(m[2]);
  return a.length === b.length && timingSafeEqual(a, b) ? m[1] : null;
}
export const customerFromReq = (req: Request) => customerFromToken(req.headers.get("x-buldee-billing"), modeOf(req));

// Round up to the cent, ignoring floating point dust (so 130.00000000000001 stays 130).
const ceilCents = (v: number) => Math.ceil(Number(v.toFixed(6)));

// The price of a run. Stripe takes its percentage from the final price, so the price is solved for:
//   price = (claude + vercel + github + stripe) x overhead x markup, where stripe = price x 2.9% + 30c
export function priceCents(costCents: number, pricing: string | undefined): number {
  if (!(costCents > 0)) return 0; // no Anthropic cost reported: nothing to charge for
  const markup = 1 + MARKUP_PERCENT / 100;
  if (pricing !== PRICING) return ceilCents(costCents * markup);
  const factor = (1 + OVERHEAD_PERCENT / 100) * markup;
  const share = (VERCEL_MONTHLY_CENTS + GITHUB_MONTHLY_CENTS) / RUNS_PER_MONTH;
  return ceilCents((factor * (costCents + share + STRIPE_FIXED_CENTS)) / (1 - (factor * STRIPE_PERCENT) / 100));
}

// Prepaid balance: people can add funds ahead of time. Stripe keeps it as the customer's credit
// balance (customer.balance is negative when they have credit). Runs use it before the card.
export async function balanceCents(cus: string, mode: Mode): Promise<number> {
  const c = await stripe(mode).customers.retrieve(cus);
  if ((c as Stripe.DeletedCustomer).deleted) return 0;
  return Math.max(0, -((c as Stripe.Customer).balance || 0));
}
export const TOPUP_MIN_CENTS = 1000; // $10
export const TOPUP_MAX_CENTS = 1000000; // $10,000

export type Card = { brand: string; last4: string } | null;
export async function defaultCard(cus: string, mode: Mode): Promise<Card> {
  const c = await stripe(mode).customers.retrieve(cus, { expand: ["invoice_settings.default_payment_method"] });
  if ((c as Stripe.DeletedCustomer).deleted) return null;
  const pm = (c as Stripe.Customer).invoice_settings?.default_payment_method;
  if (!pm || typeof pm === "string") return null;
  return pm.card ? { brand: pm.card.brand, last4: pm.card.last4 } : { brand: pm.type, last4: "" };
}

// What a run was billed, as recorded on the run. The page shows this; run-file checks it.
export type Bill = {
  state: "none" | "pending" | "paid" | "waived" | "declined";
  costCents: number; // Anthropic cost
  chargeCents: number; // what the run costs the person (see priceCents)
  pricing?: string; // PRICING, or missing for runs under the earlier price
  fromBalanceCents?: number; // the part paid from their prepaid balance
  message?: string;
};
type Meta = Record<string, string>;

// Customers see what a run costs them, never how that price is set (Damjan 2026-12-27). Everything the
// site sends to the page goes through these: no AI cost, overhead or markup. The admin page has the AI cost.
export const publicBill = ({ state, chargeCents, fromBalanceCents, message }: Bill) => ({ state, chargeCents, fromBalanceCents, message });
export function publicProjects(projects: unknown[]): unknown[] {
  const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
  return projects.map((p) => {
    if (!isObj(p)) return p;
    const out = { ...p };
    if (isObj(p.bill)) { const { costCents, pricing, ...bill } = p.bill; out.bill = bill; }
    if (isObj(p.usage)) { const { costCents, ...usage } = p.usage; out.usage = usage; }
    return out;
  });
}

export function billFromMeta(meta: Meta | undefined, costCents: number): Bill {
  const m = meta ?? {};
  const pricing = m.pricing;
  if (!m.stripe_customer) return { state: "none", costCents, chargeCents: 0 };
  if (m.billed?.startsWith("pi_") || m.billed === "balance")
    return { state: "paid", pricing, costCents: Number(m.billed_cost_cents) || costCents, chargeCents: Number(m.billed_cents) || 0, fromBalanceCents: Number(m.balance_used) || 0 };
  if (m.billed === "waived") return { state: "waived", costCents, chargeCents: 0 };
  if (m.billing_error) return { state: "declined", pricing, costCents, chargeCents: priceCents(costCents, pricing), message: m.billing_error };
  return { state: "pending", pricing, costCents, chargeCents: priceCents(costCents, pricing) };
}

// Charge a finished run once. Safe to call again: a charged run is left alone, and the
// Stripe idempotency key stops a double charge if two calls race.
// After a decline the person adds a new card (same Stripe customer) and the next call tries again.
export async function chargeRun(runId: string, costCents: number, meta: Meta): Promise<Bill> {
  const bill = billFromMeta(meta, costCents);
  if (bill.state === "none" || bill.state === "paid" || bill.state === "waived") return bill;
  const cus = meta.stripe_customer;
  const pricing = meta.pricing;
  const amount = priceCents(costCents, pricing);
  if (amount < MIN_CHARGE_CENTS) {
    await client.beta.sessions.update(runId, { metadata: { billed: "waived", billing_error: null } });
    return { state: "waived", costCents, chargeCents: 0 };
  }
  // The run remembers where its customer was made, whichever page asks for its status.
  const s = stripe(meta.stripe_mode === "live" ? "live" : "site");
  const c = (await s.customers.retrieve(cus)) as Stripe.Customer;

  // Prepaid balance first. What was taken is recorded on the run, so a retry (after a decline, or
  // after the person adds funds) only takes what is still owed.
  let used = Number(meta.balance_used || "0");
  const take = Math.min(Math.max(0, -(c.balance || 0)), amount - used);
  if (take > 0) {
    await s.customers.createBalanceTransaction(
      cus,
      { amount: take, currency: "usd", description: `Buldee run: ${meta.job || runId}`, metadata: { run_id: runId } },
      { idempotencyKey: `buldee-run-balance-${runId}-${used}` },
    );
    used += take;
    await client.beta.sessions.update(runId, { metadata: { balance_used: String(used) } });
  }
  const rest = amount - used;
  // Fully paid from the balance, or a leftover under Stripe's $0.50 minimum: no card charge.
  if (rest <= 0 || (used > 0 && rest < MIN_CHARGE_CENTS)) {
    await client.beta.sessions.update(runId, {
      metadata: { billed: "balance", billed_cents: String(amount), billed_cost_cents: String(costCents), billing_error: null },
    });
    return { state: "paid", pricing, costCents, chargeCents: amount, fromBalanceCents: used };
  }

  const pm = c.invoice_settings?.default_payment_method;
  const pmId = typeof pm === "string" ? pm : pm?.id;
  if (!pmId) {
    const msg = used ? "Your balance didn't cover this run and there's no card on file. Add funds or a card." : "No card on file.";
    await client.beta.sessions.update(runId, { metadata: { billing_error: msg } });
    return { ...bill, state: "declined", chargeCents: amount, fromBalanceCents: used, message: msg };
  }
  // A new attempt (new card) gets a new key; the same attempt reuses it.
  const attempt = Number(meta.billing_attempt || "0");
  try {
    const pi = await s.paymentIntents.create(
      {
        amount: rest,
        currency: "usd",
        customer: cus,
        payment_method: pmId,
        off_session: true,
        confirm: true,
        description: `Buldee run: ${meta.job || runId}`,
        metadata: { run_id: runId, anthropic_cost_cents: String(costCents), pricing: pricing ?? "cost_plus_markup", markup_percent: String(MARKUP_PERCENT), ...(pricing === PRICING ? { overhead_percent: String(OVERHEAD_PERCENT) } : {}), from_balance_cents: String(used) },
      },
      { idempotencyKey: `buldee-run-${runId}-${attempt}-${pmId}` },
    );
    if (pi.status !== "succeeded") throw new Error(pi.status === "requires_action" ? "Your bank asked to confirm this payment. Add the card again to confirm it." : `Payment ${pi.status}.`);
    await client.beta.sessions.update(runId, {
      metadata: { billed: pi.id, billed_cents: String(amount), billed_cost_cents: String(costCents), billing_error: null },
    });
    return { state: "paid", pricing, costCents, chargeCents: amount, fromBalanceCents: used };
  } catch (e) {
    const msg = (e as { message?: string }).message?.slice(0, 300) || "The card was declined.";
    await client.beta.sessions.update(runId, { metadata: { billing_error: msg, billing_attempt: String(attempt + 1) } });
    return { state: "declined", pricing, costCents, chargeCents: amount, fromBalanceCents: used, message: msg };
  }
}
