import Anthropic from "@anthropic-ai/sdk";
import { skipsAccessCode } from "./live.js";

// IDs come from `ant apply` (see anthropic/README.md) and are set as Vercel env vars.
export const AGENT_ID = process.env.BULDEE_TAKEOFF_AGENT_ID ?? "";
export const ESTIMATE_AGENT_ID = process.env.BULDEE_ESTIMATE_AGENT_ID ?? "";
export const ENVIRONMENT_ID = process.env.BULDEE_ENVIRONMENT_ID ?? "";

// Test-only split take off (trades worked in parallel). Created by setup.html; found by name unless
// BULDEE_SPLIT_AGENT_ID is set. Only runs that ask for it (the page's ?test=split switch) use it.
export const SPLIT_AGENT_NAME = "Buldee Takeoff Split";
let splitId = process.env.BULDEE_SPLIT_AGENT_ID ?? "";
export async function splitAgentId(): Promise<string> {
  if (splitId) return splitId;
  for await (const a of client.beta.agents.list()) {
    if (a.name === SPLIT_AGENT_NAME && !a.archived_at) { splitId = a.id; break; }
  }
  return splitId;
}

// Daily Log agent: created by setup.html with the others and found by name, so it needs no Vercel
// variable (BULDEE_DAILYLOG_AGENT_ID pins one).
export const DAILYLOG_AGENT_NAME = "Buldee Daily Log";
let dailylogId = process.env.BULDEE_DAILYLOG_AGENT_ID ?? "";
export async function dailylogAgentId(): Promise<string> {
  if (dailylogId) return dailylogId;
  if (!process.env.ANTHROPIC_API_KEY) return "";
  try {
    for await (const a of client.beta.agents.list()) {
      if (a.name === DAILYLOG_AGENT_NAME && !a.archived_at) { dailylogId = a.id; break; }
    }
  } catch (e) {
    console.error("looking up the daily log agent failed", e);
  }
  return dailylogId;
}

// Estimate agent: BULDEE_ESTIMATE_AGENT_ID pins one; otherwise the agent setup.html created is found
// by name, like the Daily Log agent (Damjan 2026-12-15: make Estimate active on the site).
export const ESTIMATE_AGENT_NAME = "Buldee Estimate";
let estimateId = ESTIMATE_AGENT_ID;
export async function estimateAgentId(): Promise<string> {
  if (estimateId) return estimateId;
  if (!process.env.ANTHROPIC_API_KEY) return "";
  try {
    for await (const a of client.beta.agents.list()) {
      if (a.name === ESTIMATE_AGENT_NAME && !a.archived_at) { estimateId = a.id; break; }
    }
  } catch (e) {
    console.error("looking up the estimate agent failed", e);
  }
  return estimateId;
}

// Optional hard cap per run, in US cents (list price). No cap unless BULDEE_RUN_BUDGET_CENTS is set.
export const RUN_BUDGET_CENTS = /^[1-9]\d*$/.test(process.env.BULDEE_RUN_BUDGET_CENTS ?? "") ? process.env.BULDEE_RUN_BUDGET_CENTS! : "";

export const client = new Anthropic(); // reads ANTHROPIC_API_KEY

// Error text shown to customers never names the AI provider (Damjan 2026-12-27). The full message goes to the server log.
export function publicReason(msg: string): string {
  return /anthropic|claude/i.test(msg) ? "Buldee's run service isn't available right now. Please try again later" : msg;
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

// Until real sign-in exists, an access code keeps strangers from starting paid runs.
export function checkAccess(req: Request): Response | null {
  const code = (process.env.BULDEE_ACCESS_CODE ?? "").trim(); // stray spaces in Vercel or the typed code don't count (Damjan 2026-12-20)
  if (!code || skipsAccessCode(req)) return null;
  if ((req.headers.get("x-buldee-code") ?? "").trim() === code) return null;
  return json({ error: "access_code" }, 401);
}

export function configured(tool: "takeoff" | "estimate" | "any" = "any"): Response | null {
  const agent = tool === "estimate" ? ESTIMATE_AGENT_ID : tool === "takeoff" ? AGENT_ID : AGENT_ID || ESTIMATE_AGENT_ID;
  if (!process.env.ANTHROPIC_API_KEY || !agent || !ENVIRONMENT_ID) {
    return json({ error: "not_configured" }, 503);
  }
  return null;
}

// No limit on the number of files. 500 MB per file is the Anthropic Files API maximum.
export const MAX_BYTES = 500 * 1024 * 1024;

// Signs staged file ids so /api/runs only mounts files this site uploaded for this person.
import { createHmac, timingSafeEqual } from "node:crypto";
const stageKey = () => "buldee-stage:" + (process.env.BULDEE_EMAIL_SECRET || process.env.ANTHROPIC_API_KEY || "");
export const signFile = (fileId: string) => createHmac("sha256", stageKey()).update(fileId).digest("base64url");
export function fileSigOk(fileId: string, sig: string): boolean {
  const a = Buffer.from(signFile(fileId)), b = Buffer.from(sig || "");
  return a.length === b.length && timingSafeEqual(a, b);
}
