# Buldee

Upload a construction job's files and Buldee runs the right tool on them (Take Off, Estimate, Schedule, Daily Log, Purchase), returning one Excel file built on the Buldee Estimate Template.

## Layout

- `public/index.html` - the site (one HTML page). Take Off and Estimate use live agents when configured. Real uploads never fall back to sample workbooks; other tools show an unavailable message. Explicit demo samples still build in the browser.
- `api/` - Vercel functions: `upload` (browser uploads to Vercel Blob), `runs` (start a Take Off run), `run-status` (progress), `run-file` (download the Excel file).
- `anthropic/` - the takeoff skill, the Buldee Estimate Template, and the agent and environment definitions. Setup steps are in `anthropic/README.md`.

## How a Take Off run works

1. The browser uploads the job files to Vercel Blob (any number of files, up to 500 MB each, the Files API maximum).
2. For each file, `POST /api/stage-file` copies it into the Anthropic Files API, deletes the blob, and returns a signed file id.
3. `POST /api/runs` starts a Managed Agents session with the `daskal-takeoff` skill (or `estimate`) and those files. There is no spend cap unless `BULDEE_RUN_BUDGET_CENTS` is set.
4. The page checks `/api/run-status` every 15 seconds and shows the run's cost so far. When the run finishes, the Excel file shows up in My projects and downloads through `/api/run-file`.

## Takeoff completion checks

Real uploads require retained browser files and a configured Anthropic agent/environment. `/api/runs` reports missing configuration names; unavailable service or setup errors do not generate a workbook or use the free project. Older non-live project records cannot be downloaded as real results.

At completion, `/api/run-status` checks the final workbook for the project-information block, quantified Summary items, detailed trade sheets, embedded images, prototype markers, and broken `#REF!` references. Failed checks appear as **Needs review**, not Done. These are structural checks: they do not establish that every drawing was read, all scope was included, or quantities/dates are correct. Missing information must be reconciled against the uploaded documents; legitimately unstated fields should explicitly say “Not stated in the documents” per the skill. A drawing-free submission cannot pass the drawing-evidence check.

Focused regression check (Node 24+): `node scripts/check-takeoff.mjs`. Optionally pass local workbook paths to inspect their structural results. Do not commit customer drawings or workbooks.
