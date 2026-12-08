import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSampleReport } from '../src/interview.mjs';

const guidance = await import('../public/report-guidance.js').catch(() => ({}));

test('the art delivery example explains L3 in plain language and recommends L4 lessons', async () => {
  assert.equal(typeof guidance.getReportGuidance, 'function');
  const report = await createSampleReport();
  assert.equal(report.level, 3);
  assert.ok(report.evidence.some(({ quote }) => quote.includes('资产')));
  const result = guidance.getReportGuidance(report, 'pm');
  assert.match(result.summary, /把一段工作交给 AI/);
  assert.match(result.practice, /外包|交付|资产/);
  assert.equal(result.learning.level, 4);
  assert.ok(!Object.hasOwn(result.learning, 'academy'));
  assert.ok(result.learning.courses.some(({ url }) => url.includes('BV1oPxR6EEda')));
  assert.ok(result.learning.courses.some(({ url }) => url.includes('BV1pxYT65EWX')));
  assert.deepEqual(result.learning.workflows.map(({ title }) => title), ['用 WorkBuddy', '用豆包工作']);
  assert.equal(result.evidence[0].quote, report.evidence[0].quote);
  assert.notEqual(result.evidence[0].text, report.evidence[0].text);
});

test('all six study paths point directly to Bilibili and role changes leave the level intact', async () => {
  assert.equal(typeof guidance.getReportGuidance, 'function');
  const report = await createSampleReport();
  for (let level = 0; level <= 6; level++) {
    const next = level < 6 ? { level: level + 1, missing: [] } : null;
    const result = guidance.getReportGuidance({ ...report, level, next }, 'general');
    assert.equal(result.learning.level, Math.min(level + 1, 6));
    assert.ok(result.learning.directions.length >= 2);
    assert.ok(result.learning.courses.length > 0);
    for (const { url, cover, published } of result.learning.courses) {
      const video = url.match(/^https:\/\/www\.bilibili\.com\/video\/(BV[A-Za-z0-9]+)\//);
      assert.ok(video);
      const page = new URL(url).searchParams.get('p');
      assert.equal(cover, 'course-covers/' + video[1] + (page ? '-p' + page : '') + '.webp');
      assert.match(published, /^\d{4}-\d{2}-\d{2}$/);
      assert.ok(published >= '2026-07-08');
    }
  }
  const roles = ['manager', 'finance', 'admin', 'pm', 'hr', 'translator'];
  const practices = roles.map((role) => guidance.getReportGuidance(report, role).practice);
  assert.equal(new Set(practices).size, roles.length);
  assert.match(practices[1], /结算/);
  assert.match(practices[4], /入职/);
  assert.match(practices[5], /译稿|术语/);
  assert.equal(guidance.reportRoles.find(({ value }) => value === 'translator').label, '翻译');
  assert.equal(report.level, 3);
});
