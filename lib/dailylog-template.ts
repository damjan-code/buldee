// The site-wide daily log template (Damjan 2026-12-07: "it shall run from one template that we can upload
// in Vercel"). Upload it in Vercel > Storage > the Blob store > Browser, in a folder named "templates",
// with "daily log" in the file name (e.g. templates/Daily Log Template.docx). Word (.docx/.dotx) or Excel
// (.xlsx/.xltx). Replacing the file there changes every later run; no redeploy needed.
import { toFile } from "@anthropic-ai/sdk";
import { get, list } from "@vercel/blob";
import { client } from "./anthropic.js";

export type DailyLogTemplate = { name: string; kind: "docx" | "xlsx"; url: string; uploadedAt: string };

export async function findTemplate(): Promise<DailyLogTemplate | null> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return null;
  try {
    const { blobs } = await list({ prefix: "templates/", limit: 100 });
    const hits = blobs
      .filter((b) => /daily[\s_-]*log/i.test(b.pathname) && /\.(docx|dotx|xlsx|xltx)$/i.test(b.pathname))
      .sort((a, b) => +new Date(b.uploadedAt) - +new Date(a.uploadedAt));
    const b = hits[0];
    if (!b) return null;
    const name = decodeURIComponent(b.pathname.split("/").pop() || "Daily Log Template.docx");
    return { name, kind: /\.(docx|dotx)$/i.test(name) ? "docx" : "xlsx", url: b.url, uploadedAt: new Date(b.uploadedAt).toISOString() };
  } catch (e) {
    console.error("looking for the daily log template failed", e);
    return null;
  }
}

// The template in the Files API, uploaded once per template version (per server instance).
const staged = new Map<string, string>();
export async function templateFileId(t: DailyLogTemplate): Promise<string> {
  const key = t.url + "|" + t.uploadedAt;
  const have = staged.get(key);
  if (have) return have;
  const access = /\.private\.blob\.vercel-storage\.com$/.test(new URL(t.url).hostname) ? "private" : "public";
  const g = await get(t.url, { access });
  if (!g || g.statusCode !== 200 || !g.stream) throw new Error("template_missing");
  const up = await client.files.upload({ file: await toFile(new Response(g.stream), t.name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "_")) });
  staged.set(key, up.id);
  return up.id;
}
