// GET /api/weather?address=...&date=YYYY-MM-DD - weather for the daily log form (lib/weather.ts).
// Free National Weather Service data, so no access code is needed; the site gate still covers it.
import { json } from "../lib/anthropic.js";
import { weatherFor } from "../lib/weather.js";

export async function GET(req: Request): Promise<Response> {
  const q = new URL(req.url).searchParams;
  const address = (q.get("address") ?? "").slice(0, 300);
  const date = q.get("date") ?? "";
  try {
    const r = await weatherFor(address, date);
    return json(r, r.ok ? 200 : r.error === "address_not_found" || r.error === "no_address" || r.error === "bad_date" ? 400 : 404);
  } catch (e) {
    console.error("weather failed", e);
    return json({ ok: false, error: "unavailable", detail: String((e as Error)?.message ?? e).slice(0, 200) }, 502);
  }
}
