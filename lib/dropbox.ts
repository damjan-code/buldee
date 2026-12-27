// Reads the files behind a Dropbox shared link. A file link gives that file; a folder link
// (or a link to a .zip) gives every file inside.
import { createWriteStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import yauzl from "yauzl";
import { MAX_BYTES } from "./anthropic.js";

// A zip is unpacked from the function's /tmp, which holds 500 MB.
export const MAX_ZIP_BYTES = 450 * 1024 * 1024;

export class LinkError extends Error {
  constructor(public code: "bad_link" | "not_shared" | "too_large" | "empty" | "dropbox_failed") {
    super(code);
  }
}

export interface LinkedFile { name: string; size: number; data: Buffer }

const allowedHost = (h: string) => /(^|\.)(dropbox\.com|dropboxusercontent\.com)$/.test(h);

/** The direct-download form of a shared link, or null if it isn't a Dropbox link. */
export function downloadUrl(raw: string): URL | null {
  let u: URL;
  try { u = new URL(raw); } catch { return null; }
  if (u.protocol !== "https:" || u.port || u.username || !/(^|\.)dropbox\.com$/.test(u.hostname)) return null;
  u.searchParams.delete("raw");
  u.searchParams.set("dl", "1");
  return u;
}

// Redirects are followed by hand so the server only ever talks to Dropbox.
async function open(url: URL): Promise<Response> {
  for (let i = 0, cookies = ""; i < 8; i++) {
    const r = await fetch(url, { redirect: "manual", headers: cookies ? { cookie: cookies } : {} });
    if (r.status < 300 || r.status >= 400) return r;
    const to = r.headers.get("location");
    await r.body?.cancel();
    if (!to) break;
    const next = new URL(to, url);
    if (next.protocol !== "https:" || next.port || !allowedHost(next.hostname)) throw new LinkError("not_shared");
    cookies = next.hostname === url.hostname ? r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ") : "";
    url = next;
  }
  throw new LinkError("dropbox_failed");
}

export function fileNameFrom(disposition: string | null, url: URL): string {
  const star = /filename\*=UTF-8''([^;]+)/i.exec(disposition ?? "")?.[1];
  const plain = /filename="([^"]+)"/i.exec(disposition ?? "")?.[1];
  const last = url.pathname.split("/").filter(Boolean).pop() ?? "file";
  try { return decodeURIComponent(star ?? "") || plain || decodeURIComponent(last); } catch { return plain || last; }
}

// Counts the bytes as they arrive: Dropbox doesn't state the size of a folder's zip.
function limit(max: number): Transform {
  let n = 0;
  return new Transform({
    transform(chunk: Buffer, _enc, done) {
      n += chunk.length;
      if (n > max) done(new LinkError("too_large")); else done(null, chunk);
    },
  });
}

async function buffer(from: Readable, max: number): Promise<Buffer> {
  const parts: Buffer[] = [];
  await pipeline(from, limit(max), async (src) => { for await (const c of src) parts.push(c as Buffer); });
  return Buffer.concat(parts);
}

const JUNK = /(^|\/)(__MACOSX\/|\.|Thumbs\.db$|desktop\.ini$)/i;

/** Folder names are kept in front of the file name, so two "Drawings.pdf" in different folders stay apart.
 *  Long paths lose their front, never the extension (safeName allows 120 characters). */
export const entryName = (path: string) => path.split("/").filter(Boolean).join(" - ").slice(-120);

async function* unzip(path: string): AsyncGenerator<LinkedFile> {
  // decodeStrings is off because Dropbox puts a "/" entry in its zips, which yauzl otherwise rejects.
  const zip = await yauzl.openPromise(path, { decodeStrings: false });
  try {
    for await (const entry of zip.eachEntry()) {
      const name = (entry.fileName as unknown as Buffer).toString("utf8").replace(/\\/g, "/");
      if (name.endsWith("/") || JUNK.test(name) || !entry.uncompressedSize) continue;
      if (entry.uncompressedSize > MAX_BYTES) throw new LinkError("too_large");
      const data = await buffer(await zip.openReadStreamPromise(entry), MAX_BYTES);
      yield { name: entryName(name), size: data.length, data };
    }
  } finally {
    zip.close();
  }
}

/** Yields the link's files one at a time, so only one is held in memory. */
export async function* filesFromLink(raw: string): AsyncGenerator<LinkedFile> {
  const url = downloadUrl(raw);
  if (!url) throw new LinkError("bad_link");
  const r = await open(url);
  // A deleted, private or password-protected link answers with a web page instead of an attachment.
  const disposition = r.headers.get("content-disposition");
  if (!r.ok || !r.body || !/attachment/i.test(disposition ?? "")) {
    await r.body?.cancel();
    throw new LinkError(r.status >= 500 || r.status === 429 ? "dropbox_failed" : "not_shared");
  }
  const name = fileNameFrom(disposition, url);
  const body = Readable.fromWeb(r.body as import("node:stream/web").ReadableStream);
  if (!/\.zip$/i.test(name)) {
    const data = await buffer(body, MAX_BYTES);
    if (!data.length) throw new LinkError("empty");
    yield { name, size: data.length, data };
    return;
  }
  const dir = await mkdtemp(join(tmpdir(), "dropbox-"));
  try {
    const path = join(dir, "folder.zip");
    await pipeline(body, limit(MAX_ZIP_BYTES), createWriteStream(path));
    let any = false;
    for await (const f of unzip(path)) { any = true; yield f; }
    if (!any) throw new LinkError("empty");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
