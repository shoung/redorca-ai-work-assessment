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
  assert.deepEqual((await readdir(output)).sort(), ['app.js', 'assessment', 'brand', 'index.html', 'report-guidance.js', 'styles.css']);
  const index = await readFile(join(output, 'index.html'), 'utf8');
  assert.match(index, /data-runtime="pages"/);
  assert.doesNotMatch(index, /(?:src|href)="\//);
  const { createPagesRequest } = await import(pathToFileURL(join(output, 'assessment', 'pages.mjs')));
  const values = new Map();
  const storage = { getItem: (key) => values.get(key), setItem: (key, value) => values.set(key, value), removeItem: (key) => values.delete(key) };
  let request = createPagesRequest(storage);
  const config = await request('/api/config');
  assert.equal(config.mode, 'demo');
  assert.equal(config.levels.length, 6);
  const example = await request('/api/report-example');
  assert.equal(example.level, 3);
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
