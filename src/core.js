export function cleanText(value, limit = 1000) {
  return String(value ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, limit);
}

export function canonicalUrl(input) {
  try {
    const u = new URL(input);
    if (u.protocol !== 'https:' || !u.hostname || u.username || u.password) return null;
    const host = u.hostname.toLowerCase();
    // Only links on public internet; no hostnames / IP literals on internal network.
    if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal') ||
        /^\d+\.\d+\.\d+\.\d+$/.test(host) || host.includes(':')) return null;
    u.hash = '';
    for (const key of [...u.searchParams.keys()]) {
      if (/^(utm_|trk|tracking|ref_|sourceid|campaignid|li_fat_id|mc_)/i.test(key)) u.searchParams.delete(key);
    }
    u.hostname = host;
    u.pathname = u.pathname.replace(/\/$/, '') || '/';
    return u.toString();
  } catch { return null; }
}

export function scoreJob(job) {
  const title = cleanText(job.title, 200).toLowerCase();
  const description = cleanText(job.description, 2500).toLowerCase();
  const text = `${title} ${description} ${cleanText(job.experience, 120).toLowerCase()}`;
  let score = 35;
  const why = [];
  const exclude = /\b(senior|staff engineer|principal|lead engineer|engineering manager|director|head of|architect|sr\.)\b/i;
  if (exclude.test(title)) { score -= 60; why.push('Senior-level title'); }
  // Clear experience requirements are disqualifying; unclear roles remain in review.
  if (/\b(?:[2-9]|[1-9]\d)\s*\+?\s*(?:years?|yrs?)\s+(?:of\s+)?(?:experience|exp)\b/i.test(text) ||
      /\b(?:minimum|at least)\s+(?:[2-9]|[1-9]\d)\s*(?:years?|yrs?)\b/i.test(text)) {
    score -= 45; why.push('May require 2+ years');
  }
  if (/\b(fresher|freshers|entry.level|graduate trainee|new grad|recent graduate|campus hiring|off.campus|internship|intern)\b/i.test(text)) {
    score += 45; why.push('Explicit fresher / entry-level signal');
  }
  if (/\b(0\s*(?:-|–|to)\s*[12]\s*years?|no prior experience|0 experience)\b/i.test(text)) {
    score += 30; why.push('Entry-level experience range');
  }
  if (/\b(junior|associate|trainee|apprentice|engineer i|analyst i|sde i)\b/i.test(title)) {
    score += 20; why.push('Junior / trainee job title');
  }
  if (/\b(unpaid|registration fee|security deposit|pay to apply|training fee)\b/i.test(text)) {
    score -= 80; why.push('Potential payment/scam warning');
  }
  score = Math.max(0, Math.min(100, score));
  return { score, reason: why.join('; ') || 'Experience not verified — review manually' };
}

export function normaliseJob(raw) {
  const url = canonicalUrl(raw.url);
  const company = cleanText(raw.company, 100);
  const title = cleanText(raw.title, 180);
  if (!url || !company || !title || title.length < 3) return null;
  const job = {
    external_key: `url:${url}`,
    company, title,
    location: cleanText(raw.location || 'Not specified', 120),
    experience: cleanText(raw.experience || 'Check job description', 100),
    description: cleanText(raw.description, 2200),
    source: cleanText(raw.source || 'manual', 40),
    url,
    source_updated_at: raw.source_updated_at || null,
  };
  return { ...job, ...scoreJob(job) };
}

export function formattedPost(job) {
  return [
    '🚀 *FRESHERS JOB UPDATE*',
    '',
    `🏢 Company: ${job.company}`,
    `💼 Role: ${job.title}`,
    `📍 Location: ${job.location}`,
    `🎓 Experience: ${job.experience}`,
    `🔗 Apply / Details: ${job.url}`,
    '',
    '⚠️ Eligibility and closing date: verify on the official job page. Never pay to apply.',
    '📢 Learn With Yasar | Freshers Jobs'
  ].join('\n');
}
