import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { courseCoverFiles } from './public/report-guidance.js';
import { advanceInterview, assessmentConfig, createInterview, createSampleReport, interviewView } from './src/interview.mjs';
import { createProvider } from './src/provider.mjs';

const sessionMaxAge = 60 * 60 * 1000;
const staticFiles = new Map([
  ['/', ['index.html', 'text/html']],
  ['/styles.css', ['styles.css', 'text/css']],
  ['/app.js', ['app.js', 'text/javascript']],
  ['/report-guidance.js', ['report-guidance.js', 'text/javascript']],
  ['/brand/logo.png', ['brand/logo.png', 'image/png']],
  ['/brand/favicon.png', ['brand/favicon.png', 'image/png']],
  ['/icons/fa-solid-900.woff2', ['icons/fa-solid-900.woff2', 'font/woff2']],
  ['/icons/LICENSE.txt', ['icons/LICENSE.txt', 'text/plain']],
  ...courseCoverFiles.map((name) => ['/' + name, [name, 'image/webp']]),
]);

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function json(response, status, value) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(value));
}

async function readJson(request) {
  if (request.headers['content-type']?.split(';')[0]?.trim() !== 'application/json') {
    throw new RequestError(415, '请使用 JSON 发送请求。');
  }
  const chunks = [];
  let bytes = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length;
    if (bytes > 12000) {
      request.resume();
      throw new RequestError(413, '这条消息太长，请缩短后再发送。');
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new RequestError(400, '无法读取请求，请重新提交。');
  }
}

export function createApp(provider = null) {
  const sessions = new Map();
  const expireSessions = (now = Date.now()) => {
    for (const [id, entry] of sessions) {
      if (entry.expires <= now && !entry.busy) sessions.delete(id);
    }
  };
  const publicState = (id, { state }) => interviewView(id, state, Boolean(provider));

  const app = createServer(async (request, response) => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('Content-Security-Policy', "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    try {
      const { pathname } = new URL(request.url, 'http://localhost');
      if (request.method === 'GET' && staticFiles.has(pathname)) {
        const [file, type] = staticFiles.get(pathname);
        const body = await readFile(new URL('./public/' + file, import.meta.url));
        response.writeHead(200, { 'Content-Type': type.startsWith('text/') ? type + '; charset=utf-8' : type });
        response.end(body);
        return;
      }
      if (request.method === 'GET' && pathname === '/api/config') {
        json(response, 200, assessmentConfig(Boolean(provider)));
        return;
      }
      const reportPath = /^\/api\/report-example(?:\/([1-6]))?$/.exec(pathname);
      if (reportPath && request.method === 'GET') {
        json(response, 200, await createSampleReport(Number(reportPath[1] ?? 3)));
        return;
      }
      if (request.method === 'POST' && pathname === '/api/interviews') {
        const body = await readJson(request);
        const now = Date.now();
        expireSessions(now);
        if (sessions.size >= 300) throw new RequestError(503, '当前测评人数较多，请稍后重试。');
        const id = randomUUID();
        const entry = { state: createInterview({ sample: body?.sample === true }), expires: now + sessionMaxAge, busy: false };
        sessions.set(id, entry);
        json(response, 201, publicState(id, entry));
        return;
      }
      const match = /^\/api\/interviews\/([0-9a-f-]{36})$/.exec(pathname);
      if (!match) throw new RequestError(404, '没有找到这个页面。');
      const [, id] = match;
      const entry = sessions.get(id);
      if (!entry || entry.expires <= Date.now()) {
        if (!entry?.busy) sessions.delete(id);
        throw new RequestError(404, '这次访谈已过期，请重新开始。');
      }
      if (request.method === 'GET') {
        json(response, 200, publicState(id, entry));
        return;
      }
      if (request.method === 'DELETE') {
        sessions.delete(id);
        response.writeHead(204).end();
        return;
      }
      if (request.method !== 'POST') throw new RequestError(405, '当前操作不受支持。');
      const body = await readJson(request);
      if (sessions.get(id) !== entry || entry.expires <= Date.now()) {
        throw new RequestError(404, '这次访谈已过期，请重新开始。');
      }
      const answer = typeof body?.answer === 'string' ? body.answer.trim() : '';
      if (!answer || answer.length > 1600) throw new RequestError(400, '请填写 1 至 1600 字的回答。');
      if (entry.busy || entry.state.report || entry.state.answers.length !== body?.step) {
        throw new RequestError(409, '访谈进度已更新。');
      }
      entry.busy = true;
      try {
        entry.state = await advanceInterview(entry.state, answer, entry.state.sample ? null : provider);
        entry.expires = Date.now() + sessionMaxAge;
        json(response, 200, publicState(id, entry));
      } catch {
        throw new RequestError(502, '评测服务暂时未能回复。当前回答仍在输入框，请稍后重试。');
      } finally {
        entry.busy = false;
      }
    } catch (error) {
      if (!response.headersSent) json(response, error.status ?? 500, { error: error.status ? error.message : '服务出现错误，请稍后重试。' });
      else response.end();
    }
  });
  const sweeper = setInterval(expireSessions, 60_000).unref();
  app.once('close', () => clearInterval(sweeper));
  return app;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.loadEnvFile();
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const host = process.env.HOST || '127.0.0.1';
  const port = Number(process.env.PORT || 3000);
  const provider = createProvider();
  const app = createApp(provider);
  app.listen(port, host, () => console.log('AI 职场力测评： http://' + host + ':' + app.address().port + ' · ' + (provider ? 'AI 访谈' : '本地演示')));
}
