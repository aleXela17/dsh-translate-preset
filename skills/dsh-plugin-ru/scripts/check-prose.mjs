#!/usr/bin/env node
// check-prose — смотрит русский текст как текст: длина абзацев и предложений,
// кальки с английского, типографика.
//
//   node scripts/check-prose.mjs [репозиторий] [--file FILE]... [--max-chars 600]
//                                [--max-sentence 280] [--json]
//
// Коды: 0 — ошибок нет, 1 — есть ERROR (непарные «…», прямые или немецкие
// кавычки в русском тексте), 2 — ошибка запуска.
import path from 'node:path';
import fs from 'node:fs';
import { readText, createReport, parseArgs, firstExisting } from './lib/ru.mjs';

const args = parseArgs(process.argv.slice(2), {
  flags: ['json'],
  values: ['file', 'max-chars', 'max-sentence'],
});
const repo = path.resolve(args._[0] || process.cwd());
if (!fs.existsSync(repo)) {
  console.error(`нет такого пути: ${repo}`);
  process.exit(2);
}

const fileArgs = args.file === undefined ? null : [].concat(args.file);
const files = fileArgs
  ? fileArgs.map((f) => path.resolve(repo, f))
  : [firstExisting(repo, ['README.ru.md', 'docs/README.ru.md'])].filter(Boolean);
if (!files.length) {
  console.error(`не найден русский README в ${repo} (ожидался README.ru.md, можно указать --file)`);
  process.exit(2);
}

const maxChars = Number(args['max-chars'] || 600);
const maxSentence = Number(args['max-sentence'] || 280);
const rel = (p) => path.relative(repo, p) || p;
const report = createReport('check-prose');

// Кальки и англицизмы: что искать → чем заменить и почему.
const CALQUES = [
  [/(?<![а-яё])явля(?:ется|ются)(?![а-яё])/giu, 'это / —', 'канцелярская связка'],
  [/(?<![а-яё])данн(?:ый|ая|ое|ого|ому|ой)(?![а-яё])/giu, 'этот / такой', 'калька с this'],
  [/(?<![а-яё])осуществля\w*/giu, 'делает / выполняется', 'канцеляризм'],
  [/(?<![а-яё])производит(?:ся|ятся|л)(?![а-яё])/giu, 'делается', 'калька'],
  [/(?<![а-яё])в рамках(?![а-яё])/giu, 'при / в', 'калька с within'],
  [/(?<![а-яё])на сегодняшний день(?![а-яё])/giu, 'сейчас', 'штамп'],
  [/(?<![а-яё])функционал\w*/giu, 'возможности', 'калька'],
  [/(?<![а-яё])опциональн\w*/giu, 'по желанию / необязательный', 'калька с optional'],
  [/(?<![а-яё])дефолтн\w*/giu, 'по умолчанию', 'калька с default'],
  [/(?<![а-яё])релевантн\w*/giu, 'подходящий / уместный', 'калька с relevant'],
  [/(?<![а-яё])юзер\w*/giu, 'пользователь', 'разговорное'],
  [/(?<![а-яё])кастомизир\w*/giu, 'настроить', 'калька'],
  [/(?<![а-яё])депло(?:й|ить|ил|а)\w*/giu, 'развёртывание', 'жаргон'],
  [/(?<![а-яё])рендер\w*/giu, 'отрисовка / нарисовать', 'жаргон'],
  [/(?<![а-яё])аппрув\w*/giu, 'одобрение', 'жаргон'],
  [/(?<![а-яё])фикс(?:ить|ит|им|ать|а)\w*/giu, 'исправить', 'жаргон'],
  [/(?<![а-яё])чека(?:ть|ет|ю|ем|л)\w*/giu, 'проверять', 'жаргон'],
  [/(?<![а-яё])шипп?(?:ить|ит|им|ать)\w*/giu, 'выпускать', 'жаргон'],
  [/(?<![а-яё])эдж-?кейс\w*/giu, 'крайний случай', 'калька'],
  [/(?<![а-яё])фич(?:а|и|у|ей|ами)(?![а-яё])/giu, 'возможность', 'жаргон'],
  [/(?<![а-яё])апдейт\w*/giu, 'обновление', 'калька'],
  [/(?<![а-яё])имплементир\w*/giu, 'реализовать', 'калька'],
  [/(?<![а-яё])перформанс\w*/giu, 'производительность', 'калька'],
  [/(?<![а-яё])спавн(?:ить|ит|а)\w*/giu, 'запускать', 'жаргон'],
  [/(?<![а-яё])маунт(?:ить|ит|а)(?![а-яё])/giu, 'подключить / смонтирован', 'жаргон'],
  [/(?<![а-яё])олд(?:овый|овая|овые)(?![а-яё])/giu, 'старый', 'жаргон'],
];

const TYPO_RULES = [
  [/[ \t]{2,}/g, 'двойной пробел'],
  // Точку не считаем ошибкой, если за ней идёт буква: «по умолчанию .NET».
  [/(?<=[а-яёА-ЯЁ])[ \t]+(?:[,;:!?]|\.(?!\p{L}))/gu, 'пробел перед знаком препинания'],
  [/(?:«[ \t]+|[ \t]+»)/gu, 'пробел внутри кавычек'],
  [/\.\.\./g, 'три точки вместо «…»'],
  [/(?<=\d)-(?=\d)/g, 'дефис вместо тире в диапазоне'],
  [/(?<=\S) -(?= )|(?<= )-(?=\s)/g, 'дефис вместо тире'],
  [/(?<![а-яё])([а-яё]{3,})[ \t]+\1(?![а-яё])/giu, 'повтор слова'],
];

// Убирает код-спаны, картинки, ссылки и HTML: остаётся только русская проза.
// Код и разметка заменяются «·», чтобы на их месте не возникало двойных
// пробелов и «пробелов перед знаком препинания».
function stripMarkup(text) {
  return text
    .replace(/`[^`\n]*`/g, ' · ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' · ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' · ');
}

const sentenceCount = (t) => (t.match(/[.!?…]+(?=\s|$)/gu) || []).length || (t.trim() ? 1 : 0);
const sentencesOf = (t) =>
  t
    .split(/(?<=[.!?…])\s+/u)
    .map((s) => s.trim())
    .filter(Boolean);

const stats = { blocks: 0, longParagraphs: 0, longSentences: 0, calques: 0, typos: 0, straightQuotes: 0, germanQuotes: 0, unbalanced: 0 };
const longParas = [];
const longSents = [];
const calqueHits = [];
const typoHits = new Map();
const straightHits = [];

for (const file of files) {
  const lines = readText(file).split(/\r?\n/);
  const blocks = [];
  let cur = null;
  let fence = null;
  const flush = () => {
    if (cur) blocks.push(cur);
    cur = null;
  };

  lines.forEach((line, idx) => {
    const fm = line.match(/^\s{0,3}(```+|~~~+)/);
    if (fm) {
      const marker = fm[1];
      if (!fence) fence = marker[0].repeat(3);
      else if (marker.startsWith(fence[0].repeat(3))) fence = null;
      flush();
      return;
    }
    if (fence) return;
    if (!line.trim()) return flush();
    if (/^#{1,6}\s/.test(line)) return flush();
    if (/^\s*(?:[-*+]|\d+[.)])\s+/.test(line)) {
      flush();
      blocks.push({ line: idx + 1, text: line.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, ''), kind: 'list' });
      return;
    }
    if (/^\s*\|/.test(line)) {
      flush();
      blocks.push({ line: idx + 1, text: line, kind: 'table' });
      return;
    }
    if (cur) cur.text += ' ' + line.trim();
    else cur = { line: idx + 1, text: line.trim(), kind: 'prose' };
  });
  flush();

  // Кавычки считаем по файлу: одна пара может пересекать границы строк.
  const docText = stripMarkup(lines.join('\n'));
  const open = (docText.match(/«/g) || []).length;
  const close = (docText.match(/»/g) || []).length;
  if (open !== close) {
    stats.unbalanced++;
    report.error(`${rel(file)} — непарные «…»: открыто ${open}, закрыто ${close}`);
  }
  for (const m of docText.matchAll(/"[^"\n]{1,80}"/g)) {
    if (!/[а-яё]/iu.test(m[0])) continue;
    stats.straightQuotes++;
    straightHits.push({ file: rel(file), text: m[0] });
  }
  if (straightHits.length) {
    report.error(
      `${rel(file)} — прямые кавычки в русском тексте: ${straightHits.length}, например ${straightHits
        .slice(0, 3)
        .map((h) => h.text)
        .join('; ')}`,
    );
  }

  const germanHits = [...docText.matchAll(/„[^„“\n]{0,80}“|„|“/g)].map((m) => m[0]);
  if (germanHits.length) {
    stats.germanQuotes += germanHits.length;
    report.error(
      `${rel(file)} — немецкие кавычки „…“ в русском тексте: ${germanHits.length}, например ${germanHits
        .slice(0, 3)
        .join('; ')}; допустим только стиль «…»`,
    );
  }

  for (const block of blocks) {
    const text = stripMarkup(block.text).replace(/\s+/g, ' ').trim();
    if (!text) continue;
    stats.blocks++;
    const at = `${rel(file)}:${block.line}`;
    const chars = text.length;
    const sentences = sentenceCount(text);
    const limit = block.kind === 'list' ? Math.round(maxChars * 1.4) : maxChars;

    if (block.kind !== 'table' && chars > limit) {
      stats.longParagraphs++;
      longParas.push({ at, chars, sentences, preview: text.slice(0, 72) });
    }
    if (block.kind !== 'table') {
      for (const s of sentencesOf(text)) {
        if (s.length > maxSentence) {
          stats.longSentences++;
          longSents.push({ at, chars: s.length, preview: s.slice(0, 72) });
          break;
        }
      }
    }

    for (const [re, replacement, why] of CALQUES) {
      const hits = [...text.matchAll(re)];
      if (!hits.length) continue;
      stats.calques += hits.length;
      calqueHits.push({ at, found: hits[0][0], replacement, why, count: hits.length });
    }

    for (const [re, why] of TYPO_RULES) {
      const hits = [...text.matchAll(re)];
      if (!hits.length) continue;
      stats.typos += hits.length;
      const entry = typoHits.get(why) || { rule: why, count: 0, lines: [] };
      entry.count += hits.length;
      if (entry.lines.length < 12) entry.lines.push(at);
      typoHits.set(why, entry);
    }

    // Слово из кириллицы и латиницы сразу — почти всегда опечатка.
    for (const m of text.matchAll(/(?<![а-яёa-z])(?=[\p{L}]*[а-яё])(?=[\p{L}]*[a-z])[а-яёa-z]{3,}(?![а-яёa-z])/giu)) {
      const entry = typoHits.get('слово смешивает кириллицу и латиницу') || {
        rule: 'слово смешивает кириллицу и латиницу',
        count: 0,
        lines: [],
        examples: [],
      };
      entry.count++;
      if (entry.lines.length < 12) entry.lines.push(`${at} «${m[0]}»`);
      typoHits.set('слово смешивает кириллицу и латиницу', entry);
      stats.typos++;
    }
  }
}

longParas.sort((a, b) => b.chars - a.chars);
longSents.sort((a, b) => b.chars - a.chars);
const typoEntries = [...typoHits.values()].sort((a, b) => b.count - a.count);

const summary = [
  `файлы: ${files.map((f) => rel(f)).join(', ')}`,
  `абзацев и пунктов: ${stats.blocks}`,
  `длиннее ${maxChars} символов: абзацев ${stats.longParagraphs}, предложений длиннее ${maxSentence}: ${stats.longSentences}`,
  `калек: ${stats.calques}`,
  `типографика: ${stats.typos} замечаний${typoEntries.length ? ` (${typoEntries.map((e) => `${e.rule} — ${e.count}`).join('; ')})` : ''}`,
  `прямых кавычек: ${stats.straightQuotes}`,
  `немецких кавычек: ${stats.germanQuotes}`,
];

const detail = [];
if (longParas.length) {
  detail.push('', `## длинные абзацы (${longParas.length})`);
  for (const p of longParas.slice(0, 6)) detail.push(`  ${p.at} — ${p.chars} симв., ${p.sentences} предл.: «${p.preview}…»`);
  if (longParas.length > 6) detail.push(`  … и ещё ${longParas.length - 6}`);
}
if (longSents.length) {
  detail.push('', `## длинные предложения (${longSents.length})`);
  for (const s of longSents.slice(0, 8)) detail.push(`  ${s.at} — ${s.chars} симв.: «${s.preview}…»`);
  if (longSents.length > 8) detail.push(`  … и ещё ${longSents.length - 8}`);
}
if (calqueHits.length) {
  detail.push('', `## кальки (${stats.calques})`);
  for (const c of calqueHits.slice(0, 15)) {
    detail.push(`  ${c.at} — «${c.found}» → ${c.replacement} (${c.why})${c.count > 1 ? `, ещё ${c.count - 1}` : ''}`);
  }
  if (calqueHits.length > 15) detail.push(`  … и ещё ${calqueHits.length - 15}`);
}
if (typoEntries.length) {
  detail.push('', `## типографика (${stats.typos})`);
  for (const e of typoEntries) {
    detail.push(`  ${e.rule}: ${e.count} — ${e.lines.join(', ')}${e.count > e.lines.length ? ', …' : ''}`);
  }
}

for (const line of detail) report.info(line.replace(/^\s{2}/, ''));

if (args.json) {
  console.log(
    JSON.stringify({ files: files.map(rel), stats, longParas, longSents, calques: calqueHits, typography: typoEntries }, null, 2),
  );
} else {
  console.log(summary.join('\n'));
  console.log('');
  console.log(report.text());
}

process.exit(report.hasErrors() ? 1 : 0);
