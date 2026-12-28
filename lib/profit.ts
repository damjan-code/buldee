// What each job cost Buldee and what it left, for buldee.ai/admin only. Customers never see these
// figures (Damjan 2026-12-27), so nothing here may be sent to the site's own pages.
import { GITHUB_MONTHLY_CENTS, HOSTING_MONTHLY_CENTS, RUNS_PER_MONTH, STRIPE_FIXED_CENTS, STRIPE_PERCENT, VERCEL_MONTHLY_CENTS, testCards } from "./billing.js";

/** The parts of an Anthropic session that say what a run cost and whether it was paid. */
export interface RunSession {
  status: string;
  metadata?: Record<string, string> | null;
  usage?: { list_cost?: { amount?: string | number | null } | null } | null;
}

export type PayState = "running" | "free" | "paid" | "declined" | "pending" | "none";
export interface Money {
  pay: PayState;
  aiCents: number;
  vercelCents: number;
  githubCents: number;
  hostingCents: number;
  stripeCents: number;
  totalCents: number;
  /** What the customer really paid, from their card and prepaid balance. */
  chargedCents: number;
  /** Paid with a Stripe test card, so chargedCents is not real money. */
  test: boolean;
  /** Charged minus total cost. Null until the job is finished and its payment is settled. */
  profitCents: number | null;
}

const perJob = (monthlyCents: number) => Math.round(monthlyCents / RUNS_PER_MONTH);

export function runMoney(s: RunSession): Money {
  const m = s.metadata ?? {};
  const aiCents = Number(s.usage?.list_cost?.amount ?? 0) || 0;
  const fromBalance = Number(m.balance_used) || 0;
  const onCard = m.billed?.startsWith("pi_") ? Math.max(0, (Number(m.billed_cents) || 0) - fromBalance) : 0;
  const chargedCents = onCard + fromBalance;

  const pay: PayState =
    m.billed === "balance" || m.billed?.startsWith("pi_") ? "paid"
    : m.billing_error ? "declined"
    : s.status === "running" || s.status === "rescheduling" ? "running"
    : m.free ? "free"
    : m.stripe_customer && !m.billed && !m.stopped && s.status !== "terminated" ? "pending"
    : "none";

  // Stripe took its percentage of prepaid money when the funds were added. The fixed 30 cents of that
  // top-up belongs to no single job, so only card charges carry it.
  const stripeCents = Math.round((chargedCents * STRIPE_PERCENT) / 100) + (onCard > 0 ? STRIPE_FIXED_CENTS : 0);
  const vercelCents = perJob(VERCEL_MONTHLY_CENTS), githubCents = perJob(GITHUB_MONTHLY_CENTS), hostingCents = perJob(HOSTING_MONTHLY_CENTS);
  const totalCents = aiCents + vercelCents + githubCents + hostingCents + stripeCents;
  const settled = pay !== "running" && pay !== "pending";
  const test = chargedCents > 0 && testCards(m.stripe_mode === "live" ? "live" : "site");
  return { pay, test, aiCents, vercelCents, githubCents, hostingCents, stripeCents, totalCents, chargedCents, profitCents: settled ? chargedCents - totalCents : null };
}

/** How the shares are worked out, so the admin page can say so next to the figures. */
export const costBasis = () => ({
  vercelMonthlyCents: VERCEL_MONTHLY_CENTS, githubMonthlyCents: GITHUB_MONTHLY_CENTS, hostingMonthlyCents: HOSTING_MONTHLY_CENTS,
  runsPerMonth: RUNS_PER_MONTH, stripePercent: STRIPE_PERCENT, stripeFixedCents: STRIPE_FIXED_CENTS,
});
