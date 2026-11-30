# Anthropic setup for Buldee

The Take Off button runs the `daskal-takeoff` skill and the Estimate button runs the `estimate` skill, on Anthropic Managed Agents.

- `skills/daskal-takeoff/` - Damjan's daskal-takeoff skill, word for word, with a "Running on Buldee" section 0 in place of the Dropbox download steps and `assets/Buldee Estimate Template.xlsx`.
- `skills/estimate/` - Damjan's estimate skill, word for word, with a "Running on Buldee" section 0: markup from the page, takeoff first if none was uploaded, and prices from uploaded quotes, uploaded past bids, then market prices (Daskal's own past bids are not used on the site).
- `agents/buldee-takeoff.md` - the Take Off agent (Claude Opus 5.5, daskal-takeoff, the xlsx skill, web tools off).
- `agents/buldee-estimate.md` - the Estimate agent (estimate + daskal-takeoff + xlsx, web search on for market prices).
- `environments/buldee.yaml` - the cloud sandbox (limited network, package installs allowed).

## One-time setup

Needs the `ant` CLI and an API key in `ANTHROPIC_API_KEY`. From the repo root:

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

To change the skill or the agent, edit the files and run `ant apply` again. A Vercel deployment does not publish these Anthropic resources.

### Before accepting real jobs

- Apply the agent and environment definitions above in the Anthropic account that owns the API key used by the site. Keep the key private; do not paste it into chat or commit it.
- Configure at least `ANTHROPIC_API_KEY`, `BULDEE_TAKEOFF_AGENT_ID`, and `BULDEE_ENVIRONMENT_ID` for the target Vercel environment. Estimate additionally needs `BULDEE_ESTIMATE_AGENT_ID`. The IDs are not API keys.
- Confirm the Blob upload integration is configured, and deploy with the target environment configuration.
- Check `GET /api/runs`: `ready` must be true for Take Off. A false value includes missing configuration names. Real uploads now stop rather than silently generating a prototype spreadsheet.
- Run a known bid set with **all** drawings, specifications, project information and addenda, and compare project details, measured quantities and trade coverage to the reference takeoff. The structural completion check is not a semantic or estimating accuracy guarantee.


## Registration confirmation email

`api/register.ts` emails each new registration a "Confirm my email" link through [Resend](https://resend.com); the login only works after the link is clicked (`api/verify.ts` checks it; links are signed and last 3 days). In Vercel add:

| Vercel env var | Value |
| --- | --- |
| `RESEND_API_KEY` | API key from resend.com |
| `BULDEE_EMAIL_FROM` | e.g. `Buldee <hello@buldee.ai>` (the domain must be verified in Resend: add its DNS records in GoDaddy) |
| `BULDEE_SITE_URL` | optional, defaults to `https://buldee.ai` |
| `BULDEE_EMAIL_SECRET` | optional, any long random text used to sign the links (defaults to one derived from `RESEND_API_KEY`) |

Until these are set, registration signs people in right away and no email is sent.
