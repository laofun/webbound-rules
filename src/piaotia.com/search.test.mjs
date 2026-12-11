// search.js against saved search pages: a list, no hit, a single hit (302 to the book page).
import { searchRule } from '../../scripts/grab.mjs';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const A = (c, m) => { if (!c) { console.error('FAIL:', m); process.exit(1); } };
const fx = (name) => readFileSync(path.join(here, 'fixtures', name), 'utf8');
const rejects = async (p) => { try { await p; return false; } catch { return true; } };

const rule = { ...JSON.parse(readFileSync(path.join(here, 'rule.json'), 'utf8')), search_script: readFileSync(path.join(here, 'search.js'), 'utf8') };
const S = 'https://www.piaotia.com/modules/article/search.php?searchtype=articlename&searchkey=';
const run = async (query, page) => {
  const fetched = [];
  const hits = await searchRule(rule, query, async (u) => { fetched.push(u); return fx(page); });
  return { hits, fetched };
};

// 1. A result list (page 1 of the grid).
let { hits, fetched } = await run('1984', 'search.html');
A(fetched.join() === S + '1984', 'ascii query sent as is, got ' + fetched);
A(hits.length === 5, 'list: 5 hits, got ' + hits.length);
A(JSON.stringify(hits[0]) === JSON.stringify({ title: '1984：从破产川菜馆开始', author: '轻语江湖', url: 'https://www.piaotia.com/bookinfo/15/15817.html' }), 'list: first hit ' + JSON.stringify(hits[0]));
A(hits[4].title === '轮回1984' && hits[4].author === '海桐', 'list: last hit ' + JSON.stringify(hits[4]));

// 2. One hit: the site 302s to the book page; the query must go out as GBK.
({ hits, fetched } = await run('诡秘之主', 'search_single.html'));
A(fetched.join() === S + '%B9%EE%C3%D8%D6%AE%D6%F7', 'GBK query, got ' + fetched);
A(JSON.stringify(hits) === JSON.stringify([{ title: '诡秘之主', author: '爱潜水的乌贼', url: 'https://www.piaotia.com/bookinfo/9/9459.html' }]), 'single: ' + JSON.stringify(hits));

// 3. No hit: an empty grid is [], not an error.
({ hits, fetched } = await run('重生1984', 'search_empty.html'));
A(fetched.join() === S + '%D6%D8%C9%FA1984', 'mixed GBK/ascii query, got ' + fetched);
A(Array.isArray(hits) && hits.length === 0, 'empty: []');

// 4. Errors throw: a page that is neither a list nor a book page; a char with no GBK code.
A(await rejects(run('1984', 'chapter.html')), 'wrong page must throw');
A(await rejects(run('诡秘😀', 'search.html')), 'non-GBK query must throw');
A((await run('  ', 'search.html')).fetched.length === 0, 'blank query: no fetch');

console.log('OK: piaotia.com search');
