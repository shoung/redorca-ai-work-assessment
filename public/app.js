import { getReportGuidance, reportRoles } from './report-guidance.js';

const byId = (id) => document.getElementById(id);
const answer = byId('answer');
const chatLog = byId('chat-log');
const chatStatus = byId('chat-status');
const sessionKey = 'work-assessment.session';
const roleKey = 'work-assessment.role';
const skipText = '我没有相关的实际经历。';
const levelIcons = ['seedling', 'copy', 'robot', 'sitemap', 'rocket', 'chart-line'];
const exampleTools = chatLog.querySelector('.tool-examples');
const roleHint = byId('role-hint');
const initialQuestion = chatLog.querySelector('.message p').textContent;
const isPages = document.documentElement.dataset.runtime === 'pages';
const fixedExampleLevel = Number(document.documentElement.dataset.exampleLevel ?? 0);
let pagesRequest;
let config = { mode: 'demo', levels: [], opening: initialQuestion };
let session;
let busy = false;
const exampleReports = new Map();
let selectedRole;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function icon(name) {
  const node = element('span', undefined, 'ui-icon fa-' + name);
  node.setAttribute('aria-hidden', 'true');
  return node;
}

function iconHeading(tag, name, label) {
  const heading = element(tag, undefined, 'icon-heading');
  heading.append(icon(name), element('span', label));
  return heading;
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

function activeExampleLevel() {
  return fixedExampleLevel || (location.hash === '#report-example' ? 3 : 0);
}

function selectRoute() {
  const route = location.hash.slice(1);
  const exampleLevel = activeExampleLevel();
  const selected = exampleLevel ? 'report-example' : route === 'levels' || (route === 'report' && session?.report)
    ? route : 'assessment';
  const view = selected === 'report-example' ? 'report' : selected;
  for (const link of document.querySelectorAll('[data-route]')) {
    if (link.dataset.route === selected) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  for (const page of ['assessment', 'levels', 'report']) byId(page + '-view').hidden = page !== view;
  if (view === 'report') showReport(exampleLevel);
  return view;
}

function mode() {
  return session?.mode ?? config.mode;
}

function renderControls() {
  const finished = Boolean(session?.report);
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
  document.querySelector('[data-route="report"]').hidden = !finished || Boolean(fixedExampleLevel);
}

function refreshRoleHint() {
  const profile = reportRoles.find(({ value }) => value === selectedRole);
  byId('assessment-role').value = selectedRole ?? 'general';
  roleHint.hidden = !profile?.example;
  roleHint.textContent = profile?.example ? '例如，你可以' + profile.example : '';
}

function configureRolePicker(picker, currentRole, onChange) {
  for (const { value, label } of reportRoles) {
    const option = element('option', label);
    option.value = value;
    picker.append(option);
  }
  picker.value = currentRole;
  picker.addEventListener('change', () => {
    selectedRole = picker.value;
    try { sessionStorage.setItem(roleKey, selectedRole); } catch { /* Storage may be unavailable. */ }
    refreshRoleHint();
    onChange?.(selectedRole);
  });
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
    if (!step) chatLog.append(exampleTools, roleHint);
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
    const rung = element('li', undefined, 'level-rung');
    const badge = element('span', undefined, 'level-badge');
    badge.append(icon(levelIcons[level.level - 1]));
    const card = element('div', undefined, 'level-card');
    const title = element('h2');
    title.append(
      element('span', 'L' + level.level, 'level-id'),
      ' ' + level.name,
    );
    card.append(
      title,
      element('p', level.summary),
      element('p', level.example, 'example'),
    );
    rung.append(badge, card);
    return rung;
  });
  byId('level-ascent').replaceChildren(...cards);
}

async function showReport(exampleLevel) {
  byId('report-title').textContent = exampleLevel ? 'L' + exampleLevel + ' 测评报告示例' : '你的测评报告';
  byId('report-return').firstChild.textContent = exampleLevel && !session ? '去做测评 ' : '返回对话 ';
  if (!exampleLevel) {
    renderReport(session.report, mode());
    return;
  }
  const content = byId('report-content');
  byId('report-description').textContent = '以虚构的游戏美术外包交付为例。';
  content.replaceChildren(element('p', '正在载入报告示例…', 'report-loading'));
  try {
    if (!exampleReports.has(exampleLevel)) {
      exampleReports.set(exampleLevel, request('/api/report-example/' + exampleLevel));
    }
    const report = await exampleReports.get(exampleLevel);
    if (activeExampleLevel() === exampleLevel) renderReport(report, 'example');
  } catch (error) {
    exampleReports.delete(exampleLevel);
    if (activeExampleLevel() !== exampleLevel) return;
    const retry = element('button', '重新载入', 'text-button');
    retry.type = 'button';
    retry.addEventListener('click', () => showReport(exampleLevel));
    content.replaceChildren(element('p', errorText(error), 'report-loading'), retry);
  }
}

function renderReport(report, reportMode) {
  const descriptions = {
    ai: '这是你在这次对话中展现的能力。',
    demo: '这份演示报告根据你的回答和预设规则生成。',
    sample: '这份演示报告以美术外包交付周报为例。',
    example: '以虚构的游戏美术外包交付为例。',
  };
  byId('report-description').textContent = descriptions[reportMode];
  const role = selectedRole ?? (reportMode === 'sample' || reportMode === 'example' ? 'pm' : 'general');
  const guidance = getReportGuidance(report, role);
  const banner = element('section', undefined, 'result-hero');
  banner.setAttribute('aria-label', '本次测评等级');
  const grade = element('div', undefined, 'result-grade');
  const gradeLabel = element('strong', report.level ? 'L' + report.level : '起点', report.level ? 'grade-value' : 'grade-value grade-starter');
  grade.append(gradeLabel, element('span', '本次展现等级'));
  const outcome = element('div', undefined, 'result-outcome');
  const scale = element('ol', undefined, 'result-scale');
  scale.setAttribute('aria-label', '六级能力路径');
  scale.setAttribute('role', 'list');
  for (const level of config.levels) {
    const reached = level.level <= report.level;
    const current = level.level === report.level;
    const step = element('li', undefined, reached ? 'reached' : undefined);
    if (current) step.setAttribute('aria-current', 'step');
    const marker = element('span', undefined, 'scale-marker');
    marker.append(icon(current ? 'flag-checkered' : reached ? 'check' : levelIcons[level.level - 1]));
    step.append(marker, element('strong', 'L' + level.level), element('span', level.name, 'scale-name'));
    scale.append(step);
  }
  outcome.append(element('h2', report.name), element('p', guidance.summary), scale);
  banner.append(grade, outcome);
  const evidence = element('section', undefined, 'report-evidence');
  evidence.append(iconHeading('h2', 'magnifying-glass', '为什么是这个等级'));
  if (!guidance.evidence.length) evidence.append(element('p', '这次的回答里还找不到足够的例子。可以从一件实际做完的事聊起，比如整理周报或核对一张表。'));
  for (const item of guidance.evidence) {
    const figure = element('figure');
    const caption = element('figcaption', undefined, 'evidence-caption');
    caption.append(element('span', '第 ' + item.answer + ' 轮'), element('strong', item.text));
    figure.append(caption, element('blockquote', item.quote));
    evidence.append(figure);
  }
  const practice = element('section', undefined, 'report-next');
  const nextTitle = report.next ? '迈向 L' + report.next.level + ' ' + report.next.name : '把 L6 的做法用到更多项目';
  practice.append(iconHeading('h2', 'arrow-up', nextTitle));
  if (guidance.missing.length) {
    const gaps = element('section', undefined, 'report-gaps');
    const list = element('ul');
    guidance.missing.forEach(({ text }) => list.append(element('li', text)));
    gaps.append(iconHeading('h3', 'list-check', '还可以补上'), list);
    practice.append(gaps);
  }
  const learning = element('section', undefined, 'report-study');
  const directions = element('ol');
  for (const direction of guidance.learning.directions) directions.append(element('li', direction));
  learning.append(iconHeading('h3', 'graduation-cap', '建议先学'), directions);
  for (const workflow of guidance.learning.workflows ?? []) {
    const option = element('details', undefined, 'workflow-option');
    const steps = element('ol');
    for (const step of workflow.steps) steps.append(element('li', step));
    option.append(element('summary', workflow.title), steps);
    learning.append(option);
  }
  const exercise = element('section', undefined, 'report-exercise');
  const exercisePicker = element('label', '按岗位看练习', 'role-picker');
  const exerciseRole = element('select');
  exerciseRole.id = 'report-role';
  exercisePicker.append(exerciseRole);
  const instructions = element('p', guidance.practice);
  instructions.setAttribute('aria-live', 'polite');
  configureRolePicker(exerciseRole, role, (value) => {
    instructions.textContent = getReportGuidance(report, value).practice;
  });
  exercise.append(iconHeading('h3', 'bullseye', '在岗位上练一次'), exercisePicker, instructions);
  const courses = element('section', undefined, 'report-courses');
  const courseList = element('ul', undefined, 'course-list');
  courseList.setAttribute('role', 'list');
  for (const course of guidance.learning.courses) {
    const link = element('a', undefined, 'course-card');
    link.href = course.url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    const cover = element('span', undefined, 'course-cover');
    const image = element('img');
    image.alt = '';
    image.width = 480;
    image.height = 270;
    image.loading = 'lazy';
    image.decoding = 'async';
    image.src = new URL('./' + course.cover, import.meta.url).href;
    cover.append(image, icon('circle-play'));
    const copy = element('div', undefined, 'course-copy');
    const publication = element('time', course.published + ' 发布', 'course-date');
    publication.dateTime = course.published;
    copy.append(element('strong', course.title, 'course-title'), publication, element('p', course.detail));
    link.append(cover, copy);
    const item = element('li');
    item.append(link);
    courseList.append(item);
  }
  courses.append(iconHeading('h3', 'circle-play', 'B 站推荐课程'), courseList);
  practice.append(learning, exercise, courses);
  byId('report-content').replaceChildren(banner, evidence, practice);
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
try {
  const stored = sessionStorage.getItem(roleKey);
  if (reportRoles.some(({ value }) => value === stored)) selectedRole = stored;
} catch { /* Storage may be unavailable. */ }
configureRolePicker(byId('assessment-role'), selectedRole ?? 'general');
refreshRoleHint();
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

if (fixedExampleLevel) {
  for (const link of document.querySelectorAll('a[href="#assessment"], a[href="#levels"], a[href="#report"]')) {
    link.setAttribute('href', './' + link.getAttribute('href'));
  }
}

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
