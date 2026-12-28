# Anthropic setup for Buldee

The Take Off button runs the `buldee-takeoff` skill, the Estimate button runs the `estimate` skill and the Daily Log button runs the `dailylog` skill, on Anthropic Managed Agents.

- `skills/buldee-takeoff/` - Damjan's takeoff skill with Daskal's own details taken out and a "Running on Buldee" section 0 in place of the Dropbox download steps and `assets/Buldee Estimate Template.xlsx`.
- `skills/estimate/` - Damjan's estimate skill with Daskal's own details taken out and a "Running on Buldee" section 0: markup from the page, takeoff first if none was uploaded, and prices from uploaded quotes, uploaded past bids, then market prices.
- `skills/dailylog/` - Damjan's dailylog skill with Daskal's own details taken out and a "Running on Buldee" section 0 (answers come from the page, job files are optional, the log is one Excel file on the person's letterhead, no Dropbox filing). Two Daskal staff details (a name and an email address) are left out because this repo is public.
- `agents/buldee-takeoff.md` - the Take Off agent (Claude Opus 5.5 in fast mode, buldee-takeoff, the xlsx skill, web tools off).
- `agents/buldee-estimate.md` - the Estimate agent (Claude Opus 5.5 in fast mode; estimate + buldee-takeoff + xlsx, web search on for market prices).
- `agents/buldee-dailylog.md` - the Daily Log agent (Claude Opus 5.5; dailylog + xlsx, web tools off). Created by setup.html with the others and found by name, so it needs no Vercel variable (`BULDEE_DAILYLOG_AGENT_ID` pins one).
- `environments/buldee.yaml` - the cloud sandbox (limited network, package installs allowed).

## One-time setup

**Easiest: from the site.** With `ANTHROPIC_API_KEY` and `BULDEE_ACCESS_CODE` set in Vercel, open `https://buldee.ai/setup.html`, enter the access code, and press "Create the agents". It uploads the skills, creates the environment and both agents from the files in this folder, and shows the three IDs to paste into Vercel (then redeploy). Running it again updates the same skills, environment and agents in place. The page refuses to run if `BULDEE_ACCESS_CODE` isn't set.

**Or with the CLI.** Needs the `ant` CLI and an API key in `ANTHROPIC_API_KEY`. From the repo root:

```sh
ant apply --dry-run -v anthropic/agents/buldee-takeoff.md anthropic/agents/buldee-estimate.md anthropic/environments/buldee.yaml
ant apply --yes anthropic/agents/buldee-takeoff.md anthropic/agents/buldee-estimate.md anthropic/environments/buldee.yaml
```

Commit the `claude-lock.json` it writes. Then copy the agent and environment IDs from it into Vercel:

| Vercel env var | Value |
| --- | --- |
| `ANTHROPIC_API_KEY` | your API key |
| `BULDEE_TAKEOFF_AGENT_ID` | `agent_...` from `claude-lock.json` |
| `BULDEE_ESTIMATE_AGENT_ID` | the estimate `agent_...` from `claude-lock.json` |
| `BULDEE_ENVIRONMENT_ID` | `env_...` from `claude-lock.json` |
| `BULDEE_ACCESS_CODE` | any code; the page asks for it before a paid run (until real sign-in exists) |
| `BULDEE_RUN_BUDGET_CENTS` | optional, per-run spend cap in cents (e.g. `5000` = $50). Not set = no cap. |
| `DATABASE_URL` | added automatically when you connect a Neon Postgres database (Vercel > Storage > Create Database > Neon). Turns on accounts: login, profile, company template, projects and saved card are kept per person on the server. Without it the site keeps them in the browser only. Optional `BULDEE_SESSION_SECRET` signs the 30-day login. |
| `BLOB_READ_WRITE_TOKEN` | added automatically when you connect a Vercel Blob store |

To change the skill or the agent, edit the files and run `ant apply` again.

## Registration confirmation email

`api/register.ts` emails each new registration a "Confirm my email" link through [Resend](https://resend.com); the login only works after the link is clicked (`api/verify.ts` checks it; links are signed and last 3 days). In Vercel add:

| Vercel env var | Value |
| --- | --- |
| `RESEND_API_KEY` | API key from resend.com |
| `BULDEE_EMAIL_FROM` | e.g. `Buldee <hello@buldee.ai>` (the domain must be verified in Resend: add its DNS records in GoDaddy) |
| `BULDEE_SITE_URL` | optional, defaults to `https://buldee.ai` |
| `BULDEE_EMAIL_SECRET` | optional, any long random text used to sign the links (defaults to one derived from `RESEND_API_KEY`) |

Until these are set, registration signs people in right away and no email is sent.

## Pay per run (Stripe)

Each run is charged to the person's card after it finishes: what the run cost, plus 5% overhead, plus Buldee's 30% markup on top of all of that.

`price = (Claude + Vercel + GitHub + Stripe) x 1.05 x 1.30`

- Claude is the run's own Anthropic cost.
- Vercel and GitHub are monthly bills, split evenly over the expected paid runs a month ($20 and $0 over 50 runs, so $0.40 a run).
- Stripe's fee (2.9% + $0.30) depends on the final price, so `priceCents` in `lib/billing.ts` solves for it. A $14.58 Claude cost comes to $21.72.
- The database and the domain aren't counted separately; the overhead covers them.
- A run keeps the price rule it started under (`pricing` in the run's metadata). Runs started before this rule are charged the Anthropic cost plus the markup.

How it works:
- Before the first paid run the page asks for a card. "Add a card" opens Stripe Checkout in a new tab (setup mode, nothing is charged), which returns to `card-saved.html`; the run then starts in the original tab with the files still selected.
- `api/runs.ts` refuses a run without a saved card and records the Stripe customer on the run.
- When the run is done, `api/run-status.ts` charges the card once (`lib/billing.ts`) and records the charge on the run. The Excel file downloads only after the charge goes through. If the card is declined, the page and My projects show "Payment needed" with a button to use another card.
- Failed or stopped runs, and runs that hit the spending cap, are not charged. Runs priced under $0.50 (Stripe's minimum), or with no Anthropic cost reported, are not charged.
- My profile (after login) has a Payment section with Stripe's card form ("Payment Not Required for free trials" while free take offs are left). Registration itself asks for no card and no letterhead.
- Prepaid balance (optional): My profile > Payment has "Add funds" ($25 to $1,000, Stripe Checkout; the card used is also saved). Stripe keeps it as the customer's credit balance. Each run is paid from the balance first; anything left over goes on the card (a leftover under $0.50 is waived).
- New users get 3 free take offs: no card needed and no charge. After that (and for every Estimate run) a card is needed. The free count is kept in the browser until accounts have a database, so someone who clears their browser can get 3 more.
- With billing on, used-up free take offs no longer block more projects, since later runs are paid.
- The charge happens when someone opens the page or My projects after the run ends. A run nobody comes back for is not charged (and its file isn't handed over).

In Vercel add:

| Vercel env var | Value |
| --- | --- |
| `STRIPE_SECRET_KEY` | Secret key from the Stripe dashboard (Developers > API keys). Use the `sk_test_...` key to try it with Stripe's test cards, then the `sk_live_...` key. Billing is off until this is set. |
| `STRIPE_PUBLISHABLE_KEY` | Publishable key (`pk_test_...`, then `pk_live_...`) from the same page. Shows Stripe's card form inside the registration form; without it, registration shows an "Add a card" button that opens Stripe in a new tab. |
| `BULDEE_MARKUP_PERCENT` | optional, defaults to `30` |
| `BULDEE_OVERHEAD_PERCENT` | optional, defaults to `5` |
| `BULDEE_VERCEL_MONTHLY_CENTS` | optional, defaults to `2000` ($20) |
| `BULDEE_GITHUB_MONTHLY_CENTS` | optional, defaults to `0` |
| `BULDEE_HOSTING_MONTHLY_CENTS` | optional, defaults to `1616` ($16.16, an estimate for the Neon database and the buldee.ai domain). Only used for profit on the admin page; it does not change prices |
| `BULDEE_RUNS_PER_MONTH` | optional, defaults to `50`; the runs the monthly bills are split over, in prices and on the admin page |
| `BULDEE_STRIPE_PERCENT`, `BULDEE_STRIPE_FIXED_CENTS` | optional, default to `2.9` and `30` |
| `BULDEE_SITE_URL` | optional, defaults to `https://buldee.ai` (where Stripe sends people back) |

### buldee.ai/live (try the site as a real customer)

`buldee.ai/live` is the same page as `buldee.ai`, behind the same private login, run the way a customer will get it: no access code, prototype notes hidden, and **real cards really charged**. It keeps its own login, projects and free take offs in the browser; `/live?new=1` starts over as a new visitor. Accounts are shared with the normal site, but each keeps its own saved card. See `public/live.js` and `lib/live.ts`.

| Name | Value |
|---|---|
| `STRIPE_LIVE_SECRET_KEY` | `sk_live_...` (Stripe, live mode, Developers > API keys). Test keys are ignored here. Payment is off on `/live` until this is set, unless `STRIPE_SECRET_KEY` is already a live key. |
| `STRIPE_LIVE_PUBLISHABLE_KEY` | `pk_live_...` from the same page |

Set `STRIPE_SECRET_KEY` and `STRIPE_PUBLISHABLE_KEY` to the test keys to keep the normal site on test cards.

Charges show in the Stripe dashboard under Payments, each with the run id, the Anthropic cost and the markup in its metadata.

## Split take off (test only)

`agents/buldee-takeoff-split.md` is a test version of the take off agent. The lead agent does the shared reading (page text, sheet map, scope), hands six trade groups to copies of itself that work at the same time, and merges their tabs into one Excel file. It is created by `setup.html` along with the other agents and found by name, so it needs no Vercel variable (set `BULDEE_SPLIT_AGENT_ID` to pin one).

Only browsers that opened `buldee.ai/?test=split` use it (a yellow bar shows it's on; `?test=off` turns it off). Every other run uses the normal take off agent. Damjan's rule: it doesn't go live until it has been tested 3 times and he approves.

## Google sign-in

> The sign-in logos are off the pages as of December 27, 2026, until Google, Apple, LinkedIn and Salesforce are finished. The Google code below still works; the logos need to go back into `public/index.html`.

The Google logo sends people to Google's own sign-in page, where they enter their Gmail address and password (Buldee never sees the password). Google sends back their name and verified email.

1. In [Google Cloud Console](https://console.cloud.google.com/), create a project (e.g. "Buldee"), then open **APIs & Services → OAuth consent screen**: app name Buldee, support email, authorized domain `buldee.ai`, scopes `openid`, `email`, `profile`. Publish the app (In production) so anyone with a Google account can sign in.
2. **APIs & Services → Credentials → Create credentials → OAuth client ID**, type **Web application**. Authorized redirect URI: `https://buldee.ai/api/auth/google-callback`.
3. In Vercel add:

| Vercel env var | Value |
| --- | --- |
| `GOOGLE_CLIENT_ID` | the client ID (ends in `.apps.googleusercontent.com`) |
| `GOOGLE_CLIENT_SECRET` | the client secret |

Then redeploy. Until both are set, the Google logo shows "Google sign-in isn't switched on yet."

## Daily Log

The Daily Log button (start page, My profile tool grid, and the tools under an upload) opens the job page on a daily log form that follows the dailylog skill:

1. **Project info and weather**, filled in from the job address and shown for the person to confirm (Damjan 2026-12-07: only ask to confirm, and include the superintendent). Owner, general contractor, architect and scope are looked up online from the job name and address (`api/project-info.ts`, Claude Opus 5.5 with web search, a few cents per lookup, not charged); anything not found shows as a box to fill in. Project info typed once is remembered in the browser for that job's next log. Weather comes from `api/weather.ts` (`lib/weather.ts`): the US Census geocoder finds the job address, then the National Weather Service gives the nearest station's observations for the day and its forecast, and the station is named as the source. NWS keeps about a week of observations, so older dates are typed in by hand.
2. **The remaining fields, one at a time** (weather delays, crew, equipment, work performed, deliveries, inspections, safety, delays, RFIs / change orders, tomorrow, photos, notes), with None for empty answers, a follow-up when a crew has no headcount, and photos required when work was done.
3. **Review**, then **Build daily log**: the answers, any photos and files and the company letterhead go to the Daily Log agent, which saves `Daily Log - <Job> - MM.DD.YYYY.xlsx` with a Daily Log sheet and a Supplementary Sheet (open RFIs, PCOs and bulletins). Daily logs are pay per run like Estimate (not one of the free take offs).

**The daily log template.** Daily Log runs build the log as Word plus PDF with `skills/dailylog/template/build_daily_log.py`, the same layout as the daily logs Damjan makes with the skill in Claude, on each user's company letterhead. To change the template, change that script and run setup.html again.

After merging, open `buldee.ai/setup.html` once and press "Create the agents" so the Daily Log agent exists. Until then (or wherever live runs are off) the page builds the log in the browser from the answers.
