// POST /api/runs - start a Take Off, Estimate or Daily Log run.
// Body: { job, files: [{fileId, name, sig}] (from /api/stage-file), company?: {name, slogan, addr, tel, email, web, logo?}, tool?: "takeoff" | "estimate" | "dailylog", markup?: number, log?: {...} }
// A Daily Log run carries the answers the person gave on the page (log); its files (site photos, field notes) are optional.
// The browser uploads each file to Vercel Blob (api/upload.ts), then /api/stage-file moves it into the Files API.
import { toFile } from "@anthropic-ai/sdk";
import {
  AGENT_ID, estimateAgentId, dailylogAgentId, ENVIRONMENT_ID, RUN_BUDGET_CENTS,
  checkAccess, client, configured, fileSigOk, json, splitAgentId,
  publicReason,
} from "../lib/anthropic.js";
import { MARKUP_PERCENT, PRICE_TEXT, PRICING, billingOn, customerFromReq } from "../lib/billing.js";
import { modeOf } from "../lib/live.js";
import { readSession, sql } from "../lib/accounts.js";

// Damjan 2026-12-13: the job name always comes from the front pages of the drawings and/or the
// specifications, never from the file names or the Job bar.
const JOB_NAME_RULE =
  "Project name (Summary A1 and the file's project name): take it only from the front pages: the drawing cover sheet (and its title block) " +
  "and the specifications cover / title page. Compare the two and use only the job name itself: leave out the owner, address, architect, " +
  "project or bid numbers, dates, phase and document labels such as 'Bid Set' or 'Construction Documents'. If they word it differently, " +
  "use the drawing cover's wording and note the specification's wording under Key Assumptions. If an uploaded takeoff is being priced and " +
  "there are no drawings or specifications, keep the takeoff's project name. ";

type Company = { name?: string; slogan?: string; addr?: string; tel?: string; fax?: string; email?: string; web?: string; color?: string; logo?: string | null };
type Body = { job?: string; files?: { fileId: string; name: string; sig: string }[]; company?: Company | null; tool?: string; markup?: number; free?: boolean; split?: boolean; project?: Record<string, unknown>; log?: Record<string, unknown> };

const safeName = (s: string) => s.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "_").slice(0, 120) || "file";

// Daily log file name, as the dailylog skill names it: "Daily Log - <Job> - MM.DD.YYYY.docx" (plus a .pdf).
function dailyLogName(job: string, date: string, ext = "xlsx"): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  return `Daily Log - ${job} - ${m ? `${m[2]}.${m[3]}.${m[1]}` : date}.${ext}`;
}

// Anthropic errors (no credit, wrong agent ID, file expired...) come back as a short reason the page can show,
// instead of a bare 500.
export async function POST(req: Request): Promise<Response> {
  try {
    return await start(req);
  } catch (e) {
    const err = e as { status?: number; message?: string; error?: { error?: { message?: string } } };
    const msg = String(err?.error?.error?.message || err?.message || "unknown error").replace(/\s+/g, " ").slice(0, 300);
    console.error("runs: start failed", err?.status, msg);
    return json({ error: "start_failed", status: err?.status ?? null, detail: publicReason(msg) }, 502);
  }
}

async function start(req: Request): Promise<Response> {
  const body = (await req.json().catch(() => ({}))) as Body;
  const tool = body.tool === "estimate" ? "estimate" : body.tool === "dailylog" ? "dailylog" : "takeoff";
  const denied = checkAccess(req) ?? configured(tool === "takeoff" ? "takeoff" : "any");
  if (denied) return denied;
  // Pay per run: a saved card is needed before the run starts; it's charged after the run finishes.
  // New users' first 3 take offs are free (counted on the page until accounts have a database).
  const free = tool === "takeoff" && body.free === true;
  const customer = billingOn(modeOf(req)) && !free ? customerFromReq(req) : null;
  if (billingOn(modeOf(req)) && !free && !customer) return json({ error: "card_required" }, 402);
  const markup = Math.min(100, Math.max(0, Number(body.markup ?? 15) || 0));
  const job = safeName((body.job ?? "").trim() || "Job");
  const files = body.files ?? [];
  const daily = tool === "dailylog";
  if (!files.length && !daily) return json({ error: "no_files" }, 400);
  const log = daily && body.log && typeof body.log === "object" && !Array.isArray(body.log) ? body.log : null;
  if (daily && !log) return json({ error: "no_log" }, 400);
  const logJson = log ? JSON.stringify(log, null, 2) : "";
  if (logJson.length > 100_000) return json({ error: "too_large" }, 413);
  const logDate = log && typeof log.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(log.date) ? log.date : new Date().toISOString().slice(0, 10);
  if (files.some((f) => !f.fileId || !fileSigOk(f.fileId, f.sig))) return json({ error: "bad_file" }, 400);

  // Test-only: the split take off (trade groups in parallel). Normal runs never use it.
  let agent = tool === "estimate" ? await estimateAgentId() : AGENT_ID;
  if (!agent) return json({ error: "start_failed", detail: "The estimate agent isn't set up yet. Run buldee.ai/setup.html once." }, 503);
  if (daily) {
    agent = await dailylogAgentId();
    if (!agent) return json({ error: "not_configured", detail: "The Daily Log agent isn't set up yet. Run buldee.ai/setup.html once." }, 503);
  }
  const split = tool === "takeoff" && body.split === true;
  if (split) {
    agent = await splitAgentId();
    if (!agent) return json({ error: "start_failed", detail: "The split take off agent isn't set up yet. Run buldee.ai/setup.html once." }, 503);
  }

  const used = new Set<string>();
  const resources: { type: "file"; file_id: string; mount_path: string }[] = files.map((f) => {
    let n = safeName(f.name), k = 2;
    while (used.has(n.toLowerCase())) n = safeName(f.name).replace(/(\.[^.]*)?$/, (ext) => ` (${k++})${ext}`);
    used.add(n.toLowerCase());
    return { type: "file" as const, file_id: f.fileId, mount_path: `/job/${n}` };
  });
  {
    const c = body.company;
    if (c && (c.name || c.slogan || c.logo || c.addr || c.tel || c.email)) {
      const { logo, ...info } = c;
      const meta = await client.files.upload({
        file: await toFile(Buffer.from(JSON.stringify(info, null, 2)), "company.json", { type: "application/json" }),
      });
      resources.push({ type: "file", file_id: meta.id, mount_path: "/company/company.json" });
      const m = typeof logo === "string" ? /^data:image\/png;base64,(.+)$/.exec(logo) : null;
      if (m) {
        const img = await client.files.upload({ file: await toFile(Buffer.from(m[1], "base64"), "logo.png", { type: "image/png" }) });
        resources.push({ type: "file", file_id: img.id, mount_path: "/company/logo.png" });
      }
    }
  }
  if (log) {
    const meta = await client.files.upload({
      file: await toFile(Buffer.from(logJson), "daily-log.json", { type: "application/json" }),
    });
    resources.push({ type: "file", file_id: meta.id, mount_path: "/log/daily-log.json" });
  }
  // Daily logs come out as Word plus PDF on the template script bundled with the dailylog skill.
  const outFile = daily ? dailyLogName(job, logDate, "docx") : `${job} - Buldee Estimate Template.xlsx`;

  const session = await client.beta.sessions.create({
    agent,
    environment_id: ENVIRONMENT_ID,
    title: `${tool === "estimate" ? "Estimate" : daily ? `Daily Log ${logDate}` : split ? "Take Off (split test)" : "Take Off"} - ${job}`,
    resources,
    metadata: { job, tool, ...(split ? { split: "1" } : {}), ...(free ? { free: "1" } : {}), ...(customer ? { stripe_customer: customer, pricing: PRICING, stripe_mode: modeOf(req) } : {}) },
    ...(RUN_BUDGET_CENTS ? { budget: { type: "limit" as const, max_list_cost: { amount: RUN_BUDGET_CENTS, currency: "USD" } } } : {}),
    initial_events: [
      {
        type: "user.message",
        content: [{
          type: "text",
          text: daily
            ? `Run the dailylog skill for the job "${job}" on ${logDate}, following its "Running on Buldee" section. ` +
              `The answers from the page are in /mnt/session/uploads/log/daily-log.json; any site photos and field notes are in /mnt/session/uploads/job/. ` +
              `Build it with the skill's template script (template/build_daily_log.py in the dailylog skill folder; find it with: find / -name build_daily_log.py -path "*dailylog*" 2>/dev/null). ` +
              `Save the Word file as /mnt/session/outputs/${outFile} and its PDF as /mnt/session/outputs/${outFile.replace(/\.docx$/, ".pdf")}.`
            : tool === "estimate"
            ? `Run the estimate skill with a markup of ${markup}%. The job files are in /mnt/session/uploads/job/. ${JOB_NAME_RULE}` +
              `If they include a takeoff (.xlsx), price it; otherwise run the takeoff skill first, then price it. ` +
              `Save the result as /mnt/session/outputs/${outFile}.`
            : `Run the takeoff skill. The job files are in /mnt/session/uploads/job/. ${JOB_NAME_RULE}` +
              `Save the result as /mnt/session/outputs/${outFile}.`,
        }],
      },
    ],
  });

  await saveToAccount(req, body.project, session.id);
  return json({ runId: session.id, status: session.status, outFile });
}

// Put the new run in the person's My projects on the server right away, so it shows while it's
// running on any browser, even if the page closes before it saves its own list.
async function saveToAccount(req: Request, project: unknown, runId: string): Promise<void> {
  try {
    const email = readSession(req);
    if (!email || !project || typeof project !== "object" || Array.isArray(project)) return;
    const rec = { ...(project as Record<string, unknown>), live: true, runId, status: "running", sample: false };
    if (JSON.stringify(rec).length > 20_000) return;
    const { q, ready } = sql(); await ready;
    await q`UPDATE buldee_accounts SET projects = ${JSON.stringify([rec])}::jsonb || COALESCE(projects, '[]'::jsonb), updated_at = now()
            WHERE email = ${email} AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(COALESCE(projects, '[]'::jsonb)) p WHERE p->>'runId' = ${runId})`;
  } catch (e) { console.error("saving the run to the account failed", e); }
}

// GET /api/runs - lets the page know whether live runs are switched on.
// Also says whether an access code is needed and whether the one sent (x-buldee-code) is right,
// so the page can ask for it before uploading anything.
export async function GET(req: Request): Promise<Response> {
  return json({
    ready: configured("takeoff") === null,
    estimate: configured("any") === null && !!(await estimateAgentId()),
    dailylog: configured("any") === null && !!(await dailylogAgentId()),
    needsCode: !!process.env.BULDEE_ACCESS_CODE,
    billing: billingOn(modeOf(req)) ? { markupPercent: MARKUP_PERCENT, priceText: PRICE_TEXT } : null,
    codeOk: checkAccess(req) === null,
  });
}
