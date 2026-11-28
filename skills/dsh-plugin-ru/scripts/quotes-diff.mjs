#!/usr/bin/env node
// quotes-diff — что случилось с цитатами «…» между двумя версиями README.
//
// Мейнтейнеру нужен список переименованных подписей: «скелет не менялся» —
// неверная формулировка, если поменялся текст пятнадцати заголовков. Этот
// скрипт даёт готовый блок для описания PR.
//
//   node scripts/quotes-diff.mjs [репозиторий] --since <git-ревизия|файл>
//                                [--readme README.ru.md] [--json]
//
// Примеры:
//   node scripts/quotes-diff.mjs . --since v1.27.2
//   node scripts/quotes-diff.mjs . --since old-README.ru.md
//
// Коды: 0 — всегда (это отчёт, а не проверка), 2 — ошибка запуска.
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { readText, parseArgs } from './lib/ru.mjs';

const args = parseArgs(process.argv.slice(2), { flags: ['json'], values: ['since', 'readme'] });
const repo = path.resolve(args._[0] || process.cwd());
if (!fs.existsSync(repo)) {
  console.error(`нет такого пути: ${repo}`);
  process.exit(2);
}
if (!args.since || args.since === true) {
  console.error('нужен --since <git-ревизия|файл>');
  process.exit(2);
}

const readmeRel = args.readme && args.readme !== true ? args.readme : 'README.ru.md';
const readmePath = path.resolve(repo, readmeRel);
if (!fs.existsSync(readmePath)) {
  console.error(`нет такого файла: ${readmePath}`);
  process.exit(2);
}

const quotesOf = (text) => {
  const out = [];
  text.split(/\r?\n/).forEach((line, i) => {
    for (const m of line.matchAll(/«([^»]{1,200})»/g)) out.push({ line: i + 1, text: m[1].trim() });
  });
  return out;
};

// Читает файл в ревизии. stdout пишем в файл, а не в канал: в ограниченной
// песочнице пайпы недоступны, а обычный файл — можно.
function readFromGit(rev, rel) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'quotes-diff-'));
  const out = path.join(dir, 'old.txt');
  const errPath = path.join(dir, 'err.txt');
  const fd = fs.openSync(out, 'w');
  const errFd = fs.openSync(errPath, 'w');
  let failure = null;
  try {
    // stdout и stderr — в файлы: каналы (pipe) в ограниченной песочнице недоступны.
    execFileSync('git', ['-C', repo, 'show', `${rev}:${rel}`], { stdio: ['ignore', fd, errFd] });
  } catch (err) {
    failure = err;
  }
  fs.closeSync(fd);
  fs.closeSync(errFd);
  const text = readText(out);
  const errText = readText(errPath).trim();
  fs.rmSync(dir, { recursive: true, force: true });
  if (failure) throw new Error(errText || failure.message);
  if (!text.trim()) throw new Error(errText || 'git вернул пустой файл');
  return text;
}

const norm = (s) =>
  s
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
const words = (s) => new Set(norm(s).split(' ').filter((w) => w.length > 1));
function dice(a, b) {
  const A = words(a);
  const B = words(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  return (2 * inter) / (A.size + B.size);
}

const source = args.since;
let oldText;
if (fs.existsSync(path.resolve(repo, source))) {
  oldText = readText(path.resolve(repo, source));
} else {
  try {
    oldText = readFromGit(source, readmeRel);
  } catch (err) {
    console.error(`не удалось прочитать ${readmeRel} из ревизии ${source}: ${err.message}`);
    console.error(`выгрузите файл вручную и передайте его как --since: git show ${source}:${readmeRel} > old.md`);
    process.exit(2);
  }
}

const oldQuotes = quotesOf(oldText);
const newQuotes = quotesOf(readText(readmePath));
const oldSet = new Set(oldQuotes.map((q) => q.text));
const newSet = new Set(newQuotes.map((q) => q.text));

const removed = [...oldSet].filter((q) => !newSet.has(q));
const added = [...newSet].filter((q) => !oldSet.has(q));

// Пары «было → стало»: переименование подписи сохраняет часть слов или хотя бы
// смысловой каркас. Пару принимаем, только если она лучшая с обеих сторон.
const forward = new Map();
for (const r of removed) {
  let best = null;
  for (const a of added) {
    const score = dice(r, a);
    if (!best || score > best.score) best = { a, score };
  }
  forward.set(r, best);
}
const backward = new Map();
for (const a of added) {
  let best = null;
  for (const r of removed) {
    const score = dice(r, a);
    if (!best || score > best.score) best = { r, score };
  }
  backward.set(a, best);
}

const renamed = [];
const restRemoved = [];
for (const r of removed) {
  const fwd = forward.get(r);
  const back = fwd ? backward.get(fwd.a) : null;
  if (fwd && back && back.r === r && fwd.score >= 0.3) renamed.push({ from: r, to: fwd.a, score: fwd.score });
  else restRemoved.push(r);
}
const usedTargets = new Set(renamed.map((r) => r.to));
const restAdded = added.filter((a) => !usedTargets.has(a));

const out = [];
out.push(`README: ${readmeRel}`);
out.push(`было: ${source} — цитат ${oldQuotes.length}, стало: ${newQuotes.length}`);
out.push(`переименовано ${renamed.length}, добавлено ${restAdded.length}, убрано ${restRemoved.length}`);

const newLine = new Map();
for (const q of newQuotes) if (!newLine.has(q.text)) newLine.set(q.text, q.line);
const at = (text) => (newLine.has(text) ? ` (строка ${newLine.get(text)})` : '');

if (!args.json) {
  out.push('');
  out.push('для описания PR — блок «Изменённые подписи»:');
  if (!renamed.length && !restRemoved.length && !restAdded.length) {
    out.push('- цитаты «…» не менялись');
  }
  for (const r of renamed) out.push(`- «${r.from}» → «${r.to}»${at(r.to)}`);
  for (const a of restAdded) out.push(`- добавлено: «${a}»${at(a)}`);
  for (const r of restRemoved) out.push(`- убрано: «${r}»`);
  if (renamed.length || restRemoved.length) {
    out.push('');
    out.push('проверьте, не ссылается ли кто-то снаружи на прежние формулировки:');
    out.push('- переименование подписи меняет текст, даже если структура разделов прежняя;');
    out.push('- если заголовки разделов переименованы, внешние глубокие ссылки ломаются — перечислите их.');
  }
  console.log(out.join('\n'));
} else {
  console.log(JSON.stringify({ readme: readmeRel, since: source, renamed: renamed.map((r) => ({ from: r.from, to: r.to, score: r.score })), added: restAdded, removed: restRemoved }, null, 2));
}
