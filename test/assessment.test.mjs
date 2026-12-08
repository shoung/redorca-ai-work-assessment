import assert from 'node:assert/strict';
import { test } from 'node:test';

const rubric = await import('../src/rubric.mjs').catch(() => ({}));
const interview = await import('../src/interview.mjs').catch(() => ({}));
const providerModule = await import('../src/provider.mjs').catch(() => ({}));
const server = await import('../server.mjs').catch(() => ({}));

test('the demo case achieves L3 from concrete, reusable evidence', async () => {
  assert.ok(rubric.sampleAnswers, 'sample answers must exist');
  let state = interview.createInterview({ sample: true });
  for (const answer of rubric.sampleAnswers) {
    state = await interview.advanceInterview(state, answer);
  }
  assert.equal(state.report.level, 3);
  assert.equal(state.report.next.level, 4);
  assert.ok(state.report.evidence.every(({ quote, answer }) => state.answers[answer - 1].includes(quote)));
});

test('unproven prerequisites and invented quotes cannot elevate the level', () => {
  assert.equal(typeof interview.makeReport, 'function');
  const answers = ['我用豆包写文案。', '把一批表格交给 WorkBuddy 归档。'];
  const result = interview.makeReport(answers, {
    '1a': { answer: 1, quote: '我用豆包写文案' },
    '1b': { answer: 1, quote: '我逐条核验，并且修改后发送给了客户' },
    '3a': { answer: 2, quote: '交给 WorkBuddy 归档' },
  });
  assert.equal(result.level, 0);
  assert.equal(result.next.level, 1);
  assert.ok(result.next.missing.some(({ id }) => id === '1b'));
});

test('a proven L6 report has no higher level', () => {
  assert.ok(rubric.levels);
  const criteria = rubric.levels.flatMap(({ criteria }) => criteria);
  const quotes = criteria.map(({ id, text }) => `我的实际证据 ${id}。我已经完成${text}`);
  const claims = Object.fromEntries(criteria.map(({ id }, index) => [id, { answer: 1, quote: quotes[index] }]));
  const report = interview.makeReport([quotes.join('；')], claims);
  assert.equal(report.level, 6);
  assert.equal(report.next, null);
});

test('demo grading rejects an explicit denial of checking or correcting the work', async () => {
  let state = interview.createInterview();
  const answers = [
    '我用豆包把销售任务整理成周报，提供了台账然后发给同事。',
    '我没有核对原始台账，也没纠正错误。',
    '没有相关经历。', '没有相关经历。', '没有相关经历。', '没有相关经历。',
  ];
  for (const answer of answers) state = await interview.advanceInterview(state, answer);
  assert.equal(state.report.level, 0);
  assert.ok(state.report.next.missing.some(({ id }) => id === '1b'));
});

test('a failed model response can be retried without consuming an answer', async () => {
  assert.equal(typeof interview.createInterview, 'function');
  const state = interview.createInterview();
  await assert.rejects(interview.advanceInterview(state, '我用豆包改了客服的通知。', { followUp: async () => { throw new Error('upstream'); } }), /upstream/);
  assert.equal(state.answers.length, 0);
  const next = await interview.advanceInterview(state, '我用豆包改了客服的通知。', { followUp: async () => '你怎样核对通知内容？' });
  assert.deepEqual(next.answers, ['我用豆包改了客服的通知。']);
  assert.equal(next.questions.at(-1), '你怎样核对通知内容？');
});

test('provider sends the interview to a compatible server and reads JSON', async () => {
  assert.equal(typeof providerModule.createProvider, 'function');
  const provider = providerModule.createProvider({
    AI_API_KEY: 'test-key',
    AI_BASE_URL: 'https://example.test/v1',
    AI_MODEL: 'test-model',
  }, async (url, options) => {
    assert.equal(url, 'https://example.test/v1/chat/completions');
    assert.equal(options.headers.Authorization, 'Bearer test-key');
    const input = JSON.parse(options.body);
    assert.equal(input.model, 'test-model');
    assert.equal(input.response_format.type, 'json_object');
    assert.equal(JSON.parse(input.messages[1].content).answer, '我用豆包核对了一份报告。');
    return Response.json({ choices: [{ message: { content: '{"question":"你是怎么核对的？"}' } }] });
  });
  assert.equal(await provider.followUp('原题', '我用豆包核对了一份报告。'), '你是怎么核对的？');
});

test('HTTP interview serves the page, rejects duplicate progress, resumes and issues a report', async (context) => {
  assert.equal(typeof server.createApp, 'function');
  const app = server.createApp();
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  context.after(() => new Promise((resolve) => app.close(resolve)));
  const base = `http://127.0.0.1:${app.address().port}`;
  const post = (path, body) => fetch(base + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const home = await fetch(base);
  assert.equal(home.status, 200);
  const markup = await home.text();
  assert.match(markup, /AI 职场力测评/);
  assert.doesNotMatch(markup, /href="#report-example"|网页演示|基于实际工作经历/);
  const guidance = await fetch(base + '/report-guidance.js');
  assert.equal(guidance.status, 200);
  const brand = await fetch(base + '/brand/logo.png');
  assert.equal(brand.status, 200);
  assert.equal(brand.headers.get('content-type'), 'image/png');
  const cover = await fetch(base + '/course-covers/BV1oPxR6EEda-p22.webp');
  assert.equal(cover.status, 200);
  assert.equal(cover.headers.get('content-type'), 'image/webp');
  const font = await fetch(base + '/icons/fa-solid-900.woff2');
  assert.equal(font.status, 200);
  assert.equal(font.headers.get('content-type'), 'font/woff2');
  const started = await post('/api/interviews', { sample: true });
  assert.equal(started.status, 201);
  let state = await started.json();
  const path = `/api/interviews/${state.id}`;
  assert.equal(state.mode, 'sample');
  assert.equal(state.step, 0);
  assert.equal((await post(path, { step: 0, answer: ' ' })).status, 400);
  const firstAnswer = { step: state.step, answer: rubric.sampleAnswers[0] };
  const concurrent = await Promise.all([post(path, firstAnswer), post(path, firstAnswer)]);
  assert.deepEqual(concurrent.map(({ status }) => status).sort(), [200, 409]);
  state = await (await fetch(base + path)).json();
  assert.equal(state.step, 1);
  for (const answer of rubric.sampleAnswers.slice(1)) {
    const response = await post(path, { step: state.step, answer });
    assert.equal(response.status, 200);
    state = await response.json();
  }
  assert.equal(state.report.level, 3);
  const example = await fetch(base + '/api/report-example');
  assert.equal(example.status, 200);
  assert.deepEqual(await example.json(), state.report);
  assert.equal((await post(path, { step: state.step, answer: 'again' })).status, 409);
  assert.equal((await fetch(base + path, { method: 'DELETE' })).status, 204);
  assert.equal((await fetch(base + path)).status, 404);
});
