// POST /api/stage-file - moves one uploaded file from Vercel Blob into the Anthropic Files API.
// Body: { url, name }. Called once per file, so a large bid set never has to fit in one request.
import { toFile } from "@anthropic-ai/sdk";
import { del, get } from "@vercel/blob";
import { checkAccess, client, configured, json, signFile } from "../lib/anthropic.js";

export const safeName = (s: string) => s.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "_").slice(0, 120) || "file";

export async function POST(req: Request): Promise<Response> {
  const denied = checkAccess(req) ?? configured();
  if (denied) return denied;
  const { url, name } = (await req.json().catch(() => ({}))) as { url?: string; name?: string };
  const host = url ? new URL(url).hostname : "";
  const access = /\.public\.blob\.vercel-storage\.com$/.test(host) ? "public" : /\.private\.blob\.vercel-storage\.com$/.test(host) ? "private" : null;
  if (!url || !access) return json({ error: "bad_file_url" }, 400);
  try {
    const g = await get(url, { access });
    if (!g || g.statusCode !== 200 || !g.stream) return json({ error: "blob_missing" }, 400);
    const up = await client.files.upload({ file: await toFile(new Response(g.stream), safeName(name ?? "file")) });
    return json({ fileId: up.id, name: safeName(name ?? "file"), sig: signFile(up.id) });
  } finally {
    await del(url).catch(() => {});
  }
}
