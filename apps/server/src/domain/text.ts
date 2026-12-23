import { MAX_NAME, type QuizConfig, type QuizOption, type QuizQuestion } from '@anson-tree/shared';

const SENSITIVE_WORDS = [
  '傻逼',
  '操你',
  '草泥马',
  '去死',
  '贱人',
  '婊子',
  '王八蛋',
  '滚蛋',
  'fuck',
  'shit',
  'bitch',
  'nigger',
  'porn',
  'casino',
  '赌博网站',
  '代开发票',
  '加微信赚钱',
  '刷单',
  '裸聊',
  '色情',
  '毒品',
  '枪支',
] as const;

function replaceControlChars(raw: string, keepLineBreaks: boolean): string {
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    const isZeroWidth = (code >= 0x200b && code <= 0x200f) || code === 0xfeff;
    const isLineBreak = code === 0x0a || code === 0x0d;
    const isTab = code === 0x09;
    const isControl =
      (code <= 0x1f && (!keepLineBreaks || (!isLineBreak && !isTab))) || code === 0x7f;
    out += isControl || isZeroWidth ? ' ' : raw[i];
  }
  return out;
}

export function stripText(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return replaceControlChars(raw, false).replace(/\s+/g, ' ').trim();
}

export function cleanText(raw: unknown, max: number): string {
  return stripText(raw).slice(0, max);
}

export function cleanLetter(raw: unknown, max: number): string {
  if (typeof raw !== 'string') return '';
  return replaceControlChars(raw.replace(/\r\n?/g, '\n'), true)
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, max);
}

export function hasSensitive(text: string): boolean {
  const lower = text.toLowerCase();
  return SENSITIVE_WORDS.some((word) => lower.includes(word.toLowerCase()));
}

export type AttributionResult =
  | { readonly anonymous: true; readonly name: null }
  | { readonly anonymous: false; readonly name: string }
  | { readonly error: string };

export function parseAttribution(input: {
  anonymous?: boolean | undefined;
  name?: string | undefined;
}): AttributionResult {
  const anonymous = input.anonymous !== false;
  if (anonymous) return { anonymous: true, name: null };
  const name = cleanText(input.name, MAX_NAME);
  if (!name) return { error: '实名的话，请填一下名字。' };
  if (hasSensitive(name)) return { error: '这个名字不太合适，换一个吧。' };
  return { anonymous: false, name };
}

export type QuizValidationResult = { readonly error: string } | QuizConfig;

export function validateQuizPayload(body: unknown): QuizValidationResult {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { error: '题库数据格式不对。' };
  }
  const obj = body as { questions?: unknown; passScore?: unknown };
  const rawQuestions = obj.questions;
  if (!Array.isArray(rawQuestions) || rawQuestions.length < 1 || rawQuestions.length > 20) {
    return { error: '题库需包含 1 到 20 道题。' };
  }

  const usedQIds = new Set<string>();
  const questions: QuizQuestion[] = [];

  for (let i = 0; i < rawQuestions.length; i++) {
    const q = rawQuestions[i];
    if (!q || typeof q !== 'object' || Array.isArray(q)) {
      return { error: `第 ${i + 1} 题格式不对。` };
    }
    const qObj = q as { id?: unknown; text?: unknown; options?: unknown; answer?: unknown };
    const text = stripText(qObj.text);
    if (!text) return { error: `第 ${i + 1} 题的题干不能为空。` };
    if (text.length > 120) return { error: `第 ${i + 1} 题的题干不能超过 120 字。` };

    let qId = (typeof qObj.id === 'string' ? qObj.id : '')
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 40);
    if (!qId || usedQIds.has(qId)) {
      let n = i + 1;
      qId = `q${n}`;
      while (usedQIds.has(qId)) {
        n++;
        qId = `q${n}`;
      }
    }
    usedQIds.add(qId);

    if (!Array.isArray(qObj.options) || qObj.options.length < 2 || qObj.options.length > 6) {
      return { error: `第 ${i + 1} 题需包含 2 到 6 个选项。` };
    }
    const usedOptIds = new Set<string>();
    const options: QuizOption[] = [];
    for (let j = 0; j < qObj.options.length; j++) {
      const o = qObj.options[j];
      if (!o || typeof o !== 'object' || Array.isArray(o)) {
        return { error: `第 ${i + 1} 题第 ${j + 1} 个选项格式不对。` };
      }
      const oObj = o as { id?: unknown; text?: unknown };
      const optText = stripText(oObj.text);
      if (!optText) return { error: `第 ${i + 1} 题第 ${j + 1} 个选项不能为空。` };
      if (optText.length > 60) return { error: `第 ${i + 1} 题第 ${j + 1} 个选项不能超过 60 字。` };
      const rawOptId = (typeof oObj.id === 'string' ? oObj.id : '')
        .replace(/[^a-zA-Z0-9_-]/g, '')
        .slice(0, 32);
      const optId = rawOptId || String.fromCharCode(97 + j);
      if (!optId || usedOptIds.has(optId)) {
        return { error: `第 ${i + 1} 题存在重复的选项标识，请检查。` };
      }
      usedOptIds.add(optId);
      options.push({ id: optId, text: optText });
    }

    const answer = typeof qObj.answer === 'string' ? qObj.answer : '';
    if (!answer || !usedOptIds.has(answer)) {
      return { error: `第 ${i + 1} 题的正确答案必须匹配某个选项。` };
    }
    questions.push({ id: qId, text, options, answer });
  }

  let passScore: number;
  if (obj.passScore === undefined || obj.passScore === null || obj.passScore === '') {
    passScore = Math.ceil(questions.length / 2);
  } else if (
    typeof obj.passScore !== 'number' ||
    !Number.isInteger(obj.passScore) ||
    obj.passScore < 1 ||
    obj.passScore > questions.length
  ) {
    return { error: `及格题数必须是 1 到 ${questions.length} 之间的整数。` };
  } else {
    passScore = obj.passScore;
  }

  return { passScore, questions };
}

export function shuffle<T>(items: readonly T[]): T[] {
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const current = copy[i];
    const swap = copy[j];
    if (current !== undefined && swap !== undefined) {
      copy[i] = swap;
      copy[j] = current;
    }
  }
  return copy;
}
