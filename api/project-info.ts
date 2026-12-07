// GET /api/project-info?job=...&address=... - owner, GC, architect and scope for the daily log form,
// looked up online from the job address (lib/project-info.ts). A few cents of AI per lookup, not charged.
import { checkAccess, json } from "../lib/anthropic.js";
import { lookupProjectInfo } from "../lib/project-info.js";

export async function GET(req: Request): Promise<Response> {
  const denied = checkAccess(req);
  if (denied) return denied;
  if (!process.env.ANTHROPIC_API_KEY) return json({ ok: false, error: "not_configured" }, 503);
  const q = new URL(req.url).searchParams;
  const address = (q.get("address") ?? "").trim().slice(0, 300), job = (q.get("job") ?? "").trim().slice(0, 200);
  if (!address) return json({ ok: false, error: "no_address" }, 400);
  try {
    return json({ ok: true, info: await lookupProjectInfo(job, address) });
  } catch (e) {
    console.error("project info lookup failed", e);
    return json({ ok: false, error: "unavailable" }, 502);
  }
}
