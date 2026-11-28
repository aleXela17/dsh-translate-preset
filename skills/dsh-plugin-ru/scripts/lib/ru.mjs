// Общие утилиты для проверок русской документации плагинов DSH.
// Зависимостей нет: только node:fs и node:path.
import fs from 'node:fs';
import path from 'node:path';

export function readText(file) {
  let t = fs.readFileSync(file, 'utf8');
  return t.charCodeAt(0) === 0xfeff ? t.slice(1) : t;
}

export function readLines(file) {
  return readText(file).split(/\r?\n/);
}

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'coverage', 'out', '.next', 'vendor']);

// Рекурсивный обход каталога с ограничением глубины и без служебных каталогов.
export function walk(dir, { ext = null, maxDepth = 6 } = {}) {
  const out = [];
  const visit = (d, depth) => {
    let entries;
    try {
      entries = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name.startsWith('.')) continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name) && depth < maxDepth) visit(p, depth + 1);
      } else if (e.isFile() && (!ext || ext.some((x) => e.name.endsWith(x)))) {
        out.push(p);
      }
    }
  };
  visit(dir, 0);
  return out.sort();
}

// ---- Лексемы подписей интерфейса -------------------------------------------

export function normLabel(s) {
  return String(s)
    .replace(/[«»"“”„]/g, '')
    .replace(/[–—−]/g, '-')
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[\s.,:;!?…]+$/u, '')
    .toLowerCase();
}

// ё и е в подписях часто расходятся; сравниваем вторую форму как синоним.
export function normLoose(s) {
  return normLabel(s).replace(/ё/g, 'е');
}

export function splitQuote(fragment) {
  const parts = fragment
    .split(/\s*(?:→|->|·|·|\/)\s*/u)
    .map((p) => p.trim())
    .filter(Boolean);
  return parts.length ? parts : [fragment.trim()];
}

export function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    prev = cur;
  }
  return prev[b.length];
}

export function similarity(a, b) {
  const d = levenshtein(a, b);
  return 1 - d / Math.max(a.length, b.length, 1);
}

// ---- Разбор объектных литералов UI_ru / UI_en -------------------------------

// Возвращает текст литерала объекта, начиная с первой `{` после startIndex.
export function extractObjectLiteral(src, startIndex) {
  const open = src.indexOf('{', startIndex);
  if (open < 0) return null;
  let depth = 0;
  let quote = null;
  for (let i = open; i < src.length; i++) {
    const ch = src[i];
    if (quote) {
      if (ch === '\\') {
        i++;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '/' && src[i + 1] === '/') {
      while (i < src.length && src[i] !== '\n') i++;
      continue;
    }
    if (ch === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      i = end < 0 ? src.length : end + 1;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      continue;
    }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return src.slice(open, i + 1);
    }
  }
  return null;
}

export function flattenStrings(value, prefix = '', out = []) {
  if (typeof value === 'string') {
    out.push(prefix);
    return out;
  }
  if (Array.isArray(value)) {
    value.forEach((v, i) => flattenStrings(v, `${prefix}[${i}]`, out));
    return out;
  }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      flattenStrings(v, prefix ? `${prefix}.${k}` : k, out);
    }
  }
  return out;
}

export function walkStrings(value, visit, prefix = '') {
  if (typeof value === 'string') {
    visit(prefix, value);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((v, i) => walkStrings(v, visit, `${prefix}[${i}]`));
    return;
  }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) walkStrings(v, visit, prefix ? `${prefix}.${k}` : k);
  }
}

// Ищет UI_ru / UI_en (и любые UI_<lang>) в исходниках плагина и в ru-локалях.
export function loadDictionaries(repo) {
  const found = [];
  for (const file of walk(repo, { ext: ['.js', '.cjs', '.mjs'] })) {
    let src;
    try {
      src = readText(file);
    } catch {
      continue;
    }
    const re = /\b(?:var|const|let)\s+(UI_[A-Za-z]{2,5})\s*=\s*\{/g;
    let m;
    while ((m = re.exec(src))) {
      const literal = extractObjectLiteral(src, m.index + m[0].length - 1);
      if (!literal) continue;
      let obj;
      try {
        obj = Function(`"use strict"; return (${literal});`)();
      } catch {
        continue;
      }
      const entries = [];
      walkStrings(obj, (key, value) => entries.push({ key, value }));
      if (entries.length) found.push({ file, name: m[1], entries });
    }
  }
  for (const file of walk(repo, { ext: ['.json'] })) {
    if (!/(?:^|[/\\])(?:ru|ru-RU|ru_RU|ru-ru)\.json$/i.test(file)) continue;
    try {
      const json = JSON.parse(readText(file));
      const entries = [];
      walkStrings(json, (key, value) => entries.push({ key, value }));
      if (entries.length) found.push({ file, name: 'locale/ru', entries });
    } catch {
      /* не наш файл */
    }
  }
  return found;
}

// ---- Markdown ---------------------------------------------------------------

// Заменяет содержимое ``` блоков пробелами, сохраняя длину и переводы строк:
// смещения и номера строк остаются верными.
export function maskFences(text) {
  let fence = null;
  return text
    .split('\n')
    .map((line) => {
      const m = line.match(/^\s{0,3}(```+|~~~+)/);
      if (m) {
        const marker = m[1];
        if (!fence) {
          fence = marker[0].repeat(3);
          return ' '.repeat(line.length);
        }
        if (marker.startsWith(fence[0].repeat(3))) {
          fence = null;
          return ' '.repeat(line.length);
        }
        return ' '.repeat(line.length);
      }
      return fence ? ' '.repeat(line.length) : line;
    })
    .join('\n');
}

export function maskInlineCode(text) {
  return text.replace(/`[^`\n]*`/g, (m) => ' '.repeat(m.length));
}

export function lineStarts(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1);
  return starts;
}

export function lineOf(starts, offset) {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= offset) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
}

export function headings(text) {
  const out = [];
  const src = maskFences(text).split('\n');
  src.forEach((line, idx) => {
    const m = line.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (m) out.push({ level: m[1].length, text: m[2].replace(/`/g, '').trim(), line: idx + 1 });
  });
  return out;
}

// GitHub-слаг заголовка: нижний регистр, пунктуация выброшена, пробелы → '-'.
export function slugify(text) {
  return text
    .trim()
    .toLowerCase()
    .replace(/[`*_~]/g, '')
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/\s+/g, '-');
}

export function anchorsOf(text) {
  const set = new Set();
  const seen = new Map();
  for (const h of headings(text)) {
    const base = slugify(h.text);
    if (!base) continue;
    const n = seen.get(base) || 0;
    seen.set(base, n + 1);
    set.add(n ? `${base}-${n}` : base);
  }
  for (const m of maskFences(text).matchAll(/<a\s+(?:name|id)=["']([^"']+)["']/gi)) set.add(m[1]);
  for (const m of maskFences(text).matchAll(/\{#[^}]*?([\w-]+)\}/g)) set.add(m[1]);
  return set;
}

export function codeSpans(text) {
  const out = [];
  const src = maskFences(text);
  const starts = lineStarts(src);
  for (const m of src.matchAll(/`([^`\n]+)`/g)) {
    out.push({ value: m[1].trim(), line: lineOf(starts, m.index) });
  }
  return out;
}

export function linksIn(text) {
  const src = maskFences(text);
  const starts = lineStarts(src);
  const out = [];
  const re = /(!?)\[([^\]]*)\]\(\s*(<[^>]*>|[^)\s]+)(?:\s+["'][^"']*["'])?\s*\)/g;
  for (const m of src.matchAll(re)) {
    let target = m[3];
    if (target.startsWith('<')) target = target.slice(1, -1);
    out.push({ image: m[1] === '!', label: m[2], target, line: lineOf(starts, m.index) });
  }
  return out;
}

// ---- Сравнение множеств -----------------------------------------------------

export function multiset(items) {
  const map = new Map();
  for (const it of items) map.set(it, (map.get(it) || 0) + 1);
  return map;
}

export function diffMultisets(a, b) {
  const onlyA = [];
  const onlyB = [];
  const countA = multiset(a);
  const countB = multiset(b);
  for (const [k, n] of countA) {
    const d = n - (countB.get(k) || 0);
    for (let i = 0; i < d; i++) onlyA.push(k);
  }
  for (const [k, n] of countB) {
    const d = n - (countA.get(k) || 0);
    for (let i = 0; i < d; i++) onlyB.push(k);
  }
  return { onlyA, onlyB };
}

// ---- Отчёт ------------------------------------------------------------------

export function createReport(title) {
  const lines = [];
  const state = { errors: 0, warnings: 0, notes: 0 };
  return {
    header(text) {
      if (lines.length) lines.push('');
      lines.push(`## ${text}`);
    },
    info(text) {
      lines.push(`  ${text}`);
    },
    error(text) {
      state.errors++;
      lines.push(`ERROR ${text}`);
    },
    warn(text) {
      state.warnings++;
      lines.push(`WARN  ${text}`);
    },
    note(text) {
      state.notes++;
      lines.push(`NOTE  ${text}`);
    },
    hasErrors() {
      return state.errors > 0;
    },
    state,
    text() {
      return [`== ${title} ==`, ...lines].join('\n');
    },
  };
}

export function truncate(items, n) {
  return items.length > n ? [...items.slice(0, n), `… и ещё ${items.length - n}`] : items;
}

// Простой разбор аргументов: позиционный путь репозитория + флаги.
export function parseArgs(argv, { flags = [], values = [] } = {}) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const name = a.slice(2);
      const eq = name.indexOf('=');
      if (eq >= 0) {
        out[name.slice(0, eq)] = name.slice(eq + 1);
      } else if (flags.includes(name)) {
        out[name] = true;
      } else if (values.includes(name)) {
        const v = argv[++i];
        out[name] = name in out ? [].concat(out[name], v) : v;
      } else {
        out[name] = true;
      }
    } else {
      out._.push(a);
    }
  }
  return out;
}

export function firstExisting(dir, candidates) {
  for (const c of candidates) {
    const p = path.join(dir, c);
    if (fs.existsSync(p)) return p;
  }
  return null;
}
