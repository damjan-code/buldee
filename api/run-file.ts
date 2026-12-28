// GET /api/run-file?id=sesn_...&file=file_... - download a run's Excel file.
import { checkAccess, client, configured, json, publicReason } from "../lib/anthropic.js";
import { billFromMeta } from "../lib/billing.js";

export async function GET(req: Request): Promise<Response> {
  const denied = checkAccess(req) ?? configured();
  if (denied) return denied;
  const q = new URL(req.url).searchParams;
  const id = q.get("id") ?? "", fileId = q.get("file") ?? "";
  if (!/^sesn_[A-Za-z0-9]+$/.test(id) || !/^file_[A-Za-z0-9]+$/.test(fileId)) return json({ error: "bad_id" }, 400);

  try {
    return await serve(id, fileId);
  } catch (e) {
    // Say what went wrong, so the page can tell the person instead of a bare "couldn't open".
    console.error("run-file failed", id, fileId, e);
    const status = (e as { status?: number }).status;
    return json({ error: "download_failed", detail: publicReason(String((e as Error)?.message ?? e).slice(0, 300)) }, status && status >= 400 && status < 600 ? status : 502);
  }
}

async function serve(id: string, fileId: string): Promise<Response> {
  // A billed run's file is only served once its charge went through (see api/run-status.ts).
  const session = await client.beta.sessions.retrieve(id);
  const st = billFromMeta((session as { metadata?: Record<string, string> }).metadata, 0).state;
  if (st === "pending" || st === "declined") return json({ error: "payment_required" }, 402);

  // Only serve files that this run wrote.
  let name = "";
  for await (const f of client.beta.files.list({ scope_id: id, betas: ["managed-agents-2026-04-01"] })) {
    if (f.id === fileId) { name = f.filename; break; }
  }
  if (!name) return json({ error: "not_found" }, 404);

  const resp = await client.files.download(fileId);
  return new Response(resp.body, {
    headers: {
      "content-type": /\.pdf$/i.test(name) ? "application/pdf"
        : /\.docx$/i.test(name) ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
      "cache-control": "no-store",
    },
  });
}
