const byId = (id) => document.getElementById(id);
const answer = byId('answer');
const chatLog = byId('chat-log');
const chatStatus = byId('chat-status');
const sessionKey = 'work-assessment.session';
const skipText = '我没有相关的实际经历。';
const exampleTools = chatLog.querySelector('.tool-examples');
const initialQuestion = chatLog.querySelector('.message p').textContent;
const isPages = document.documentElement.dataset.runtime === 'pages';
const modeLabels = { ai: 'AI 访谈', demo: isPages ? '网页演示' : '本地演示', sample: '示例访谈' };
let pagesRequest;
let config = { mode: 'demo', levels: [], opening: initialQuestion };
let session;
let busy = false;
let exampleReport;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

async function request(path, method = 'GET', body) {
  if (isPages) {
    pagesRequest ??= import('./assessment/pages.mjs').then(({ createPagesRequest }) => {
      let storage;
      try { storage = sessionStorage; } catch { /* Storage may be unavailable. */ }
      return createPagesRequest(storage);
    });
    return (await pagesRequest)(path, method, body);
  }
  const response = await fetch(path, {
    method,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (response.status === 204) return;
  const data = await response.json();
  if (!response.ok) {
    const error = new Error(data.error || '请求失败，请稍后重试。');
    error.status = response.status;
    throw error;
  }
  return data;
}

function rememberSession() {
  try {
    if (session) sessionStorage.setItem(sessionKey, session.id);
    else sessionStorage.removeItem(sessionKey);
  } catch {
    // Browsers may disable session storage.
  }
}

function selectRoute() {
  const route = location.hash.slice(1);
  const selected = route === 'levels' || route === 'report-example' || (route === 'report' && session?.report)
    ? route : 'assessment';
  const view = selected === 'report-example' ? 'report' : selected;
  for (const link of document.querySelectorAll('[data-route]')) {
    if (link.dataset.route === selected) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  for (const page of ['assessment', 'levels', 'report']) byId(page + '-view').hidden = page !== view;
  byId('mode-tag').textContent = selected === 'report-example' ? '示例报告' : modeLabels[mode()];
  if (view === 'report') showReport(selected === 'report-example');
  return view;
}

function mode() {
  return session?.mode ?? config.mode;
}

function renderControls() {
  const finished = Boolean(session?.report);
  byId('mode-tag').textContent = location.hash === '#report-example' ? '示例报告' : modeLabels[mode()];
  byId('chat-subtitle').textContent = finished ? '访谈已完成' : !session ? '准备就绪' : '第 ' + (session.step + 1) + ' 轮访谈';
  byId('start-label').textContent = session ? (finished ? '查看我的报告' : '继续测评') : '开始测评';
  byId('sample-button').hidden = Boolean(session);
  byId('reset-button').hidden = !session;
  byId('skip-button').hidden = !session || finished;
  byId('fill-sample').hidden = !session?.sampleAnswer;
  byId('input-wrap').hidden = finished;
  byId('keyboard-hint').hidden = finished;
  byId('report-button').hidden = !finished;
  for (const id of ['start-button', 'sample-button', 'reset-button', 'skip-button', 'fill-sample', 'send-button', 'answer']) {
    byId(id).disabled = busy;
  }
  document.querySelector('[data-route="report"]').hidden = !finished;
}

function addMessage(author, text) {
  const message = element('div', undefined, 'message ' + author);
  message.append(element('span', author === 'assistant' ? '测评助手' : '你', 'message-label'), element('p', text));
  chatLog.append(message);
}

function renderInterview() {
  const step = session?.step ?? 0;
  chatLog.replaceChildren();
  (session?.questions ?? [config.opening]).forEach((question, index) => {
    addMessage('assistant', question);
    const reply = session?.answers[index];
    if (reply) addMessage('user', reply);
    if (!step) chatLog.append(exampleTools);
  });
  if (session?.report) addMessage('assistant', '访谈已完成。你可以在测评报告里查看等级、回答依据和练习建议。');
  chatLog.scrollTop = chatLog.scrollHeight;
  const bar = byId('progress-bar');
  bar.value = step;
  byId('progress-count').replaceChildren(document.createTextNode(step + ' '), element('small', '/ ' + bar.max));
  for (const [index, item] of [...byId('progress-list').children].entries()) {
    const current = index === step;
    item.classList.toggle('done', index < step);
    item.classList.toggle('current', current);
    item.firstElementChild.textContent = index < step ? '✓' : String(index + 1).padStart(2, '0');
    if (current) item.setAttribute('aria-current', 'step');
    else item.removeAttribute('aria-current');
  }
  renderControls();
}

function renderLevels() {
  const cards = config.levels.map((level) => {
    const card = element('article', undefined, 'level-card');
    card.append(
      element('span', 'L' + level.level, 'level-id'),
      element('h2', level.name),
      element('p', level.summary),
      element('p', level.example, 'example'),
    );
    return card;
  });
  byId('levels-grid').replaceChildren(...cards);
}

async function showReport(isExample) {
  byId('report-title').textContent = isExample ? '测评报告示例' : '你的测评报告';
  byId('report-return').firstChild.textContent = isExample && !session ? '去做测评 ' : '返回对话 ';
  if (!isExample) {
    renderReport(session.report, mode());
    return;
  }
  const content = byId('report-content');
  byId('report-description').textContent = '电商运营周报案例生成的模拟报告。';
  content.replaceChildren(element('p', '正在载入报告示例…', 'report-loading'));
  try {
    exampleReport ??= request('/api/report-example');
    const report = await exampleReport;
    if (location.hash === '#report-example') renderReport(report, 'example');
  } catch (error) {
    exampleReport = undefined;
    if (location.hash !== '#report-example') return;
    const retry = element('button', '重新载入', 'text-button');
    retry.type = 'button';
    retry.addEventListener('click', () => showReport(true));
    content.replaceChildren(element('p', errorText(error), 'report-loading'), retry);
  }
}

function renderReport(report, reportMode) {
  const descriptions = {
    ai: '依据本次访谈中你描述的实际工作与交付情况。',
    demo: isPages ? '网页演示结果，由浏览器内的规则生成。' : '本地演示结果，由关键词规则生成。',
    sample: '示例访谈结果，由本地规则生成。',
    example: '电商运营周报案例生成的模拟报告。',
  };
  byId('report-description').textContent = descriptions[reportMode];
  const banner = element('section', undefined, 'result-hero');
  banner.setAttribute('aria-label', '本次测评等级');
  const grade = element('div', undefined, 'result-grade');
  const gradeLabel = element('strong', report.level ? 'L' + report.level : '起点', report.level ? 'grade-value' : 'grade-value grade-starter');
  grade.append(gradeLabel, element('span', '本次展现等级'));
  const outcome = element('div', undefined, 'result-outcome');
  const scale = element('ol', undefined, 'result-scale');
  scale.setAttribute('aria-label', '六级能力路径');
  for (const level of config.levels) {
    const reached = level.level <= report.level;
    const step = element('li', undefined, reached ? 'reached' : undefined);
    if (level.level === report.level) step.setAttribute('aria-current', 'step');
    step.append(element('strong', 'L' + level.level), element('span', level.name));
    scale.append(step);
  }
  outcome.append(element('h2', report.name), element('p', report.summary), scale);
  banner.append(grade, outcome);
  const columns = element('div', undefined, 'report-columns');
  const evidence = element('section', undefined, 'report-evidence');
  evidence.append(element('h2', '判级依据'));
  if (!report.evidence.length) evidence.append(element('p', '本次回答未提供足够的可引用证据。可以从一个实际用过的 AI 工作成果说起。'));
  for (const item of report.evidence) {
    const figure = element('figure');
    const caption = element('figcaption', undefined, 'evidence-caption');
    caption.append(element('span', '第 ' + item.answer + ' 轮'), element('strong', item.text));
    figure.append(caption, element('blockquote', item.quote));
    evidence.append(figure);
  }
  const practice = element('aside', undefined, 'report-next');
  if (report.next) {
    practice.append(element('h2', '迈向 L' + report.next.level + ' ' + report.next.name));
    const list = element('ul');
    report.next.missing.forEach(({ text }) => list.append(element('li', text)));
    practice.append(list);
  } else {
    practice.append(element('h2', '继续巩固'));
  }
  const exercise = element('div', undefined, 'report-exercise');
  exercise.append(element('h3', '下一步练习'), element('p', report.practice));
  practice.append(exercise);
  columns.append(evidence, practice);
  byId('report-content').replaceChildren(banner, columns);
}

async function begin(sample) {
  session = await request('/api/interviews', 'POST', { sample });
  rememberSession();
  renderInterview();
}

function focusChat() {
  byId('chat-panel').scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  answer.focus({ preventScroll: true });
}

async function start(sample) {
  if (busy) return;
  if (session?.report) {
    location.hash = 'report';
    return;
  }
  busy = true;
  chatStatus.textContent = '';
  renderControls();
  try {
    if (!session) await begin(sample);
  } catch (error) {
    chatStatus.textContent = errorText(error);
  } finally {
    busy = false;
    renderControls();
    focusChat();
  }
}

function errorText(error) {
  return error.status ? error.message : '暂时无法连接测评服务，请稍后重试。';
}

async function submit(reply) {
  if (busy || session?.report) return;
  if (!reply) {
    chatStatus.textContent = '请输入回答后再发送。';
    return;
  }
  busy = true;
  chatStatus.textContent = session?.step === 5 ? '正在整理测评报告…' : '正在记录回答…';
  renderControls();
  try {
    if (!session) await begin(false);
    const path = '/api/interviews/' + session.id;
    const previousStep = session.step;
    try {
      session = await request(path, 'POST', { step: previousStep, answer: reply });
    } catch (error) {
      if (error.status !== 409) throw error;
      session = await request(path);
      if (session.step === previousStep) throw error;
      if (session.answers[previousStep] !== reply) {
        renderInterview();
        chatStatus.textContent = '进度已在另一处更新，你可以重新发送这条回答。';
        return;
      }
    }
    answer.value = '';
    chatStatus.textContent = '';
    renderInterview();
    if (session.report) location.hash = 'report';
  } catch (error) {
    if (error.status === 404) {
      session = undefined;
      rememberSession();
      renderInterview();
    }
    chatStatus.textContent = errorText(error);
  } finally {
    busy = false;
    renderControls();
    if (!session?.report) answer.focus();
  }
}

byId('start-button').addEventListener('click', () => start(false));
byId('sample-button').addEventListener('click', () => start(true));
byId('fill-sample').addEventListener('click', () => {
  if (session?.sampleAnswer) answer.value = session.sampleAnswer;
  answer.focus();
});
byId('skip-button').addEventListener('click', () => submit(skipText));
byId('composer').addEventListener('submit', (event) => {
  event.preventDefault();
  submit(answer.value.trim());
});
answer.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
    event.preventDefault();
    byId('composer').requestSubmit();
  }
});

byId('reset-button').addEventListener('click', async () => {
  if (!session || busy) return;
  busy = true;
  chatStatus.textContent = '';
  renderControls();
  try {
    await request('/api/interviews/' + session.id, 'DELETE');
  } catch (error) {
    if (error.status !== 404) {
      chatStatus.textContent = errorText(error);
      busy = false;
      renderControls();
      return;
    }
  }
  session = undefined;
  rememberSession();
  answer.value = '';
  busy = false;
  renderInterview();
  answer.focus();
});

window.addEventListener('hashchange', () => {
  if (location.hash === '#main-content') return;
  const route = selectRoute();
  window.scrollTo(0, 0);
  if (route !== 'assessment') byId(route + '-title').focus({ preventScroll: true });
});

async function restore() {
  busy = true;
  renderControls();
  try {
    config = await request('/api/config');
    renderLevels();
    let id;
    try { id = sessionStorage.getItem(sessionKey); } catch { /* Storage may be unavailable. */ }
    if (id) session = await request('/api/interviews/' + id);
  } catch (error) {
    if (error.status === 404) rememberSession();
    chatStatus.textContent = errorText(error);
  } finally {
    busy = false;
    renderInterview();
    selectRoute();
  }
}

restore();
