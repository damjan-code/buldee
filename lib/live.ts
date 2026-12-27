// buldee.ai/live: the site as a real customer gets it, for trying it with real cards before launch
// (public/live.js marks the calls). It uses Stripe's live keys; the normal site keeps its own.
export type Mode = "site" | "live";

export const modeOf = (req: Request): Mode => (req.headers.get("x-buldee-live") === "1" ? "live" : "site");

// Where links in emails and Stripe's return pages lead.
export const homePath = (mode: Mode) => (mode === "live" ? "/live" : "/");

// Customers have no access code, so /live doesn't ask for one. That is only safe while the private
// login in middleware.ts stands in front of every call; with SITE_GATE=off the code is needed again.
export const skipsAccessCode = (req: Request) =>
  modeOf(req) === "live" && (process.env.SITE_GATE || "").toLowerCase() !== "off";
