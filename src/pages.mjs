import { advanceInterview, assessmentConfig, createInterview, createSampleReport, interviewView } from './interview.mjs';

const storageKey = 'work-assessment.pages-interview';

function requestError(status, message) {
  return Object.assign(new Error(message), { status });
}

export function createPagesRequest(storage) {
  let entry;
  let busy = false;
  try {
    const saved = storage?.getItem(storageKey);
    if (saved) entry = JSON.parse(saved);
  } catch {
    // Keep the interview in memory if browser storage is unavailable.
  }

  function save(nextEntry) {
    entry = nextEntry;
    try {
      if (entry) storage?.setItem(storageKey, JSON.stringify(entry));
      else storage?.removeItem(storageKey);
    } catch {
      // The in-memory record still supports the current visit.
    }
  }

  return async function request(path, method = 'GET', body) {
    if (path === '/api/config' && method === 'GET') return assessmentConfig();
    const reportPath = /^\/api\/report-example(?:\/([1-6]))?$/.exec(path);
    if (reportPath && method === 'GET') return createSampleReport(Number(reportPath[1] ?? 3));
    if (path === '/api/interviews' && method === 'POST') {
      save({ id: crypto.randomUUID(), state: createInterview({ sample: body?.sample === true }) });
      return interviewView(entry.id, entry.state);
    }

    if (!entry || path !== '/api/interviews/' + entry.id) {
      throw requestError(404, '这次访谈已结束或丢失，请重新开始。');
    }
    if (method === 'DELETE') {
      save(undefined);
      return;
    }
    if (method === 'GET') return interviewView(entry.id, entry.state);
    if (method !== 'POST') throw requestError(405, '当前操作不受支持。');

    const answer = typeof body?.answer === 'string' ? body.answer.trim() : '';
    if (!answer || answer.length > 1600) throw requestError(400, '请填写 1 至 1600 字的回答。');
    if (busy || entry.state.report || entry.state.answers.length !== body.step) {
      throw requestError(409, '访谈进度已更新。');
    }
    busy = true;
    const current = entry;
    try {
      const state = await advanceInterview(current.state, answer);
      if (entry !== current) throw requestError(404, '这次访谈已结束或丢失，请重新开始。');
      save({ id: current.id, state });
      return interviewView(entry.id, state);
    } finally {
      busy = false;
    }
  };
}
