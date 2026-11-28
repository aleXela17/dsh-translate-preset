#!/usr/bin/env node
// check-labels — сверяет цитаты «…» в русском README со словарём подписей
// интерфейса плагина (UI_ru).
//
// Смысл: подпись переименовали в интерфейсе — цитата в README осталась старой;
// или строку перевели не до конца — в русском тексте английское слово.
//
//   node scripts/check-labels.mjs [репозиторий] [--readme FILE]... [--dict FILE]
//                                 [--strict] [--list-prose] [--list-part] [--json]
//
// Режимы:
//   обычный   — ERROR только на английскую подпись и на почти-совпадение;
//               неизвестные цитаты в окружении элемента — WARN (может быть проза);
//   --strict  — каждая цитата обязана существовать в словаре: ERROR иначе.
//               Годится для текста, где подписи берут в «…», а прозу — в „…“.
//
// Коды: 0 — ошибок нет, 1 — есть ERROR, 2 — ошибка запуска.
import path from 'node:path';
import fs from 'node:fs';
import {
  readText,
  loadDictionaries,
  normLabel,
  normLoose,
  splitQuote,
  createReport,
  parseArgs,
  firstExisting,
} from './lib/ru.mjs';

const args = parseArgs(process.argv.slice(2), {
  flags: ['json', 'strict', 'list-prose', 'list-part'],
  values: ['readme', 'dict'],
});

const repo = path.resolve(args._[0] || process.cwd());
if (!fs.existsSync(repo)) {
  console.error(`нет такого пути: ${repo}`);
  process.exit(2);
}

const readmeArgs = args.readme === undefined ? null : [].concat(args.readme);
const readmePaths = readmeArgs
  ? readmeArgs.map((p) => path.resolve(repo, p))
  : [firstExisting(repo, ['README.ru.md', 'readme.ru.md', 'docs/README.ru.md'])].filter(Boolean);
if (!readmePaths.length) {
  console.error(`не найден русский README в ${repo} (ожидался README.ru.md)`);
  process.exit(2);
}
for (const p of readmePaths) {
  if (!fs.existsSync(p)) {
    console.error(`нет такого файла: ${p}`);
    process.exit(2);
  }
}

const dicts = loadDictionaries(repo).filter((d) => d.name.startsWith('UI_'));
if (!dicts.length) {
  console.error(`в ${repo} не найден объект UI_ru — нечего сверять`);
  process.exit(2);
}

const explicitDict =
  args.dict && args.dict !== true ? dicts.find((d) => path.resolve(repo, args.dict) === path.resolve(d.file)) : null;
const target = explicitDict || dicts.find((d) => d.name === 'UI_ru') || dicts[0];
const reference = dicts.find((d) => d.name === 'UI_en') || dicts.find((d) => d !== target && d.name !== 'UI_ru') || null;

const tokenize = (s) => normLoose(s).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1);
const wordsOf = (s) => new Set(tokenize(s));

const targetIndex = target.entries.map((e) => ({
  key: e.key,
  value: e.value,
  norm: normLoose(e.value),
  words: wordsOf(e.value),
}));
const byLength = [...targetIndex].sort((a, b) => a.value.length - b.value.length);
const refIndex = reference
  ? reference.entries.map((e) => ({ key: e.key, value: e.value, norm: normLoose(e.value) }))
  : [];

const rel = (p) => path.relative(repo, p) || p;
const report = createReport('check-labels');
const strict = Boolean(args.strict);

// Слова и обороты, рядом с которыми цитата почти наверняка подпись элемента.
const CONTROL_CONTEXT =
  /(кнопк|переключател|тумблер|пункт|подпис|вкладк|меню|пол[ея]\b|строк|список|режим|вариант|значени|опци|настройк|селектор|чекбокс|ссылк|плашк|бейдж|иконк|заголовк)/iu;

function nearest(part) {
  const words = wordsOf(part);
  let best = null;
  for (const entry of targetIndex) {
    let shared = 0;
    for (const w of words) if (entry.words.has(w)) shared++;
    if (!shared) continue;
    const dice = (2 * shared) / (words.size + entry.words.size);
    if (!best || shared > best.shared || (shared === best.shared && dice > best.dice)) {
      best = { shared, dice, entry };
    }
  }
  return best;
}

function contextOf(line, fragment) {
  const trimmed = line.trim();
  const inTable = /^\|/.test(trimmed);
  let tableCell = false;
  if (inTable) {
    const cells = trimmed.replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
    tableCell = cells.some((c) => c === `«${fragment}»` || c === fragment);
  }
  const hasArrow = /(?:→|->|·)/u.test(fragment);
  const pos = line.indexOf(`«${fragment}»`);
  const before = pos >= 0 ? line.slice(Math.max(0, pos - 60), pos) : '';
  const after = pos >= 0 ? line.slice(pos + fragment.length + 2, pos + fragment.length + 42) : '';
  const nearControl = CONTROL_CONTEXT.test(before) || CONTROL_CONTEXT.test(after);
  const reasons = [];
  if (tableCell) reasons.push('ячейка таблицы');
  if (hasArrow) reasons.push('путь «A → B»');
  if (nearControl) reasons.push('рядом назван элемент');
  return { labelLike: reasons.length > 0, reasons };
}

function verdict(part) {
  const norm = normLoose(part);
  if (!norm) return { state: 'empty' };
  const exact = targetIndex.find((e) => e.norm === norm);
  if (exact) return { state: normLabel(exact.value) === normLabel(part) ? 'ok' : 'case', entry: exact };
  const en = refIndex.find((e) => e.norm === norm);
  if (en) return { state: 'untranslated', entry: en };
  const partial = byLength.find((e) => e.norm.length >= 4 && norm.length >= 4 && e.norm.includes(norm));
  if (partial) return { state: 'part', entry: partial };
  const composite = byLength.find((e) => e.norm.length >= 6 && norm.includes(e.norm));
  if (composite) return { state: 'composite', entry: composite };
  return { state: 'unknown', best: nearest(part) };
}

const stats = {
  quotes: 0,
  labelLike: 0,
  prose: 0,
  reasons: { table: 0, arrow: 0, control: 0 },
  ok: 0,
  case: 0,
  part: 0,
  unknown: 0,
  near: 0,
  untranslated: 0,
  errors: 0,
};
const partNotes = [];
const proseQuotes = [];
const fileStats = [];

for (const readmePath of readmePaths) {
  const lines = readText(readmePath).split(/\r?\n/);
  let count = 0;

  lines.forEach((line, idx) => {
    for (const m of line.matchAll(/«([^»]{1,200})»/g)) {
      stats.quotes++;
      count++;
      const fragment = m[1].trim();
      const at = `${rel(readmePath)}:${idx + 1}`;
      const ctx = contextOf(line, fragment);
      const parts = splitQuote(fragment);
      const exactHit = parts.length === 1 && verdict(parts[0]).state === 'ok';
      const labelLike = ctx.labelLike || exactHit;

      if (labelLike) {
        stats.labelLike++;
        if (ctx.reasons.includes('ячейка таблицы')) stats.reasons.table++;
        if (ctx.reasons.includes('путь «A → B»')) stats.reasons.arrow++;
        if (ctx.reasons.includes('рядом назван элемент')) stats.reasons.control++;
      } else {
        stats.prose++;
        proseQuotes.push({ at, fragment });
      }

      for (const part of parts) {
        const v = verdict(part);
        if (v.state === 'ok') {
          stats.ok++;
        } else if (v.state === 'case') {
          stats.case++;
          report.warn(`${at} «${fragment}» — регистр, ё или тире расходятся с подписью ${v.entry.key} «${v.entry.value}»`);
        } else if (v.state === 'part' || v.state === 'composite') {
          stats.part++;
          if (labelLike) {
            partNotes.push(`${at} «${part}» — часть подписи ${v.entry.key} «${v.entry.value}»`);
          }
        } else if (v.state === 'untranslated') {
          stats.untranslated++;
          report.error(
            `${at} «${part}» — английская подпись ${reference.name}.${v.entry.key}; в ${target.name} у неё есть русская строка`,
          );
        } else if (v.state === 'unknown') {
          const best = v.best;
          const nearMiss = best && best.dice >= 0.75;
          const hint = best && best.dice >= 0.35 ? `; ближайшая ${best.entry.key} «${best.entry.value}» (${best.dice.toFixed(2)})` : '';
          const why = ctx.reasons.length ? ` [${ctx.reasons.join(', ')}]` : '';
          if (nearMiss) {
            stats.near++;
            report.error(`${at} «${part}» — подпись почти совпала, но текст другой${why}${hint}`);
          } else if (strict) {
            stats.unknown++;
            report.error(`${at} «${part}» — такой подписи нет в ${target.name}${why}${hint}`);
          } else if (labelLike) {
            stats.unknown++;
            report.warn(`${at} «${part}» — подписи нет в ${target.name}${why}${hint}; проза это или устаревшая подпись — решает человек`);
          }
        }
      }
    }
  });

  fileStats.push({ file: rel(readmePath), quotes: count });
}

// Короткие подписи, которых README не упоминает вовсе: обычно это новые
// строки, до которых перевод ещё не дошёл.
const haystack = readmePaths.map((p) => normLoose(readText(p))).join('\n');
const unused = [...new Set(target.entries.map((e) => e.value))]
  .filter((v) => v.length >= 6 && v.length <= 40 && !/[.!?…]$/u.test(v))
  .filter((v) => !/^[\s(]|[\s)]$/.test(v))
  .filter((v) => !haystack.includes(normLoose(v)))
  .sort((a, b) => a.localeCompare(b, 'ru'));

const out = [];
out.push(`репозиторий: ${repo}`);
out.push(`README: ${fileStats.map((f) => `${f.file} (${f.quotes} цитат)`).join(', ')}`);
out.push(`словарь: ${rel(target.file)} ${target.name} — ${target.entries.length} подписей`);
if (reference) out.push(`английский для сверки: ${reference.name} — ${reference.entries.length} строк`);
out.push(
  `цитаты: как подписи интерфейса — ${stats.labelLike} ` +
    `(таблица ${stats.reasons.table}, путь ${stats.reasons.arrow}, рядом с элементом ${stats.reasons.control}); проза — ${stats.prose}`,
);
out.push(
  `итог: совпало ${stats.ok}, регистр/тире ${stats.case}, часть подписи ${stats.part}, ` +
    `неизвестных ${stats.unknown}, почти совпало ${stats.near}, английских ${stats.untranslated}`,
);
if (unused.length) {
  out.push('');
  out.push(`короткие подписи ${target.name}, не упомянутые в README: ${unused.length}`);
  out.push(...unused.slice(0, 12).map((v) => `  · «${v}»`));
  if (unused.length > 12) out.push(`  … и ещё ${unused.length - 12}`);
}
if (args['list-part'] && partNotes.length) {
  out.push('');
  out.push(`частичные цитаты (${partNotes.length}):`);
  out.push(...partNotes.slice(0, 30).map((n) => `  · ${n}`));
  if (partNotes.length > 30) out.push(`  … и ещё ${partNotes.length - 30}`);
}
if (args['list-prose'] && proseQuotes.length) {
  out.push('');
  out.push(`цитаты, принятые за прозу (${proseQuotes.length}):`);
  out.push(...proseQuotes.slice(0, 40).map((q) => `  · ${q.at} «${q.fragment}»`));
  if (proseQuotes.length > 40) out.push(`  … и ещё ${proseQuotes.length - 40}`);
}

if (args.json) {
  console.log(JSON.stringify({ repo, files: fileStats, stats, unused, partNotes, proseQuotes }, null, 2));
} else {
  console.log(out.join('\n'));
  console.log('');
  console.log(report.text());
}

process.exit(report.hasErrors() ? 1 : 0);
