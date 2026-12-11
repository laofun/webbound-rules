// search.js against saved search pages: a list, no hit, later pages (up to 5).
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

// Pages: page 1 of 重生 links _2.._10 and 尾页 _32; read pages 2-5, 50 rows each.
// (Pages 3-5 reuse the page-2 fixture.)
const L = 'https://www.zhswx.com/list/%E9%87%8D%E7%94%9F.html', P = 'https://www.zhswx.com/zhslist/%E9%87%8D%E7%94%9F_';
const paged = async (later) => {
  const urls = [];
  const out = await searchRule(rule, '重生', async (u) => { urls.push(u); return fx(u === L ? 'search_pages.html' : later(u)); });
  return { hits: out, urls };
};
const pages = await paged(() => 'search_pages_2.html');
A(pages.urls.join() === [L, P + '2.html', P + '3.html', P + '4.html', P + '5.html'].join(), 'pages 1-5, got ' + pages.urls);
A(pages.hits.length === 250, '5 pages x 50 rows, got ' + pages.hits.length);
A(JSON.stringify(pages.hits[0]) === JSON.stringify({ title: '重生渔村：从截胡村花阿香开始', author: '白马神', url: 'https://www.zhswx.com/book/65306.html' }), 'page 1 first row ' + JSON.stringify(pages.hits[0]));
A(pages.hits[50].url !== pages.hits[0].url && pages.hits[50].url === pages.hits[100].url, 'page 2 rows follow page 1');
A(await rejects(paged((u) => (u.endsWith('_3.html') ? 'book.html' : 'search_pages_2.html'))), 'a broken later page must throw');

console.log('OK: zhswx.com search');
