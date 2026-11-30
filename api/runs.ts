// POST /api/runs - start a Take Off or Estimate run.
// Body: { job, files: [{fileId, name, sig}] (from /api/stage-file), company?: {name, slogan, addr, tel, email, web, logo?}, tool?: "takeoff" | "estimate", markup?: number }
// The browser uploads each file to Vercel Blob (api/upload.ts), then /api/stage-file moves it into the Files API.
import { toFile } from "@anthropic-ai/sdk";
import {
  AGENT_ID, ESTIMATE_AGENT_ID, ENVIRONMENT_ID, RUN_BUDGET_CENTS,
  checkAccess, client, configured, fileSigOk, json, missingConfiguration,
} from "../lib/anthropic.js";

type Company = { name?: string; slogan?: string; addr?: string; tel?: string; fax?: string; email?: string; web?: string; logo?: string | null };
type Body = { job?: string; files?: { fileId: string; name: string; sig: string }[]; company?: Company | null; tool?: string; markup?: number };

const safeName = (s: string) => s.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "_").slice(0, 120) || "file";

export async function POST(req: Request): Promise<Response> {
  const body = (await req.json().catch(() => ({}))) as Body;
  const tool = body.tool === "estimate" ? "estimate" : "takeoff";
  const denied = checkAccess(req) ?? configured(tool);
  if (denied) return denied;
  const markup = Math.min(100, Math.max(0, Number(body.markup ?? 15) || 0));
  const job = safeName((body.job ?? "").trim() || "Job");
  const files = body.files ?? [];
  if (!files.length) return json({ error: "no_files" }, 400);
  if (files.some((f) => !f.fileId || !fileSigOk(f.fileId, f.sig))) return json({ error: "bad_file" }, 400);

  const used = new Set<string>();
  const resources: { type: "file"; file_id: string; mount_path: string }[] = files.map((f) => {
    let n = safeName(f.name), k = 2;
    while (used.has(n.toLowerCase())) n = safeName(f.name).replace(/(\.[^.]*)?$/, (ext) => ` (${k++})${ext}`);
    used.add(n.toLowerCase());
    return { type: "file" as const, file_id: f.fileId, mount_path: `/job/${n}` };
  });
  {
    const c = body.company;
    if (c && (c.name || c.slogan || c.logo)) {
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

  const session = await client.beta.sessions.create({
    agent: tool === "estimate" ? ESTIMATE_AGENT_ID : AGENT_ID,
    environment_id: ENVIRONMENT_ID,
    title: `${tool === "estimate" ? "Estimate" : "Take Off"} - ${job}`,
    resources,
    ...(RUN_BUDGET_CENTS ? { budget: { type: "limit" as const, max_list_cost: { amount: RUN_BUDGET_CENTS, currency: "USD" } } } : {}),
    initial_events: [
      {
        type: "user.message",
        content: [{
          type: "text",
          text: (tool === "estimate"
            ? `Run the estimate skill for the job "${job}" with a markup of ${markup}%. The job files are in /mnt/session/uploads/job/. ` +
              `If they include a takeoff (.xlsx), price it; otherwise run the daskal-takeoff skill first, then price it. ` +
              `Save the result as /mnt/session/outputs/${job} - Buldee Estimate Template.xlsx.`
            : `Run the daskal-takeoff skill for the job "${job}". The job files are in /mnt/session/uploads/job/. ` +
              `Save the result as /mnt/session/outputs/${job} - Buldee Estimate Template.xlsx.`) +
            ` When creating a takeoff (rather than pricing an uploaded takeoff), follow this complete daskal-takeoff workflow, not a sample or abbreviated spreadsheet: ` +
            `First inventory every uploaded file and map every drawing page to its sheet number. Read project information, bid form, specifications and addenda before quantities. ` +
            `Fill all seven project-info fields with document sources; do not mistake a table of contents for the architect. ` +
            `Then render the drawings, measure/count all in-scope work by trade, build the detailed trade tabs with marked-up drawing evidence, and link their quantities to Summary. ` +
            `Reconcile every sheet/keynote and scope requirement to a takeoff item or an explicit exclusion/RFI in Key Assumptions. ` +
            `Check dates, duration, liquidated damages, allowances, alternates, formulas, waste factors, trade coverage and drawing images before saving. ` +
            `Never invent quantities, reuse demo values, or claim unread documents were reviewed. If inputs are missing or unreadable, explicitly identify them and the unquantified scope.`,
        }],
      },
    ],
  });

  return json({ runId: session.id, status: session.status });
}

// GET /api/runs - lets the page know whether live runs are switched on.
export async function GET(): Promise<Response> {
  return json({
    ready: configured("takeoff") === null, estimate: configured("estimate") === null,
    missing: { takeoff: missingConfiguration("takeoff"), estimate: missingConfiguration("estimate") },
  });
}
