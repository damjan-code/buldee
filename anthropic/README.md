# Anthropic setup for Buldee

The Take Off button runs the `daskal-takeoff` skill and the Estimate button runs the `estimate` skill, on Anthropic Managed Agents.

- `skills/daskal-takeoff/` - Damjan's daskal-takeoff skill, word for word, with a "Running on Buldee" section 0 in place of the Dropbox download steps and `assets/Buldee Estimate Template.xlsx`.
- `skills/estimate/` - Damjan's estimate skill, word for word, with a "Running on Buldee" section 0: markup from the page, takeoff first if none was uploaded, and prices from uploaded quotes, uploaded past bids, then market prices (Daskal's own past bids are not used on the site).
- `agents/buldee-takeoff.md` - the Take Off agent (Claude Opus 5.5 in fast mode, daskal-takeoff, the xlsx skill, web tools off).
- `agents/buldee-estimate.md` - the Estimate agent (Claude Opus 5.5 in fast mode; estimate + daskal-takeoff + xlsx, web search on for market prices).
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

## Google sign-in

The Google logo sends people to Google's own sign-in page, where they enter their Gmail address and password (Buldee never sees the password). Google sends back their name and verified email.

1. In [Google Cloud Console](https://console.cloud.google.com/), create a project (e.g. "Buldee"), then open **APIs & Services → OAuth consent screen**: app name Buldee, support email, authorized domain `buldee.ai`, scopes `openid`, `email`, `profile`. Publish the app (In production) so anyone with a Google account can sign in.
2. **APIs & Services → Credentials → Create credentials → OAuth client ID**, type **Web application**. Authorized redirect URI: `https://buldee.ai/api/auth/google-callback`.
3. In Vercel add:

| Vercel env var | Value |
| --- | --- |
| `GOOGLE_CLIENT_ID` | the client ID (ends in `.apps.googleusercontent.com`) |
| `GOOGLE_CLIENT_SECRET` | the client secret |

Then redeploy. Until both are set, the Google logo shows "Google sign-in isn't switched on yet."
