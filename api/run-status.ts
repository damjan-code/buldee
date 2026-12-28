// GET /api/run-status?id=sesn_... - where a run is, and its Excel file once done.
import { checkAccess, client, configured, json } from "../lib/anthropic.js";
import { PRICING, billFromMeta, chargeRun, priceCents, publicBill } from "../lib/billing.js";
import { liveCostCents } from "../lib/livecost.js";

export async function GET(req: Request): Promise<Response> {
  const denied = checkAccess(req) ?? configured();
  if (denied) return denied;
  const id = new URL(req.url).searchParams.get("id") ?? "";
  if (!/^sesn_[A-Za-z0-9]+$/.test(id)) return json({ error: "bad_id" }, 400);

  const session = await client.beta.sessions.retrieve(id);
  // What the run has used so far, at list prices, and how long it has been working.
  const u = session.usage;
  const meta = (session as { metadata?: Record<string, string> }).metadata ?? {};
  const costCents = Number(u?.list_cost?.amount ?? 0) || 0;
  // priceCents: the price if the run ended now. A run nobody pays for shows the price it would have had.
  // Only prices go to the page, never the cost behind them (see publicBill in lib/billing.ts).
  const price = (cents: number) => priceCents(cents, meta.stripe_customer ? meta.pricing : PRICING);
  const usage = { activeSeconds: u?.active_seconds ?? 0, priceCents: price(costCents), charged: !!meta.stripe_customer };
  const out = (b: Record<string, unknown>) => json({ ...b, usage });
  // Still working: the cost includes the model requests finished so far, so the page's counter keeps up.
  const running = async (b: Record<string, unknown> = {}) => {
    const cents = await liveCostCents(id, session.agent.model.id, costCents, usage.activeSeconds, u?.server_tool_use?.web_search_requests ?? 0);
    return json({ status: "running", ...b, usage: { ...usage, priceCents: price(cents) } });
  };
  // Stopped with the Stop button: no Excel file and no charge.
  if (meta.stopped) return out({ status: "failed", reason: "stopped" });
  if (session.status === "terminated") return out({ status: "failed", reason: "terminated" });
  if (session.status !== "idle") return running(meta.split ? { workers: await workers(id) } : {});

  // Idle: find out why from the latest idle event.
  const page = await client.beta.sessions.events.list(id, { order: "desc", limit: 50 });
  const idle = page.data.find((e) => e.type === "session.status_idle");
  const stop = idle && "stop_reason" in idle ? idle.stop_reason : undefined;

  if (stop?.type === "requires_action") {
    // Nobody watches these runs, so a call the server could not decide on is declined.
    await client.beta.sessions.events.send(id, {
      events: stop.event_ids.map((eid) => ({
        type: "user.tool_confirmation" as const,
        tool_use_id: eid,
        result: "deny" as const,
        deny_message: "Unattended run: skip this step and note it under Key Assumptions.",
      })),
    });
    return running();
  }
  if (stop?.type === "budget_reached") return out({ status: "failed", reason: "budget_reached" });
  if (stop && stop.type !== "end_turn") return out({ status: "failed", reason: stop.type });

  const files = [];
  for await (const f of client.beta.files.list({ scope_id: id, betas: ["managed-agents-2026-04-01"] })) {
    // Excel for every tool; a daily log filled from a Word template comes back as .docx plus a .pdf.
    if (/\.(xlsx|docx|pdf)$/i.test(f.filename)) files.push({ id: f.id, name: f.filename, size: f.size_bytes });
  }
  const rank = (n: string) => (/\.xlsx$/i.test(n) ? 0 : /\.docx$/i.test(n) ? 1 : 2);
  files.sort((a, b) => rank(a.name) - rank(b.name));
  // Outputs can take a few seconds to show up after the run goes idle.
  if (!files.length) return out({ status: "finishing" });
  // Pay per run: charge the saved card the run's price, once. The Excel file is
  // released after the charge goes through (or right away when billing is off).
  const bill = meta.stripe_customer ? await chargeRun(id, costCents, meta) : billFromMeta(meta, costCents);
  if (bill.state === "declined") return out({ status: "payment_failed", bill: publicBill(bill) });
  // When the run started and finished, so My projects can show how long it took.
  const timing = { startedAt: session.created_at, endedAt: idle && "processed_at" in idle ? idle.processed_at : null };
  return out({ status: "done", files, bill: publicBill(bill), timing });
}

// Split test runs: how many trade groups the lead has handed out and how many have finished.
async function workers(id: string): Promise<{ total: number; done: number } | undefined> {
  try {
    let total = 0, done = 0;
    for await (const t of client.beta.sessions.threads.list(id)) {
      if (!t.parent_thread_id) continue;
      total++;
      if (t.status === "idle" || t.status === "terminated") done++;
    }
    return { total, done };
  } catch {
    return undefined;
  }
}

// POST /api/run-status?id=sesn_... - the Stop button: mark the run stopped and interrupt the agent.
export async function POST(req: Request): Promise<Response> {
  const denied = checkAccess(req) ?? configured();
  if (denied) return denied;
  const id = new URL(req.url).searchParams.get("id") ?? "";
  if (!/^sesn_[A-Za-z0-9]+$/.test(id)) return json({ error: "bad_id" }, 400);
  const session = await client.beta.sessions.retrieve(id);
  const meta = (session as { metadata?: Record<string, string> }).metadata ?? {};
  // A run that was already charged (or is waiting on payment) is finished; leave it alone.
  if (meta.billed || meta.billing_error) return json({ error: "already_finished" }, 409);
  await client.beta.sessions.update(id, { metadata: { stopped: new Date().toISOString() } });
  if (session.status !== "terminated") {
    try {
      await client.beta.sessions.events.send(id, { events: [{ type: "user.interrupt" as const }] });
    } catch (e) {
      console.error("run-status: interrupt failed", id, e);
    }
  }
  return json({ status: "failed", reason: "stopped" });
}
