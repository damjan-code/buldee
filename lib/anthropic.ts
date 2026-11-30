import Anthropic from "@anthropic-ai/sdk";

// IDs come from `ant apply` (see anthropic/README.md) and are set as Vercel env vars.
export const AGENT_ID = process.env.BULDEE_TAKEOFF_AGENT_ID ?? "";
export const ESTIMATE_AGENT_ID = process.env.BULDEE_ESTIMATE_AGENT_ID ?? "";
export const ENVIRONMENT_ID = process.env.BULDEE_ENVIRONMENT_ID ?? "";

// Optional hard cap per run, in US cents (list price). No cap unless BULDEE_RUN_BUDGET_CENTS is set.
export const RUN_BUDGET_CENTS = /^[1-9]\d*$/.test(process.env.BULDEE_RUN_BUDGET_CENTS ?? "") ? process.env.BULDEE_RUN_BUDGET_CENTS! : "";

export const client = new Anthropic(); // reads ANTHROPIC_API_KEY

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

// Until real sign-in exists, an access code keeps strangers from starting paid runs.
export function checkAccess(req: Request): Response | null {
  const code = process.env.BULDEE_ACCESS_CODE;
  if (!code) return null;
  if (req.headers.get("x-buldee-code") === code) return null;
  return json({ error: "access_code" }, 401);
}

export function missingConfiguration(tool: "takeoff" | "estimate" | "any" = "any"): string[] {
  const missing = ["ANTHROPIC_API_KEY", "BULDEE_ENVIRONMENT_ID"].filter(k => !process.env[k]);
  if (tool === "takeoff" && !AGENT_ID) missing.push("BULDEE_TAKEOFF_AGENT_ID");
  if (tool === "estimate" && !ESTIMATE_AGENT_ID) missing.push("BULDEE_ESTIMATE_AGENT_ID");
  if (tool === "any" && !AGENT_ID && !ESTIMATE_AGENT_ID) missing.push("BULDEE_TAKEOFF_AGENT_ID or BULDEE_ESTIMATE_AGENT_ID");
  return missing;
}

export function configured(tool: "takeoff" | "estimate" | "any" = "any"): Response | null {
  const missing = missingConfiguration(tool);
  return missing.length ? json({ error: "not_configured", missing }, 503) : null;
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
