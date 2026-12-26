# Learn With Yasar — Freshers Job Engine (MVP)

A real deployable Cloudflare Worker with a responsive admin dashboard, D1 job storage, an hourly collector for selected employer job boards, a basic rules-based fresher score, duplicate URL detection, review/approval queue, and **copy-to-WhatsApp-Channel** workflow.

## What it does — and does not

- Collects public JSON listings from **selected Greenhouse and Lever company career boards** you add in the dashboard. There is **no automatic all-India job discovery** until you configure sources, and you must check each source's terms before redistributing data.
- Optional Google Apps Script can capture potential direct job links from **your LinkedIn and Naukri job-alert emails** and send them into the queue. Email layouts vary: imported jobs are explicitly marked unverified; the script is not a platform API and isn't guaranteed to parse every alert.
- Employer career feeds are prefiltered to a score of **55 or higher** before saving. Alert/manual imports are all saved for review. All jobs require human review before becoming "Approved". Scores are heuristics, not proof a job is fresher-eligible; some legitimate entry-level jobs may be missed.
- **Does NOT automatically post to WhatsApp Channels.** Meta's official WhatsApp Business Cloud API doesn't expose a channel publishing endpoint; this MVP generates a ready-to-copy WhatsApp post. Unofficial bot/WhatsApp Web automation could jeopardize account access.
- Does not automatically contact job applicants, scrape behind logins, impersonate a recruiter, or submit applications.

## Technology

- Cloudflare Workers: API, admin site, cron every hour (UTC)
- Cloudflare D1: jobs, sources, review history and collector reports
- Optional Gmail Apps Script: alert-email link ingestion
- Pure JS, no framework for dashboard, no paid LLM required

## How to deploy

Requires Node.js 20+ and a Cloudflare account with Workers and D1 access.

```bash
npm install
npx wrangler login
npm run db:create
```

Copy the `database_id` from the D1 creation output into `wrangler.toml` (replace `REPLACE_WITH_D1_DATABASE_ID`). Then run:

```bash
npm run db:remote
npx wrangler secret put ADMIN_TOKEN
npx wrangler secret put INGEST_TOKEN
npm run deploy
```

Use **two distinct, long random tokens** (ideally 32+ random bytes). Never paste tokens in chat, commit them, or set `INGEST_TOKEN` equal to `ADMIN_TOKEN`.

Open the deployed `https://...workers.dev` URL, enter your `ADMIN_TOKEN`, and add employer sources. Press **Collect jobs** and review any results. Set sources using the token from an employer's actual job-board URL, such as `https://job-boards.greenhouse.io/<slug>` or `https://jobs.lever.co/<slug>`; the source URLs are provider-generated and not invented by the engine.

For local development: create `.dev.vars` containing `ADMIN_TOKEN=...` and `INGEST_TOKEN=...`, then:

```bash
npm run db:local
npm run dev
npm test
```

**Important:** `.dev.vars` is ignored by git. Never commit secrets.

## Optional: LinkedIn / Naukri job-alert emails

1. Enable relevant LinkedIn job alerts (daily emails) and Naukri free job alerts using your own account.
2. Create a Google Apps Script (script.google.com), paste `scripts/gmail-alert-importer.gs`.
3. Add Script Properties `ENGINE_URL` and `INGEST_TOKEN`, then run `importFreshersAlerts` once and grant requested Google permissions.
4. Create an Apps Script time-driven trigger for `importFreshersAlerts` (e.g., every 2 hours).
5. Review imported jobs; email subject/text/link extraction is a best-effort helper, not a verified official feed. Each imported listing defaults to “VERIFY COMPANY IN SOURCE” until you check it.

Do not claim jobs are verified simply because they appeared in an alert. Consider copyright, terms of service and link-sharing restrictions before posting.

## API reference

Every API requires `Authorization: Bearer <ADMIN_TOKEN>` except `/api/ingest`, which requires `INGEST_TOKEN`. JSON request bodies are supported.

- `GET /api/stats` — counts and last collection
- `GET /api/jobs?status=review|approved|posted|rejected` — latest 100
- `POST /api/jobs/add` — fields `company`, `title`, `url`, optional `location`, `experience`, `description`
- `POST /api/jobs/status` — `{ "id": 123, "status": "approved" }`
- `GET /api/sources` — configured career boards
- `POST /api/sources` — `{ "company": "Company name", "provider": "greenhouse", "slug": "company-job-board-slug" }`
- `POST /api/sources/remove` — `{ "id": 1 }`
- `POST /api/collect` — run collection now
- `POST /api/ingest` — `{ "jobs": [ {"company": "...", "title": "...", "url": "https://...", "source": "linkedin-alert"} ] }` (INGEST_TOKEN)

## Editorial checklist before posting

1. Confirm **original direct job URL** opens and job is still live.
2. Confirm company name, location, education/skills, **0–1 years / fresher eligibility** and deadline on the listing.
3. Reject fee collection, misleading reposts, duplicate jobs, or jobs in unsuitable locations.
4. Only approve verified jobs, copy post, paste into your WhatsApp Channel, mark as Posted.

## Production considerations

- Add Cloudflare Access (SSO) and stronger audit logging before allowing staff access.
- If you scale to thousands of boards, use queues and per-provider rate limiting rather than a single hourly cron.
- This worker caps each source at 150 postings/run; long collections can exceed Worker CPU/time budgets on low tiers.
- Database queries are limited to 100 results per status, and the dashboard currently doesn't include pagination.
- Candidate listings may be missing or out of date. Do not advertise a completeness guarantee.


## Public portfolio snapshot

The included implementation uses example configuration. No production credential values, account data or production deployment identity are included. Copy the appropriate `wrangler.example.*` to the normal Wrangler filename, choose a new Worker name, set up isolated services, and configure secrets through the Cloudflare dashboard or Wrangler. Keep all keys and private data outside Git. The public repository is source code, not a live production service.
