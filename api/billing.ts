// Saving a card for pay-per-run billing (see lib/billing.ts).
//
// POST /api/billing  { email?, name? }  -> { url }  opens Stripe Checkout (setup mode) to save a card.
// POST /api/billing  { embedded: true, ... } -> { clientSecret, publishableKey }  the same form shown inside
//   the page (the registration form); the page then calls GET ?cs= with the session id.
//   If the page already has a billing token (x-buldee-billing), the new card goes on the same customer.
// GET  /api/billing?cs=cs_...           -> { token, card }  after Checkout returns: makes that card the default.
// GET  /api/billing                     -> { on, markupPercent, card }  card is null until one is saved.
import type Stripe from "stripe";
import { checkAccess, json } from "../lib/anthropic.js";
import { MARKUP_PERCENT, billingOn, billingToken, customerFromReq, defaultCard, siteUrl, stripe } from "../lib/billing.js";

const clip = (s: unknown, n: number) => (typeof s === "string" ? s.replace(/[\r\n\t]+/g, " ").trim().slice(0, n) : "");

export async function POST(req: Request): Promise<Response> {
  const denied = checkAccess(req);
  if (denied) return denied;
  if (!billingOn()) return json({ error: "billing_off" }, 503);
  const body = (await req.json().catch(() => ({}))) as { email?: string; name?: string; embedded?: boolean };
  const email = clip(body.email, 200), name = clip(body.name, 200);
  const s = stripe();

  // Never look a customer up by email: that would let anyone put a card on someone else's account.
  let cus = customerFromReq(req);
  if (!cus) cus = (await s.customers.create({ ...(email ? { email } : {}), ...(name ? { name } : {}), metadata: { source: "buldee.ai" } })).id;

  const site = siteUrl();
  const note = { submit: { message: `Buldee charges this card after each run finishes: the run's AI cost plus ${MARKUP_PERCENT}%. Nothing is charged now.` } };
  const pk = process.env.STRIPE_PUBLISHABLE_KEY ?? "";
  if (body.embedded && /^pk_(test|live)_/.test(pk)) {
    const cs = await s.checkout.sessions.create({
      mode: "setup",
      currency: "usd",
      customer: cus,
      ui_mode: "embedded_page",
      redirect_on_completion: "never",
      custom_text: note,
    });
    return json({ clientSecret: cs.client_secret, publishableKey: pk });
  }
  const cs = await s.checkout.sessions.create({
    mode: "setup",
    currency: "usd",
    customer: cus,
    success_url: `${site}/card-saved.html?cs={CHECKOUT_SESSION_ID}`,
    cancel_url: `${site}/card-saved.html?cancelled=1`,
    custom_text: note,
  });
  return json({ url: cs.url });
}

export async function GET(req: Request): Promise<Response> {
  if (!billingOn()) return json({ on: false });
  const cs = new URL(req.url).searchParams.get("cs") ?? "";
  if (cs) {
    if (!/^cs_[A-Za-z0-9_]+$/.test(cs)) return json({ error: "bad_id" }, 400);
    const s = stripe();
    const sess = await s.checkout.sessions.retrieve(cs, { expand: ["setup_intent"] });
    const si = sess.setup_intent as Stripe.SetupIntent | null;
    const cus = typeof sess.customer === "string" ? sess.customer : sess.customer?.id;
    if (sess.status !== "complete" || !si || si.status !== "succeeded" || !cus) return json({ error: "not_complete" }, 409);
    const pm = typeof si.payment_method === "string" ? si.payment_method : si.payment_method?.id;
    if (pm) await s.customers.update(cus, { invoice_settings: { default_payment_method: pm } });
    return json({ token: billingToken(cus), card: await defaultCard(cus) });
  }
  const cus = customerFromReq(req);
  return json({ on: true, markupPercent: MARKUP_PERCENT, card: cus ? await defaultCard(cus).catch(() => null) : null });
}
