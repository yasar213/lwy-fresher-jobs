/**
 * OPTIONAL Google Apps Script. This is a starter parser, not a guaranteed
 * LinkedIn/Naukri integration: email formats can change. Review all imports.
 *
 * 1. In Apps Script → Project settings → Script Properties add:
 *    ENGINE_URL    https://YOUR-WORKER.workers.dev
 *    INGEST_TOKEN  same value as Worker INGEST_TOKEN secret
 * 2. Make a time trigger for importFreshersAlerts (every 1-4 hours).
 * 3. Configure LinkedIn and Naukri job-alert emails in your accounts.
 * 4. Run once interactively, grant Gmail access, inspect the imported jobs.
 */
function importFreshersAlerts() {
  const props = PropertiesService.getScriptProperties();
  const engine = props.getProperty('ENGINE_URL');
  const token = props.getProperty('INGEST_TOKEN');
  if (!engine || !token) throw new Error('Missing ENGINE_URL or INGEST_TOKEN');
  const threads = GmailApp.search('newer_than:2d (from:linkedin.com OR from:naukri.com)', 0, 40);
  let count = 0;
  for (const thread of threads) for (const message of thread.getMessages()) {
    const from = message.getFrom().toLowerCase();
    // Do not trust an arbitrary display name saying "LinkedIn".
    const verifiedDomain = /<[^<>@\s]+@(\w+\.)*linkedin\.com>/i.test(from) ||
      /<[^<>@\s]+@(\w+\.)*naukri\.com>/i.test(from) ||
      /^(?:[^<>@\s]+@(\w+\.)*(?:linkedin|naukri)\.com)$/i.test(from);
    if (!verifiedDomain) continue;
    const isLinkedIn = from.includes('linkedin.com');
    const source = isLinkedIn ? 'linkedin-alert' : 'naukri-alert';
    const flag = 'done_' + message.getId();
    if (props.getProperty(flag)) continue;
    const matches = extractJobLinks_(message.getBody(), isLinkedIn);
    if (!matches.length) { props.setProperty(flag, 'empty'); continue; }
    const jobs = matches.slice(0, 20).map(m => ({
      company: 'VERIFY COMPANY IN SOURCE',
      title: m.title || 'Job alert — verify role',
      location: 'Check job description',
      experience: 'Check job description',
      source, url: m.url,
      description: 'Imported from a job alert email; verify title, employer, location, experience and application link before approving.'
    }));
    const response = UrlFetchApp.fetch(engine.replace(/\/$/,'') + '/api/ingest', {
      method: 'post', contentType: 'application/json',
      headers: { Authorization: 'Bearer ' + token },
      payload: JSON.stringify({ jobs }),
      muteHttpExceptions: true
    });
    if (response.getResponseCode() < 200 || response.getResponseCode() >= 300)
      throw new Error('Job importer failed: HTTP '+response.getResponseCode());
    props.setProperty(flag, 'ok');
    count += jobs.length;
  }
  Logger.log('Candidate links submitted for manual review: ' + count);
}

function extractJobLinks_(html, linkedIn) {
  const results = []; const seen = {};
  const anchor = /<a\b[^>]*\bhref\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = anchor.exec(html))) {
    const href = m[1].replace(/&amp;/g, '&').replace(/&#38;/g, '&');
    let u;
    try { u = new URL(href); } catch(e) { continue; }
    const domain = u.hostname.toLowerCase();
    const okay = linkedIn
      ? /(^|\.)linkedin\.com$/.test(domain) && /\/jobs?\/|\/comm\/jobs\//i.test(u.pathname)
      : /(^|\.)naukri\.com$/.test(domain) && /\/job-listings-|\/job-listing|\/job-view/i.test(u.pathname);
    if (!okay) continue;
    u.hash = '';
    if (seen[u.toString()]) continue;
    seen[u.toString()] = true;
    const title = m[2].replace(/<[^>]+>/g,' ').replace(/&nbsp;/g,' ').replace(/&amp;/g,'&').replace(/\s+/g,' ').trim();
    results.push({ url: u.toString(), title: title.length >= 5 && !/^(apply|view job|see more|apply now)$/i.test(title) ? title.slice(0,180) : '' });
  }
  return results;
}
