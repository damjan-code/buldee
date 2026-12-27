// Pay per run: a person saves a card once (Stripe Checkout, setup mode), and after each run
// finishes Buldee charges that card the run's Anthropic cost plus the Buldee markup (30% by default).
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

export const billingOn = (mode: Mode) => !!secretKey(mode);

// Buldee's markup on top of the Anthropic cost, in percent. 30 unless BULDEE_MARKUP_PERCENT is set.
export const MARKUP_PERCENT = (() => {
  const v = Number(process.env.BULDEE_MARKUP_PERCENT);
  return Number.isFinite(v) && v >= 0 && v <= 500 ? v : 30;
})();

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

export const priceCents = (costCents: number) => Math.ceil(costCents * (1 + MARKUP_PERCENT / 100));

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
  chargeCents: number; // what the run costs the person (cost + markup)
  fromBalanceCents?: number; // the part paid from their prepaid balance
  message?: string;
};
type Meta = Record<string, string>;

export function billFromMeta(meta: Meta | undefined, costCents: number): Bill {
  const m = meta ?? {};
  if (!m.stripe_customer) return { state: "none", costCents, chargeCents: 0 };
  if (m.billed?.startsWith("pi_") || m.billed === "balance")
    return { state: "paid", costCents: Number(m.billed_cost_cents) || costCents, chargeCents: Number(m.billed_cents) || 0, fromBalanceCents: Number(m.balance_used) || 0 };
  if (m.billed === "waived") return { state: "waived", costCents, chargeCents: 0 };
  if (m.billing_error) return { state: "declined", costCents, chargeCents: priceCents(costCents), message: m.billing_error };
  return { state: "pending", costCents, chargeCents: priceCents(costCents) };
}

// Charge a finished run once. Safe to call again: a charged run is left alone, and the
// Stripe idempotency key stops a double charge if two calls race.
// After a decline the person adds a new card (same Stripe customer) and the next call tries again.
export async function chargeRun(runId: string, costCents: number, meta: Meta): Promise<Bill> {
  const bill = billFromMeta(meta, costCents);
  if (bill.state === "none" || bill.state === "paid" || bill.state === "waived") return bill;
  const cus = meta.stripe_customer;
  const amount = priceCents(costCents);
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
    return { state: "paid", costCents, chargeCents: amount, fromBalanceCents: used };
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
        metadata: { run_id: runId, anthropic_cost_cents: String(costCents), markup_percent: String(MARKUP_PERCENT), from_balance_cents: String(used) },
      },
      { idempotencyKey: `buldee-run-${runId}-${attempt}-${pmId}` },
    );
    if (pi.status !== "succeeded") throw new Error(pi.status === "requires_action" ? "Your bank asked to confirm this payment. Add the card again to confirm it." : `Payment ${pi.status}.`);
    await client.beta.sessions.update(runId, {
      metadata: { billed: pi.id, billed_cents: String(amount), billed_cost_cents: String(costCents), billing_error: null },
    });
    return { state: "paid", costCents, chargeCents: amount, fromBalanceCents: used };
  } catch (e) {
    const msg = (e as { message?: string }).message?.slice(0, 300) || "The card was declined.";
    await client.beta.sessions.update(runId, { metadata: { billing_error: msg, billing_attempt: String(attempt + 1) } });
    return { state: "declined", costCents, chargeCents: amount, fromBalanceCents: used, message: msg };
  }
}
