#!/usr/bin/env node
// check-parity — сравнивает структуру русского README с английским оригиналом:
// заголовки, код-спаны, числа, версии, ссылки и якоря.
//
// Переводятся слова, но не структура: если в английском есть `--foo`, а в
// русском нет — перевод потерял фрагмент. Отдельно проверяются якоря: при
// переименовании заголовка рвутся глубокие ссылки `файл.md#якорь`.
//
//   node scripts/check-parity.mjs [репозиторий] [--ru FILE] [--en FILE] [--json]
//
// Коды: 0 — структура сошлась, 1 — есть ERROR, 2 — ошибка запуска.
import path from 'node:path';
import fs from 'node:fs';
import {
  readText,
  headings,
  codeSpans,
  linksIn,
  anchorsOf,
  maskFences,
  maskInlineCode,
  diffMultisets,
  createReport,
  parseArgs,
  firstExisting,
} from './lib/ru.mjs';

const args = parseArgs(process.argv.slice(2), { flags: ['json'], values: ['ru', 'en'] });

const repo = path.resolve(args._[0] || process.cwd());
if (!fs.existsSync(repo)) {
  console.error(`нет такого пути: ${repo}`);
  process.exit(2);
}

const pick = (explicit, candidates) => {
  if (explicit && explicit !== true) return path.resolve(repo, explicit);
  const hit = firstExisting(repo, candidates);
  return hit ? path.resolve(hit) : null;
};

const ruPath = pick(args.ru, ['README.ru.md', 'docs/README.ru.md', 'readme.ru.md']);
const enPath = pick(args.en, ['README.en.md', 'README.md', 'docs/README.en.md']);
if (!ruPath || !enPath) {
  console.error(`нужны русский и английский README в ${repo} (README.ru.md и README.en.md)`);
  process.exit(2);
}
for (const p of [ruPath, enPath]) {
  if (!fs.existsSync(p)) {
    console.error(`нет такого файла: ${p}`);
    process.exit(2);
  }
}

const rel = (p) => path.relative(repo, p) || p;
const ru = readText(ruPath);
const en = readText(enPath);
const report = createReport('check-parity');
const summary = [];

// 1. Заголовки: уровни и количество.
const rh = headings(ru);
const eh = headings(en);
const levelCount = (hs) => hs.reduce((acc, h) => acc.set(h.level, (acc.get(h.level) || 0) + 1), new Map());
const rl = levelCount(rh);
const el = levelCount(eh);
const levels = [...new Set([...rl.keys(), ...el.keys()])].sort();
const levelLine = levels.map((l) => `h${l}: ${rl.get(l) || 0}/${el.get(l) || 0}`).join(', ');
if (rh.length !== eh.length) {
  report.error(`заголовков ${rh.length} против ${eh.length} (ru/en) — ${levelLine}`);
} else {
  report.info(`заголовки: ${rh.length} — ${levelLine}`);
}
if (rh.length === eh.length) {
  const mismatched = rh
    .map((h, i) => ({ i, r: h, e: eh[i] }))
    .filter(({ r, e }) => r.level !== e.level);
  for (const { i, r, e } of mismatched.slice(0, 8)) {
    report.warn(`h${r.level} «${r.text}» (строка ${r.line}) стоит на месте h${e.level} «${e.text}»`);
  }
}

// 2. Код-спаны: набор должен совпадать.
const rc = codeSpans(ru).map((c) => c.value);
const ec = codeSpans(en).map((c) => c.value);
const codeDiff = diffMultisets(rc, ec);
if (!codeDiff.onlyA.length && !codeDiff.onlyB.length) {
  report.info(`код-спаны: ${rc.length}, совпадают`);
} else {
  report.warn(
    `код-спаны: ${rc.length} против ${ec.length}; только в ru ${codeDiff.onlyA.length}, только в en ${codeDiff.onlyB.length}`,
  );
  for (const v of codeDiff.onlyA.slice(0, 10)) report.warn(`  · только ru: \`${v}\``);
  for (const v of codeDiff.onlyB.slice(0, 10)) report.warn(`  · только en: \`${v}\``);
}

// 3. Числа в прозе (без код-спанов, блоков кода и номеров пунктов списка).
const numbersOf = (text) => {
  const src = maskInlineCode(maskFences(text)).replace(/^[ \t]*\d+[.)]\s+/gm, '');
  return [...src.matchAll(/(?<![\p{L}\d])\d+(?:[.,]\d+)*(?![\p{L}\d])/gu)].map((m) => m[0]);
};
const rn = numbersOf(ru);
const en_ = numbersOf(en);
const numDiff = diffMultisets(rn, en_);
if (!numDiff.onlyA.length && !numDiff.onlyB.length) {
  report.info(`числа: ${rn.length}, совпадают`);
} else {
  report.warn(`числа: ${rn.length} против ${en_.length}; только в ru ${numDiff.onlyA.length}, только в en ${numDiff.onlyB.length}`);
  const uniq = (arr) => [...new Set(arr)];
  for (const v of uniq(numDiff.onlyA).slice(0, 10)) report.warn(`  · только ru: ${v}`);
  for (const v of uniq(numDiff.onlyB).slice(0, 10)) report.warn(`  · только en: ${v}`);
}

// 4. Версии: расхождение — почти всегда ошибка. IP-адреса не версии.
const versionsOf = (text) => {
  const out = new Set();
  for (const m of text.matchAll(/\bv?\d+\.\d+\.\d+\b/g)) {
    if (/^\d+\.\d+\.\d+\.\d+/.test(text.slice(m.index, m.index + 16))) continue;
    const before = text.slice(Math.max(0, m.index - 16), m.index);
    if (/\d+\.\d+\.$/.test(before)) continue;
    out.add(m[0].replace(/^v/, ''));
  }
  return out;
};
const rv = versionsOf(ru);
const ev = versionsOf(en);
const onlyRu = [...rv].filter((v) => !ev.has(v));
const onlyEn = [...ev].filter((v) => !rv.has(v));
if (onlyRu.length || onlyEn.length) {
  report.error(
    `версии расходятся: только в ru ${onlyRu.join(', ') || '—'}; только в en ${onlyEn.join(', ') || '—'}`,
  );
} else {
  report.info(`версии: ${[...rv].join(', ')}`);
}

// 5. Ссылки: адреса и якоря.
const rl_ = linksIn(ru).filter((l) => !l.image);
const el_ = linksIn(en).filter((l) => !l.image);
const urlOf = (l) => l.target.replace(/#.*/, '');
// Языковой вариант — не расхождение: docs/x.ru.md и docs/x.en.md одно и то же.
const normalizeUrl = (u) =>
  u
    .replace(/(?:^|\/)README\.(?:ru|en|zh-TW)\.md$/i, 'README.md')
    .replace(/\.(?:ru|en|zh-TW)\.md$/i, '.md');
const ruUrls = new Set(rl_.map((l) => normalizeUrl(urlOf(l))));
const enUrls = new Set(el_.map((l) => normalizeUrl(urlOf(l))));
const onlyRuUrl = [...ruUrls].filter((u) => !enUrls.has(u));
const onlyEnUrl = [...enUrls].filter((u) => !ruUrls.has(u));
if (onlyRuUrl.length || onlyEnUrl.length) {
  report.warn(`ссылки: только в ru ${onlyRuUrl.length}, только в en ${onlyEnUrl.length}`);
  for (const u of onlyRuUrl.slice(0, 8)) report.warn(`  · только ru: ${u}`);
  for (const u of onlyEnUrl.slice(0, 8)) report.warn(`  · только en: ${u}`);
} else {
  report.info(`ссылки: ${ruUrls.size} адресов, совпадают`);
}

// 5a. Локальные ссылки: файл существует, якорь в нём есть. Именно этот пункт
// ловит последствия переименования заголовка для глубоких ссылок.
const checkLinks = (file, text, side) => {
  const selfAnchors = anchorsOf(text);
  const dir = path.dirname(file);
  const broken = [];
  const checked = new Set();
  for (const link of linksIn(text)) {
    const target = link.target.trim();
    if (!target || /^https?:/i.test(target) || /^mailto:/i.test(target) || target.startsWith('#')) {
      // якорь внутри файла
      if (target.startsWith('#') && !selfAnchors.has(target.slice(1))) {
        broken.push({ link: target, line: link.line, why: 'нет такого заголовка в этом файле' });
      }
      continue;
    }
    if (checked.has(target)) continue;
    checked.add(target);
    const [filePart, anchor] = target.split('#');
    const targetFile = path.resolve(dir, decodeURI(filePart));
    if (!fs.existsSync(targetFile)) {
      broken.push({ link: target, line: link.line, why: `файла ${rel(targetFile)} нет` });
      continue;
    }
    if (anchor && targetFile.endsWith('.md') && !anchorsOf(readText(targetFile)).has(anchor)) {
      broken.push({ link: target, line: link.line, why: `в ${rel(targetFile)} нет якоря #${anchor}` });
    }
  }
  for (const b of broken) report.error(`${rel(file)}:${b.line} → ${b.link} — ${b.why}`);
  if (!broken.length) report.info(`${side}: локальные ссылки и якоря в порядке (${checked.size} проверено)`);
  return broken.length;
};
checkLinks(ruPath, ru, 'ru');
checkLinks(enPath, en, 'en');

const out = [];
out.push(`репозиторий: ${repo}`);
out.push(`ru: ${rel(ruPath)} — ${ru.length} символов, ${rh.length} заголовков, ${rc.length} код-спанов`);
out.push(`en: ${rel(enPath)} — ${en.length} символов, ${eh.length} заголовков, ${ec.length} код-спанов`);

if (args.json) {
  console.log(
    JSON.stringify(
      {
        repo,
        ru: { file: rel(ruPath), headings: rh.length, codeSpans: rc.length, numbers: rn.length, versions: [...rv] },
        en: { file: rel(enPath), headings: eh.length, codeSpans: ec.length, numbers: en_.length, versions: [...ev] },
        codeDiff,
        numDiff,
        onlyRuUrl,
        onlyEnUrl,
      },
      null,
      2,
    ),
  );
} else {
  console.log(out.join('\n'));
  console.log('');
  console.log(report.text());
}

process.exit(report.hasErrors() ? 1 : 0);
