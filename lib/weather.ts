// Weather for a daily log: the job address and date in, conditions, high/low (°F), precipitation and wind out.
// Free US government sources, no keys: the Census geocoder finds the address, then the National Weather
// Service gives the nearest station's observations (kept about 7 days) and its forecast (for today and
// the next days). The dailylog skill wants the station named, so the result says where the numbers came from.

const UA = { "user-agent": "Buldee daily log (https://buldee.ai)", accept: "application/geo+json, application/json" };

export type Weather = {
  conditions: string;
  highF: number | null;
  lowF: number | null;
  precip: string;
  wind: string;
  source: string;
  place: string;
};
export type WeatherResult = { ok: true; weather: Weather } | { ok: false; error: string };

type Fetch = typeof fetch;

async function getJson(f: Fetch, url: string): Promise<any> {
  const r = await f(url, { headers: UA, signal: AbortSignal.timeout(9000) });
  if (!r.ok) throw new Error(`${new URL(url).hostname} ${r.status}`);
  return r.json();
}

export async function geocode(f: Fetch, address: string): Promise<{ lat: number; lon: number; matched: string } | null> {
  const u = new URL("https://geocoding.geo.census.gov/geocoder/locations/onelineaddress");
  u.searchParams.set("address", address);
  u.searchParams.set("benchmark", "Public_AR_Current");
  u.searchParams.set("format", "json");
  const d = await getJson(f, u.toString());
  const m = d?.result?.addressMatches?.[0];
  if (!m?.coordinates) return null;
  return { lat: Number(m.coordinates.y), lon: Number(m.coordinates.x), matched: String(m.matchedAddress ?? address) };
}

// Minutes the time zone is ahead of UTC at a moment (negative in the US).
export function tzOffsetMin(tz: string, utcMs: number): number {
  const p: Record<string, number> = {};
  for (const x of new Intl.DateTimeFormat("en-US", {
    timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(new Date(utcMs))) if (x.type !== "literal") p[x.type] = Number(x.value);
  return (Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(utcMs / 1000) * 1000) / 60000;
}
export function localDate(tz: string, utcMs: number): string {
  return new Date(utcMs + tzOffsetMin(tz, utcMs) * 60000).toISOString().slice(0, 10);
}
function dayBounds(tz: string, date: string): [number, number] {
  const [y, m, d] = date.split("-").map(Number);
  const noon = Date.UTC(y, m - 1, d, 12);
  const off = tzOffsetMin(tz, noon) * 60000;
  return [Date.UTC(y, m - 1, d) - off, Date.UTC(y, m - 1, d + 1) - off];
}
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + "T12:00Z") - Date.parse(a + "T12:00Z")) / 86400000);

const cToF = (c: number) => Math.round(c * 9 / 5 + 32);
const kmhToMph = (k: number) => Math.round(k / 1.609344);
const num = (v: any): number | null => (typeof v === "number" && isFinite(v) ? v : null);

// What the station reported during the day.
export function summarizeObs(features: any[], tz: string) {
  const obs = features.map((x) => x?.properties).filter(Boolean)
    .map((p) => ({ t: Date.parse(p.timestamp), temp: num(p.temperature?.value), text: String(p.textDescription ?? "").trim(),
      wind: num(p.windSpeed?.value), gust: num(p.windGust?.value), rain: num(p.precipitationLastHour?.value) }))
    .filter((o) => isFinite(o.t)).sort((a, b) => a.t - b.t);
  const temps = obs.map((o) => o.temp).filter((v): v is number => v !== null);
  // Conditions during working hours (7 AM to 5 PM local), most frequent first.
  const hour = (t: number) => new Date(t + tzOffsetMin(tz, t) * 60000).getUTCHours();
  const work = obs.filter((o) => o.text && hour(o.t) >= 7 && hour(o.t) < 17);
  const counts = new Map<string, number>();
  for (const o of work.length ? work : obs.filter((o) => o.text)) counts.set(o.text, (counts.get(o.text) ?? 0) + 1);
  // The two most frequent, in the order they happened.
  const order = [...counts.keys()];
  const texts = [...counts.entries()].sort((a, b) => b[1] - a[1]).map((e) => e[0]).slice(0, 2).sort((a, b) => order.indexOf(a) - order.indexOf(b));
  // Hourly precipitation: the largest report in each clock hour, added up (special reports repeat the hour).
  const perHour = new Map<number, number>();
  for (const o of obs) if (o.rain !== null) { const h = Math.floor(o.t / 3600000); perHour.set(h, Math.max(perHour.get(h) ?? 0, o.rain)); }
  const rainMm = [...perHour.values()].reduce((a, b) => a + b, 0);
  const winds = obs.map((o) => o.wind).filter((v): v is number => v !== null);
  const gusts = obs.map((o) => o.gust).filter((v): v is number => v !== null);
  return {
    count: obs.length,
    highF: temps.length ? cToF(Math.max(...temps)) : null,
    lowF: temps.length ? cToF(Math.min(...temps)) : null,
    conditions: texts.join(", then "),
    precip: perHour.size ? (rainMm > 0 ? `${(rainMm / 25.4).toFixed(2)} in` : "None") : "",
    wind: winds.length ? `Up to ${kmhToMph(Math.max(...winds))} mph${gusts.length ? `, gusts ${kmhToMph(Math.max(...gusts))} mph` : ""}` : "",
  };
}

// What the forecast says for the day (day period = high, night period = low).
export function summarizeForecast(periods: any[], tz: string, date: string) {
  const ps = periods.filter((p) => p?.startTime && localDate(tz, Date.parse(p.startTime)) === date);
  const day = ps.find((p) => p.isDaytime), night = ps.find((p) => !p.isDaytime);
  const main = day ?? night;
  const pop = num(main?.probabilityOfPrecipitation?.value);
  return {
    found: !!main,
    highF: day ? num(day.temperature) : null,
    lowF: night ? num(night.temperature) : null,
    conditions: main ? String(main.shortForecast ?? "") : "",
    precip: pop !== null ? `${pop}% chance (forecast)` : "",
    wind: main?.windSpeed ? `${main.windDirection ? main.windDirection + " " : ""}${main.windSpeed}` : "",
  };
}

export async function weatherFor(address: string, date: string, f: Fetch = fetch, now = Date.now()): Promise<WeatherResult> {
  if (!address.trim()) return { ok: false, error: "no_address" };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, error: "bad_date" };
  const g = await geocode(f, address);
  if (!g) return { ok: false, error: "address_not_found" };
  const pt = await getJson(f, `https://api.weather.gov/points/${g.lat.toFixed(4)},${g.lon.toFixed(4)}`);
  const pp = pt?.properties ?? {};
  const tz = String(pp.timeZone || "America/New_York");
  const today = localDate(tz, now);
  const ahead = daysBetween(today, date);
  if (ahead < -6) return { ok: false, error: "too_old" };
  if (ahead > 6) return { ok: false, error: "too_far" };
  const rl = pp.relativeLocation?.properties;
  const place = rl?.city ? `${rl.city}, ${rl.state}` : g.matched;

  let obs: ReturnType<typeof summarizeObs> | null = null, station = "";
  if (ahead <= 0 && pp.observationStations) {
    const st = (await getJson(f, pp.observationStations))?.features?.[0]?.properties;
    if (st?.stationIdentifier) {
      station = `${st.name ?? st.stationIdentifier} (${st.stationIdentifier})`;
      const [a, b] = dayBounds(tz, date);
      const u = new URL(`https://api.weather.gov/stations/${encodeURIComponent(st.stationIdentifier)}/observations`);
      u.searchParams.set("start", new Date(a).toISOString().replace(/\.\d+Z$/, "Z"));
      u.searchParams.set("end", new Date(Math.min(b, now)).toISOString().replace(/\.\d+Z$/, "Z"));
      obs = summarizeObs((await getJson(f, u.toString()))?.features ?? [], tz);
      if (!obs.count) obs = null;
    }
  }
  let fc: ReturnType<typeof summarizeForecast> | null = null;
  if (ahead >= 0 && pp.forecast) {
    fc = summarizeForecast((await getJson(f, pp.forecast))?.properties?.periods ?? [], tz, date);
    if (!fc.found) fc = null;
  }
  if (!obs && !fc) return { ok: false, error: "no_data" };

  const pick = <T>(a: T | null | undefined, b: T | null | undefined) => (a !== null && a !== undefined && a !== "" ? a : b ?? null);
  const high = obs?.highF != null && fc?.highF != null ? Math.max(obs.highF, fc.highF) : pick(obs?.highF, fc?.highF);
  const parts = [obs && `observations at ${station}${ahead === 0 ? " so far today" : ""}`, fc && `the forecast for ${place}`].filter(Boolean);
  return {
    ok: true,
    weather: {
      // Today: what was observed once the work day is mostly in (noon on), the forecast before that.
      conditions: (ahead === 0 && new Date(now + tzOffsetMin(tz, now) * 60000).getUTCHours() < 12
        ? pick(fc?.conditions, obs?.conditions) : pick(obs?.conditions, fc?.conditions)) ?? "",
      highF: high as number | null,
      lowF: pick(obs?.lowF, fc?.lowF) as number | null,
      precip: [obs?.precip && (ahead === 0 ? `${obs.precip} so far` : obs.precip), ahead === 0 || !obs ? fc?.precip : ""].filter(Boolean).join("; "),
      wind: (pick(obs?.wind, fc?.wind) as string) ?? "",
      source: `National Weather Service: ${parts.join(" and ")}.`,
      place,
    },
  };
}
