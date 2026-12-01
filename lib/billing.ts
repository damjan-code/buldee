// Pay per run: a person saves a card once (Stripe Checkout, setup mode), and after each run
// finishes Buldee charges that card the run's Anthropic cost plus the Buldee markup (30% by default).
// There is no database yet, so the run itself (its Anthropic session metadata) records who pays
// and whether it was charged, and Stripe holds the card.
import Stripe from "stripe";
import { createHmac, timingSafeEqual } from "node:crypto";
import { client } from "./anthropic.js";

export const billingOn = () => !!process.env.STRIPE_SECRET_KEY;

// Buldee's markup on top of the Anthropic cost, in percent. 30 unless BULDEE_MARKUP_PERCENT is set.
export const MARKUP_PERCENT = (() => {
  const v = Number(process.env.BULDEE_MARKUP_PERCENT);
  return Number.isFinite(v) && v >= 0 && v <= 500 ? v : 30;
})();

// Stripe can't charge a card less than $0.50, so smaller runs are not charged.
export const MIN_CHARGE_CENTS = 50;

let _stripe: Stripe | null = null;
export const stripe = () => (_stripe ??= new Stripe(process.env.STRIPE_SECRET_KEY ?? ""));

export const siteUrl = () => (process.env.BULDEE_SITE_URL || "https://buldee.ai").replace(/\/+$/, "");

// The page keeps a signed token for its Stripe customer, so nobody can bill someone else's card.
const key = () => "buldee-billing:" + (process.env.BULDEE_EMAIL_SECRET || process.env.STRIPE_SECRET_KEY || "");
const sign = (cus: string) => createHmac("sha256", key()).update(cus).digest("base64url");
export const billingToken = (cus: string) => `${cus}.${sign(cus)}`;
export function customerFromToken(token: string | null | undefined): string | null {
  const m = /^(cus_[A-Za-z0-9]+)\.([A-Za-z0-9_-]+)$/.exec(token ?? "");
  if (!m) return null;
  const a = Buffer.from(sign(m[1])), b = Buffer.from(m[2]);
  return a.length === b.length && timingSafeEqual(a, b) ? m[1] : null;
}
export const customerFromReq = (req: Request) => customerFromToken(req.headers.get("x-buldee-billing"));

export const priceCents = (costCents: number) => Math.ceil(costCents * (1 + MARKUP_PERCENT / 100));

export type Card = { brand: string; last4: string } | null;
export async function defaultCard(cus: string): Promise<Card> {
  const c = await stripe().customers.retrieve(cus, { expand: ["invoice_settings.default_payment_method"] });
  if ((c as Stripe.DeletedCustomer).deleted) return null;
  const pm = (c as Stripe.Customer).invoice_settings?.default_payment_method;
  if (!pm || typeof pm === "string") return null;
  return pm.card ? { brand: pm.card.brand, last4: pm.card.last4 } : { brand: pm.type, last4: "" };
}

// What a run was billed, as recorded on the run. The page shows this; run-file checks it.
export type Bill = {
  state: "none" | "pending" | "paid" | "waived" | "declined";
  costCents: number; // Anthropic cost
  chargeCents: number; // what the card is charged (cost + markup)
  message?: string;
};
type Meta = Record<string, string>;

export function billFromMeta(meta: Meta | undefined, costCents: number): Bill {
  const m = meta ?? {};
  if (!m.stripe_customer) return { state: "none", costCents, chargeCents: 0 };
  if (m.billed?.startsWith("pi_")) return { state: "paid", costCents: Number(m.billed_cost_cents) || costCents, chargeCents: Number(m.billed_cents) || 0 };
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
  const s = stripe();
  const c = (await s.customers.retrieve(cus)) as Stripe.Customer;
  const pm = c.invoice_settings?.default_payment_method;
  const pmId = typeof pm === "string" ? pm : pm?.id;
  if (!pmId) {
    await client.beta.sessions.update(runId, { metadata: { billing_error: "No card on file." } });
    return { ...bill, state: "declined", message: "No card on file." };
  }
  // A new attempt (new card) gets a new key; the same attempt reuses it.
  const attempt = Number(meta.billing_attempt || "0");
  try {
    const pi = await s.paymentIntents.create(
      {
        amount,
        currency: "usd",
        customer: cus,
        payment_method: pmId,
        off_session: true,
        confirm: true,
        description: `Buldee run: ${meta.job || runId}`,
        metadata: { run_id: runId, anthropic_cost_cents: String(costCents), markup_percent: String(MARKUP_PERCENT) },
      },
      { idempotencyKey: `buldee-run-${runId}-${attempt}-${pmId}` },
    );
    if (pi.status !== "succeeded") throw new Error(pi.status === "requires_action" ? "Your bank asked to confirm this payment. Add the card again to confirm it." : `Payment ${pi.status}.`);
    await client.beta.sessions.update(runId, {
      metadata: { billed: pi.id, billed_cents: String(amount), billed_cost_cents: String(costCents), billing_error: null },
    });
    return { state: "paid", costCents, chargeCents: amount };
  } catch (e) {
    const msg = (e as { message?: string }).message?.slice(0, 300) || "The card was declined.";
    await client.beta.sessions.update(runId, { metadata: { billing_error: msg, billing_attempt: String(attempt + 1) } });
    return { state: "declined", costCents, chargeCents: amount, message: msg };
  }
}
