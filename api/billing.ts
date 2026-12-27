// Saving a card for pay-per-run billing (see lib/billing.ts).
//
// POST /api/billing  { email?, name? }  -> { url }  opens Stripe Checkout (setup mode) to save a card.
// POST /api/billing  { embedded: true, ... } -> { clientSecret, publishableKey }  the same form shown inside
//   the page (My profile); the page then calls GET ?cs= with the session id.
// POST /api/billing  { topup: cents } -> { url }  Stripe Checkout to add funds to the prepaid balance
//   (also saves the card). GET ?cs= then credits the balance once.
//   If the page already has a billing token (x-buldee-billing), the new card goes on the same customer.
// GET  /api/billing?cs=cs_...           -> { token, card }  after Checkout returns: makes that card the default.
// GET  /api/billing                     -> { on, markupPercent, priceText, card }  card is null until one is saved.
import type Stripe from "stripe";
import { checkAccess, json } from "../lib/anthropic.js";
import {
  MARKUP_PERCENT, PRICE_TEXT, TOPUP_MAX_CENTS, TOPUP_MIN_CENTS, balanceCents, billingOn, billingToken, customerFromReq, defaultCard, liveProblem, publishableKey, siteUrl, stripe,
} from "../lib/billing.js";
import { modeOf } from "../lib/live.js";

const clip = (s: unknown, n: number) => (typeof s === "string" ? s.replace(/[\r\n\t]+/g, " ").trim().slice(0, n) : "");

export async function POST(req: Request): Promise<Response> {
  const denied = checkAccess(req);
  if (denied) return denied;
  const mode = modeOf(req);
  if (!billingOn(mode)) return json({ error: "billing_off" }, 503);
  const body = (await req.json().catch(() => ({}))) as { email?: string; name?: string; embedded?: boolean; topup?: number };
  const email = clip(body.email, 200), name = clip(body.name, 200);
  const s = stripe(mode);

  // Never look a customer up by email: that would let anyone put a card on someone else's account.
  let cus = customerFromReq(req);
  if (!cus) cus = (await s.customers.create({ ...(email ? { email } : {}), ...(name ? { name } : {}), metadata: { source: "buldee.ai" } })).id;

  const site = siteUrl();
  // The phone app (app/) adds "BuldeeApp" to its user agent; Stripe then sends it back to the app.
  // Someone on buldee.ai/live comes back to it.
  const back = (mode === "live" ? "&live=1" : "") + (/\bBuldeeApp\b/.test(req.headers.get("user-agent") ?? "") ? "&app=1" : "");
  if (body.topup !== undefined) {
    const cents = Math.round(Number(body.topup));
    if (!Number.isFinite(cents) || cents < TOPUP_MIN_CENTS || cents > TOPUP_MAX_CENTS) return json({ error: "bad_amount" }, 400);
    const cs = await s.checkout.sessions.create({
      mode: "payment",
      customer: cus,
      line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: cents, product_data: { name: "Buldee prepaid balance" } } }],
      payment_intent_data: { setup_future_usage: "off_session", metadata: { buldee_topup: String(cents) } },
      metadata: { buldee_topup: String(cents) },
      success_url: `${site}/card-saved.html?cs={CHECKOUT_SESSION_ID}${back}`,
      cancel_url: `${site}/card-saved.html?cancelled=1${back}`,
      custom_text: { submit: { message: `Adds $${(cents / 100).toFixed(2)} to your Buldee balance. Runs are paid from it first, then from your card.` } },
    });
    return json({ url: cs.url });
  }
  const note = { submit: { message: `Buldee charges this card after each run finishes: the run's ${PRICE_TEXT}. Nothing is charged now.` } };
  const pk = publishableKey(mode);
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
    success_url: `${site}/card-saved.html?cs={CHECKOUT_SESSION_ID}${back}`,
    cancel_url: `${site}/card-saved.html?cancelled=1${back}`,
    custom_text: note,
  });
  return json({ url: cs.url });
}

export async function GET(req: Request): Promise<Response> {
  const mode = modeOf(req);
  // /live asks this once per visit, to say on the page why cards don't work there.
  if (mode === "live" && new URL(req.url).searchParams.has("check")) return json({ problem: await liveProblem() });
  if (!billingOn(mode)) return json({ on: false });
  const cs = new URL(req.url).searchParams.get("cs") ?? "";
  if (cs) {
    if (!/^cs_[A-Za-z0-9_]+$/.test(cs)) return json({ error: "bad_id" }, 400);
    const s = stripe(mode);
    const sess = await s.checkout.sessions.retrieve(cs, { expand: ["setup_intent", "payment_intent"] });
    const si = sess.setup_intent as Stripe.SetupIntent | null;
    const cus = typeof sess.customer === "string" ? sess.customer : sess.customer?.id;
    if (sess.mode === "payment") {
      // Adding funds: credit the balance once (marked on the payment so a reload doesn't add it again).
      const pi = sess.payment_intent as Stripe.PaymentIntent | null;
      const cents = Number(sess.metadata?.buldee_topup || 0);
      if (sess.status !== "complete" || sess.payment_status !== "paid" || !pi || !cus || !cents) return json({ error: "not_complete" }, 409);
      let added = 0;
      if (!pi.metadata?.buldee_credited) {
        await s.customers.createBalanceTransaction(
          cus,
          { amount: -cents, currency: "usd", description: "Buldee prepaid balance", metadata: { payment_intent: pi.id } },
          { idempotencyKey: `buldee-topup-${pi.id}` },
        );
        await s.paymentIntents.update(pi.id, { metadata: { buldee_credited: "1" } });
        added = cents;
      }
      const pm = typeof pi.payment_method === "string" ? pi.payment_method : pi.payment_method?.id;
      if (pm && !(await defaultCard(cus, mode))) await s.customers.update(cus, { invoice_settings: { default_payment_method: pm } });
      return json({ token: billingToken(cus, mode), card: await defaultCard(cus, mode), addedCents: added || cents, balanceCents: await balanceCents(cus, mode) });
    }
    if (sess.status !== "complete" || !si || si.status !== "succeeded" || !cus) return json({ error: "not_complete" }, 409);
    const pm = typeof si.payment_method === "string" ? si.payment_method : si.payment_method?.id;
    if (pm) await s.customers.update(cus, { invoice_settings: { default_payment_method: pm } });
    return json({ token: billingToken(cus, mode), card: await defaultCard(cus, mode) });
  }
  const cus = customerFromReq(req);
  return json({
    on: true, markupPercent: MARKUP_PERCENT, priceText: PRICE_TEXT,
    card: cus ? await defaultCard(cus, mode).catch(() => null) : null,
    balanceCents: cus ? await balanceCents(cus, mode).catch(() => 0) : 0,
  });
}
