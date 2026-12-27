// POST /api/import-link - copies the files behind a Dropbox shared link into the Anthropic Files API.
// Body: { url }. Returns { files: [{ fileId, name, size, sig }] }, the same ids /api/stage-file gives,
// so a run can use them without the browser downloading anything.
import { toFile } from "@anthropic-ai/sdk";
import { checkAccess, client, configured, json, signFile } from "../lib/anthropic.js";
import { LinkError, filesFromLink } from "../lib/dropbox.js";
import { safeName } from "./stage-file.js";

export async function POST(req: Request): Promise<Response> {
  const denied = checkAccess(req) ?? configured();
  if (denied) return denied;
  const { url } = (await req.json().catch(() => ({}))) as { url?: unknown };
  const files: { fileId: string; name: string; size: number; sig: string }[] = [];
  try {
    for await (const f of filesFromLink(typeof url === "string" ? url : "")) {
      const name = safeName(f.name);
      const up = await client.files.upload({ file: await toFile(f.data, name) });
      files.push({ fileId: up.id, name, size: f.size, sig: signFile(up.id) });
    }
    return json({ files });
  } catch (e) {
    // All or nothing: a take off on part of a bid set would be wrong without anyone noticing.
    await Promise.all(files.map((f) => client.files.delete(f.fileId).catch(() => {})));
    if (e instanceof LinkError) return json({ error: e.code }, e.code === "dropbox_failed" ? 502 : 400);
    console.error("import-link failed", e);
    return json({ error: "import_failed" }, 502);
  }
}
