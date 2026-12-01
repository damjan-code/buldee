// Issues short-lived tokens so the browser uploads job files (up to 500 MB each)
// straight to Vercel Blob; function request bodies are capped at 4.5 MB.
// GET is a quick check run before every upload: is a Blob store connected, and is it
// public or private? The page uploads with whichever access the store accepts.
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { put, del } from "@vercel/blob";
import { MAX_BYTES, checkAccess, json } from "../lib/anthropic.js";

process.env.VERCEL_BLOB_RETRIES ??= "2";

export async function GET(req: Request): Promise<Response> {
  const denied = checkAccess(req);
  if (denied) return denied;
  if (!process.env.BLOB_READ_WRITE_TOKEN) return json({ error: "no_blob_store" }, 503);
  const errors: string[] = [];
  for (const access of ["public", "private"] as const) {
    try {
      const b = await put("buldee-check/ping.txt", "ok", { access, addRandomSuffix: true, contentType: "text/plain" });
      await del(b.url).catch(() => {});
      return json({ access });
    } catch (e) {
      errors.push(`${access}: ${(e as Error).message}`);
    }
  }
  return json({ error: "blob_store", message: errors.join(" | ").slice(0, 500) }, 503);
}

export async function POST(req: Request): Promise<Response> {
  const body = (await req.json()) as HandleUploadBody;
  if (body.type === "blob.generate-client-token") {
    const denied = checkAccess(req);
    if (denied) return denied;
  }
  try {
    const result = await handleUpload({
      body,
      request: req,
      onBeforeGenerateToken: async () => ({
        maximumSizeInBytes: MAX_BYTES,
        addRandomSuffix: true,
      }),
      onUploadCompleted: async () => {},
    });
    return json(result);
  } catch (e) {
    return json({ error: (e as Error).message }, 400);
  }
}
