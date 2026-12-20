// POST /api/setup - one-time setup from buldee.ai/setup.html. Creates (or updates) the
// skills, environment and agents on Anthropic and returns the IDs to paste into Vercel.
// Locked behind BULDEE_ACCESS_CODE, and refuses to run when that code isn't set.
import { timingSafeEqual } from "node:crypto";
import { json } from "../lib/anthropic.js";
import { provision } from "../lib/provision.js";

function codeOk(given: string, want: string): boolean {
  const a = Buffer.from(given), b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(req: Request): Promise<Response> {
  const want = (process.env.BULDEE_ACCESS_CODE ?? "").trim();
  if (!want) return json({ error: "no_access_code" }, 403);
  if (!codeOk((req.headers.get("x-buldee-code") ?? "").trim(), want)) return json({ error: "access_code" }, 401);
  if (!process.env.ANTHROPIC_API_KEY) return json({ error: "no_api_key" }, 503);

  try {
    const r = await provision();
    return json({
      ...r,
      current: {
        takeoff: process.env.BULDEE_TAKEOFF_AGENT_ID === r.takeoffAgentId,
        estimate: process.env.BULDEE_ESTIMATE_AGENT_ID === r.estimateAgentId,
        environment: process.env.BULDEE_ENVIRONMENT_ID === r.environmentId,
      },
    });
  } catch (e) {
    const err = e as { status?: number; message?: string };
    console.error("setup failed", e);
    return json({ error: "setup_failed", status: err.status ?? null, message: String(err.message ?? e).slice(0, 500) }, 502);
  }
}
