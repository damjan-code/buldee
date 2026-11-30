// GET /api/run-status?id=sesn_... - where a run is, and its Excel file once done.
import { checkTakeoff } from "../lib/takeoff-quality.js";
import { checkAccess, client, configured, json } from "../lib/anthropic.js";

export async function GET(req: Request): Promise<Response> {
  const denied = checkAccess(req) ?? configured();
  if (denied) return denied;
  const id = new URL(req.url).searchParams.get("id") ?? "";
  if (!/^sesn_[A-Za-z0-9]+$/.test(id)) return json({ error: "bad_id" }, 400);

  const session = await client.beta.sessions.retrieve(id);
  // What the run has used so far, at list prices, and how long it has been working.
  const u = (session as { usage?: { list_cost?: { amount?: string }; active_seconds?: number } }).usage;
  const usage = { costCents: Number(u?.list_cost?.amount ?? 0) || 0, activeSeconds: u?.active_seconds ?? 0 };
  const out = (b: Record<string, unknown>) => json({ ...b, usage });
  if (session.status === "terminated") return out({ status: "failed", reason: "terminated" });
  if (session.status !== "idle") return out({ status: "running" });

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
    return out({ status: "running" });
  }
  if (stop?.type === "budget_reached") return out({ status: "failed", reason: "budget_reached" });
  if (stop && stop.type !== "end_turn") return out({ status: "failed", reason: stop.type });

  const files = [];
  for await (const f of client.beta.files.list({ scope_id: id, betas: ["managed-agents-2026-04-01"] })) {
    if (f.filename.toLowerCase().endsWith(".xlsx")) files.push({ id: f.id, name: f.filename, size: f.size_bytes });
  }
  // Outputs can take a few seconds to show up after the run goes idle.
  if (!files.length) return out({ status: "finishing" });
  // Estimates can price an uploaded workbook without the original drawings.
  if (session.title?.startsWith("Estimate - ")) return out({ status: "done", files });
  // A finished agent turn and an .xlsx extension do not prove a usable takeoff.
  if (files.length !== 1) return out({ status: "failed", reason: "incomplete_takeoff", issues: ["Expected exactly one final workbook; review the agent output."] });
  try {
    const response = await client.files.download(files[0].id);
    const quality = checkTakeoff(new Uint8Array(await response.arrayBuffer()));
    if (quality.issues.length) return out({ status: "failed", reason: "incomplete_takeoff", issues: quality.issues, quality });
    return out({ status: "done", files, quality });
  } catch {
    return out({ status: "failed", reason: "incomplete_takeoff", issues: ["The generated workbook could not be validated. Review the agent output before using it."] });
  }
}
