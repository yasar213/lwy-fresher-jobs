import { normaliseJob } from './core.js';
import { pageHTML } from './ui.js';

const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });
const error = (message, status = 400) => json({ error: message }, status);
const allowed = (req, token) => Boolean(token && req.headers.get('Authorization') === `Bearer ${token}`);
const num = (v, fallback = 0) => Number.isSafeInteger(Number(v)) && Number(v) > 0 ? Number(v) : fallback;
async function bodyJson(request) {
  if (Number(request.headers.get('content-length') || 0) > 250000) throw Error('Payload too large');
  return request.json();
}

async function insertJob(db, raw) {
  const job = normaliseJob(raw);
  if (!job) return { inserted: false, invalid: true };
  const existing = await db.prepare('SELECT id FROM jobs WHERE external_key=?').bind(job.external_key).first();
  if (existing) {
    await db.prepare("UPDATE jobs SET last_seen_at=datetime('now') WHERE id=?").bind(existing.id).run();
    return { inserted: false, id: existing.id };
  }
  try {
    const r = await db.prepare(`INSERT INTO jobs
      (external_key,company,title,location,experience,description,source,url,score,reason,source_updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`).bind(
      job.external_key, job.company, job.title, job.location, job.experience,
      job.description, job.source, job.url, job.score, job.reason, job.source_updated_at
    ).run();
    return { inserted: true, id: r.meta?.last_row_id };
  } catch (err) {
    if (/UNIQUE/i.test(String(err))) return { inserted: false };
    throw err;
  }
}

async function collect(db) {
  const run = await db.prepare('INSERT INTO collection_runs DEFAULT VALUES').run();
  const runId = run.meta?.last_row_id;
  const sources = (await db.prepare('SELECT * FROM sources WHERE enabled=1 ORDER BY id DESC LIMIT 40').all()).results || [];
  let jobsFound = 0, inserted = 0;
  const errors = [];
  for (let i = 0; i < sources.length; i += 4) {
    await Promise.all(sources.slice(i, i + 4).map(async (source) => {
      const base = source.provider === 'greenhouse'
        ? `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(source.slug)}/jobs?content=true`
        : `https://api.lever.co/v0/postings/${encodeURIComponent(source.slug)}?mode=json&limit=100`;
      try {
        const response = await fetch(base, { headers: { 'accept': 'application/json', 'user-agent': 'LearnWithYasarJobs/1.0' }, signal: AbortSignal.timeout(12000) });
        if (!response.ok) throw Error(`Source response HTTP ${response.status}`);
        const data = await response.json();
        const items = source.provider === 'greenhouse' ? data.jobs : data;
        if (!Array.isArray(items)) throw Error('Unexpected source format');
        jobsFound += items.length;
        for (const item of items.slice(0, 150)) {
          const raw = source.provider === 'greenhouse' ? {
            title: item.title, company: source.company, location: item.location?.name,
            description: item.content, url: item.absolute_url,
            source: 'greenhouse', source_updated_at: item.updated_at
          } : {
            title: item.text, company: source.company,
            location: item.categories?.location || item.categories?.allLocations?.join(', '),
            description: item.descriptionPlain || item.description,
            url: item.hostedUrl || item.applyUrl, source: 'lever',
            source_updated_at: item.createdAt ? new Date(item.createdAt).toISOString() : null
          };
          try {
            const candidate = normaliseJob(raw);
            // Career boards can contain thousands of senior roles; keep likely junior roles only.
            if (!candidate || candidate.score < 55) continue;
            if ((await insertJob(db, raw)).inserted) inserted++;
          }
          catch (e) { errors.push(`${source.company} job: ${String(e).slice(0,90)}`); }
        }
      } catch (e) { errors.push(`${source.company}: ${String(e).slice(0,130)}`); }
    }));
  }
  await db.prepare(`UPDATE collection_runs SET completed_at=datetime('now'),sources_checked=?,jobs_found=?,inserted=?,errors=? WHERE id=?`)
    .bind(sources.length, jobsFound, inserted, errors.join(' | ').slice(0,2500), runId).run();
  return { sources_checked: sources.length, jobs_found: jobsFound, inserted, errors };
}

export default {
  async scheduled(event, env, ctx) { ctx.waitUntil(collect(env.DB)); },
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === '/' && req.method === 'GET') return new Response(pageHTML(), {
      headers: { 'content-type': 'text/html; charset=utf-8', 'x-frame-options': 'DENY',
        'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff',
        'content-security-policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'none'; base-uri 'none'; frame-ancestors 'none'" }
    });
    if (!url.pathname.startsWith('/api/')) return error('Not found', 404);
    if (req.method === 'OPTIONS') return error('CORS unavailable', 405);
    if (!allowed(req, url.pathname === '/api/ingest' ? env.INGEST_TOKEN : env.ADMIN_TOKEN)) return error('Unauthorized', 401);
    if (!env.DB) return error('D1 binding not set', 503);
    try {
      if (url.pathname === '/api/jobs' && req.method === 'GET') {
        const validStatuses = ['review','approved','posted','rejected'];
        const status = validStatuses.includes(url.searchParams.get('status')) ? url.searchParams.get('status') : 'review';
        const jobs = (await env.DB.prepare('SELECT * FROM jobs WHERE status=? ORDER BY score DESC, id DESC LIMIT 100').bind(status).all()).results || [];
        return json({ jobs });
      }
      if (url.pathname === '/api/stats' && req.method === 'GET') {
        const counts = (await env.DB.prepare('SELECT status, COUNT(*) AS count FROM jobs GROUP BY status').all()).results || [];
        const recent = await env.DB.prepare('SELECT * FROM collection_runs ORDER BY id DESC LIMIT 1').first();
        return json({ counts, recent });
      }
      if (url.pathname === '/api/sources' && req.method === 'GET') {
        return json({ sources: (await env.DB.prepare('SELECT * FROM sources ORDER BY id DESC LIMIT 50').all()).results || [] });
      }
      if (url.pathname === '/api/sources' && req.method === 'POST') {
        const b = await bodyJson(req);
        const provider = String(b.provider || '').trim().toLowerCase();
        const slug = String(b.slug || '').trim();
        const company = String(b.company || '').trim().slice(0,100);
        if (!['greenhouse','lever'].includes(provider) || !/^[a-zA-Z0-9_-]{2,80}$/.test(slug) || !company) return error('Valid company, provider and board slug required');
        await env.DB.prepare('INSERT OR IGNORE INTO sources(company,provider,slug) VALUES (?,?,?)').bind(company, provider, slug).run();
        return json({ ok: true });
      }
      if (url.pathname === '/api/sources/remove' && req.method === 'POST') {
        const b = await bodyJson(req);
        await env.DB.prepare('DELETE FROM sources WHERE id=?').bind(num(b.id)).run();
        return json({ ok: true });
      }
      if (url.pathname === '/api/jobs/add' && req.method === 'POST') {
        const b = await bodyJson(req);
        return json(await insertJob(env.DB, { ...b, source: b.source || 'manual' }));
      }
      if (url.pathname === '/api/jobs/status' && req.method === 'POST') {
        const b = await bodyJson(req);
        if (!['approved','posted','rejected','review'].includes(b.status)) return error('Invalid status');
        const id = num(b.id);
        if (!id) return error('Valid job ID required');
        const result = await env.DB.prepare(`UPDATE jobs SET status=?,reviewed_at=datetime('now'),
          posted_at=CASE WHEN ?='posted' THEN datetime('now') ELSE posted_at END WHERE id=?`)
          .bind(b.status, b.status, id).run();
        return json({ ok: true, changed: result.meta?.changes || 0 });
      }
      if (url.pathname === '/api/collect' && req.method === 'POST') return json(await collect(env.DB));
      if (url.pathname === '/api/ingest' && req.method === 'POST') {
        const b = await bodyJson(req);
        const items = Array.isArray(b.jobs) ? b.jobs.slice(0,50) : [];
        if (!items.length) return error('A jobs array is required');
        const results = [];
        for (const job of items) results.push(await insertJob(env.DB, job));
        return json({ accepted: results.filter(x=>x.inserted).length, duplicates: results.filter(x=>!x.inserted && !x.invalid).length, invalid: results.filter(x=>x.invalid).length });
      }
      return error('Not found', 404);
    } catch (e) {
      console.error('Request error', e);
      return error('Request failed: check inputs or database setup', 500);
    }
  }
};
