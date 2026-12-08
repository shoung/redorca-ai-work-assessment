import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { sampleAnswers } from '../src/rubric.mjs';

const builder = await import('../scripts/build-pages.mjs').catch(() => ({}));

test('the Pages build supports a complete assessment and reload without a server', async (context) => {
  assert.equal(typeof builder.buildPages, 'function');
  const output = await mkdtemp(join(tmpdir(), 'assessment-pages-'));
  context.after(() => rm(output, { recursive: true, force: true }));
  await builder.buildPages(output);
  const exampleNames = Array.from({ length: 6 }, (_, index) => 'report-l' + (index + 1) + '.html');
  assert.deepEqual((await readdir(output)).sort(), ['assets', 'brand', 'index.html', ...exampleNames]);
  const index = await readFile(join(output, 'index.html'), 'utf8');
  assert.match(index, /data-runtime="pages"/);
  assert.doesNotMatch(index, /(?:src|href)="\//);
  const assetPath = index.match(/src="\.\/(assets\/[a-f0-9]{12})\/app\.js"/)?.[1];
  assert.ok(assetPath);
  const css = await readFile(join(output, assetPath, 'styles.css'), 'utf8');
  assert.match(css, /url\("\.\/icons\/fa-solid-900\.woff2"\)/);
  const font = await readFile(join(output, assetPath, 'icons', 'fa-solid-900.woff2'));
  assert.equal(font.toString('ascii', 0, 4), 'wOF2');
  const { courseCoverFiles } = await import('../public/report-guidance.js');
  assert.ok(courseCoverFiles.length > 0);
  for (const path of courseCoverFiles) {
    const cover = await readFile(join(output, assetPath, path));
    assert.equal(cover.toString('ascii', 8, 12), 'WEBP');
  }
  const { createPagesRequest } = await import(pathToFileURL(join(output, assetPath, 'assessment', 'pages.mjs')));
  const values = new Map();
  const storage = { getItem: (key) => values.get(key), setItem: (key, value) => values.set(key, value), removeItem: (key) => values.delete(key) };
  let request = createPagesRequest(storage);
  const config = await request('/api/config');
  assert.equal(config.mode, 'demo');
  assert.equal(config.levels.length, 6);
  const example = await request('/api/report-example');
  assert.equal(example.level, 3);
  for (const [index, name] of exampleNames.entries()) {
    const level = index + 1;
    const page = await readFile(join(output, name), 'utf8');
    assert.ok(page.includes('data-example-level="' + level + '"'));
    const report = await request('/api/report-example/' + level);
    assert.equal(report.level, level);
    assert.ok(report.evidence.length > 0);
    assert.equal(report.next?.level, level < 6 ? level + 1 : undefined);
  }
  let state = await request('/api/interviews', 'POST', { sample: false });
  const endpoint = '/api/interviews/' + state.id;
  for (const [step, answer] of sampleAnswers.entries()) {
    state = await request(endpoint, 'POST', { step, answer });
    assert.equal(state.step, step + 1);
    if (step === 0) {
      request = createPagesRequest(storage);
      assert.deepEqual(await request(endpoint), state);
      await assert.rejects(request(endpoint, 'POST', { step, answer }), { status: 409 });
    }
  }
  assert.deepEqual(state.report, example);
  assert.equal(state.report.next.level, 4);
  await request(endpoint, 'DELETE');
  await assert.rejects(request(endpoint), { status: 404 });
});
