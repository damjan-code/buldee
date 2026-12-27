# Buldee

Upload a construction job's files and Buldee runs the right tool on them (Take Off, Estimate, Schedule, Daily Log, Purchase), returning one Excel file built on the Buldee Estimate Template.

## Layout

- `public/index.html` - the site (one HTML page). Take Off runs for real when the API is configured; only the sample job is simulated, with a sample Excel file built in the browser.
- `api/` - Vercel functions: `upload` (browser uploads to Vercel Blob), `runs` (start a Take Off run), `run-status` (progress), `run-file` (download the Excel file).
- `anthropic/` - the takeoff skill, the Buldee Estimate Template, and the agent and environment definitions. Setup steps are in `anthropic/README.md`.

## How a Take Off run works

1. The browser uploads the job files to Vercel Blob (any number of files, up to 500 MB each, the Files API maximum).
2. For each file, `POST /api/stage-file` copies it into the Anthropic Files API, deletes the blob, and returns a signed file id.
   For a Dropbox link (My profile), `POST /api/import-link` does this on the server instead: it fetches the shared file or folder (up to 500 MB, or 450 MB for a folder) and returns the signed ids.
3. `POST /api/runs` starts a Managed Agents session with the `buldee-takeoff` skill (or `estimate`) and those files. There is no spend cap unless `BULDEE_RUN_BUDGET_CENTS` is set.
4. The page checks `/api/run-status` every 15 seconds and shows the run's cost so far. When the run finishes, the Excel file shows up in My projects and downloads through `/api/run-file`.
