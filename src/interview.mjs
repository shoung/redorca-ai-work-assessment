import { levels, opening, rounds, sampleAnswers, sampleAnswersForLevel } from './rubric.mjs';

export function assessmentConfig(ai = false) {
  return {
    mode: ai ? 'ai' : 'demo',
    topics: rounds.map(({ title }) => title),
    levels: levels.map(({ criteria, ...level }) => level),
    opening,
  };
}

export function interviewView(id, state, ai = false) {
  return {
    id,
    mode: state.sample ? 'sample' : ai ? 'ai' : 'demo',
    step: state.answers.length,
    questions: state.questions,
    answers: state.answers,
    report: state.report,
    sampleAnswer: state.sample ? sampleAnswers[state.answers.length] : undefined,
  };
}

export function createInterview({ sample = false } = {}) {
  return { sample, answers: [], questions: [rounds[0].question], report: null };
}

export async function advanceInterview(state, answer, provider) {
  const answers = [...state.answers, answer];
  const next = rounds[answers.length];
  if (next) {
    const question = provider ? await provider.followUp(next.question, answer) : next.question;
    return { ...state, answers, questions: [...state.questions, question] };
  }
  const claims = provider ? await provider.assess(state.questions, answers) : demoClaims(answers);
  return { ...state, answers, report: makeReport(answers, claims) };
}

export async function createSampleReport(level = 3) {
  let state = createInterview({ sample: true });
  for (const answer of sampleAnswersForLevel(level)) state = await advanceInterview(state, answer);
  return state.report;
}

function demoClaims(answers) {
  const claims = {};
  for (const { criteria } of levels) {
    for (const { id, cues } of criteria) {
      for (const [index, answer] of answers.entries()) {
        const clause = answer.split(/[。！？；;\n]/).find((part) =>
          part.length <= 300 && !/(?:还没|也没|没能|没有(?![读写]*权限)|并未|尚未|从未|未曾|未能|假如|假设|如果|我会|我打算|我计划|准备尝试)/.test(part)
          && cues.every((pattern) => pattern.test(part)));
        if (clause) {
          claims[id] = { answer: index + 1, quote: clause.trim() };
          break;
        }
      }
    }
  }
  return claims;
}

export function makeReport(answers, claims) {
  const verified = new Map();
  for (const { criteria } of levels) {
    for (const { id, text } of criteria) {
      const claim = claims?.[id];
      const quote = typeof claim?.quote === 'string' ? claim.quote.trim() : '';
      if (Number.isInteger(claim?.answer) && claim.answer > 0
          && quote.length >= 8 && quote.length <= 300
          && answers[claim.answer - 1]?.includes(quote)) {
        verified.set(id, { id, text, quote, answer: claim.answer });
      }
    }
  }
  const firstGap = levels.findIndex(({ criteria }) => criteria.some(({ id }) => !verified.has(id)));
  const level = firstGap === -1 ? levels.length : firstGap;
  const current = levels[level - 1];
  const next = levels[level];
  const evidence = current
    ? [...current.criteria, ...(levels[level - 2]?.criteria.slice(0, 1) ?? [])].map(({ id }) => verified.get(id))
    : [...verified.values()].filter(({ id }) => id.startsWith('1'));
  return {
    level,
    name: current?.name ?? '探索阶段',
    summary: current?.summary ?? '本次访谈收集到的证据还不足以确认 L1。',
    evidence,
    next: next ? {
      level: next.level,
      name: next.name,
      missing: next.criteria.filter(({ id }) => !verified.has(id)).map(({ id, text }) => ({ id, text })),
    } : null,
    practice: (next ?? current).practice,
  };
}
