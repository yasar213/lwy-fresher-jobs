import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanText, canonicalUrl, scoreJob, normaliseJob, formattedPost } from '../src/core.js';

test('refuses localhost and non HTTPS job URLs', () => {
  assert.equal(canonicalUrl('http://example.com/job/123'), null);
  assert.equal(canonicalUrl('https://localhost/job'), null);
  assert.equal(canonicalUrl('https://127.0.0.1/job'), null);
  assert.equal(canonicalUrl('javascript:alert(1)'), null);
});
test('deduplicates URLs with marketing tracking tags', () => {
  assert.equal(canonicalUrl('https://example.com/job/123?utm_source=li#hello'), 'https://example.com/job/123');
});
test('detects entry-level opportunities, not guaranteed eligibility', () => {
  const junior = scoreJob({ title: 'Graduate Trainee', description: 'Hiring freshers and recent graduates with 0-1 years experience' });
  assert.ok(junior.score >= 70);
  const senior = scoreJob({ title: 'Senior Software Engineer', description: 'Must have minimum 5 years experience' });
  assert.ok(senior.score < 35);
});
test('normalizes valid jobs and formats WhatsApp draft', () => {
  const j = normaliseJob({company:'Acme',title:'Intern',location:'Chennai',url:'https://jobs.example.org/123',source:'manual'});
  assert.equal(j.company,'Acme');
  assert.match(formattedPost(j), /FRESHERS JOB UPDATE/);
  assert.ok(formattedPost(j).includes('https://jobs.example.org/123'));
});
test('strips HTML from simple descriptions', () => {
  assert.equal(cleanText('<div>Freshers &amp; graduates</div>'), 'Freshers & graduates');
});
