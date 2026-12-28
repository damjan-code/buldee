// What a run has cost so far, while it is still working. The session's own list_cost can leave out the
// model's work until the run stops, so the finished model requests are priced here at public list rates.
// Display only: charges always use the session's list_cost once the run is done (see run-status.ts).
import { client } from "./anthropic.js";

// US dollars per million tokens (platform.claude.com/docs/en/about-claude/pricing, Dec 27, 2026).
// Fast mode doubles every rate. A model that isn't listed gets no estimate, only list_cost.
const OPUS = { input: 4, cacheWrite: 5, cacheRead: 0.2, output: 20 };
const RATES: Record<string, typeof OPUS> = { "claude-opus-5-5": OPUS, "claude-opus-5-6": OPUS };
const FAST = 2;
const RUNTIME_CENTS_PER_SECOND = 8 / 3600; // $0.08 an hour
const WEB_SEARCH_CENTS = 1; // $10 per 1,000

export interface RequestUsage {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens: number;
  cache_creation_input_tokens: number;
  speed?: string | null;
}

export function requestsCents(model: string, requests: RequestUsage[]): number {
  const r = RATES[model];
  if (!r) return 0;
  let dollars = 0;
  for (const u of requests) {
    const t = u.input_tokens * r.input + u.output_tokens * r.output + u.cache_read_input_tokens * r.cacheRead + u.cache_creation_input_tokens * r.cacheWrite;
    dollars += (t / 1e6) * (u.speed === "fast" ? FAST : 1);
  }
  return dollars * 100;
}

/** Whole cents used so far: never below what the session itself reports. */
export async function liveCostCents(id: string, model: string, listCents: number, activeSeconds: number, searches: number): Promise<number> {
  if (!RATES[model]) return listCents;
  try {
    const used: RequestUsage[] = [];
    for await (const e of client.beta.sessions.events.list(id, { types: ["span.model_request_end"], limit: 100 })) {
      if (e.type === "span.model_request_end" && e.model_usage) used.push(e.model_usage);
    }
    const cents = requestsCents(model, used) + activeSeconds * RUNTIME_CENTS_PER_SECOND + searches * WEB_SEARCH_CENTS;
    return Math.max(listCents, Math.round(cents));
  } catch (e) {
    console.error("run-status: live cost failed", id, e);
    return listCents;
  }
}
