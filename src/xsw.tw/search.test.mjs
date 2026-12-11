// search.js against saved search pages: a list and no hit.
import { searchRule } from '../../scripts/grab.mjs';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const A = (c, m) => { if (!c) { console.error('FAIL:', m); process.exit(1); } };
const fx = (name) => readFileSync(path.join(here, 'fixtures', name), 'utf8');
const rejects = async (p) => { try { await p; return false; } catch { return true; } };

const rule = { ...JSON.parse(readFileSync(path.join(here, 'rule.json'), 'utf8')), search_script: readFileSync(path.join(here, 'search.js'), 'utf8') };
const run = async (query, page) => {
  const fetched = [];
  const hits = await searchRule(rule, query, async (u) => { fetched.push(u); return fx(page); });
  return { hits, fetched };
};

let { hits, fetched } = await run('重生1984', 'search.html');
A(fetched.join() === 'https://www.xsw.tw/modules/article/search.php?searchkey=%E9%87%8D%E7%94%9F1984', 'UTF-8 GET query, got ' + fetched);
A(hits.length === 16, 'list: 16 hits, got ' + hits.length);
A(JSON.stringify(hits[0]) === JSON.stringify({ title: '重生1984：從還錢開始', author: '土撥鼠木木', url: 'https://www.xsw.tw/book/1600784.html' }), 'list: first hit ' + JSON.stringify(hits[0]));

({ hits } = await run('zzqq不存在的書名', 'search_empty.html'));
A(Array.isArray(hits) && hits.length === 0, 'empty: []');

A(await rejects(run('重生1984', 'chapter.html')), 'wrong page must throw');

console.log('OK: xsw.tw search');
