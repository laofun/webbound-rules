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

let { hits, fetched } = await run('诡秘之主', 'search.html');
A(fetched.join() === 'https://www.zhswx.com/list/%E8%AF%A1%E7%A7%98%E4%B9%8B%E4%B8%BB.html', 'query in the path, got ' + fetched);
A(JSON.stringify(hits) === JSON.stringify([
  { title: '诡秘之主：瑶光', author: '霖自斜', url: 'https://www.zhswx.com/book/64840.html' },
  { title: '诡秘之主', author: '爱潜水的乌贼', url: 'https://www.zhswx.com/book/55278.html' },
]), 'list: ' + JSON.stringify(hits));

({ hits } = await run('zzqq不存在的书名', 'search_empty.html'));
A(Array.isArray(hits) && hits.length === 0, 'empty (没有找到文章): []');

A(await rejects(run('诡秘之主', 'book.html')), 'wrong page must throw');

console.log('OK: zhswx.com search');
