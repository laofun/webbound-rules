// grab.mjs helpers: --idx ranges, chapter HTML → lines, generic rules, search ranking.
import { parseIdx, htmlToText, genericParser, rankHits } from '../../scripts/grab.mjs';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const A = (c, m) => { if (!c) { console.error('FAIL:', m); process.exit(1); } };
const rejects = async (p) => { try { await p; return false; } catch { return true; } };
const src = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const fx = (domain, name) => readFileSync(path.join(src, domain, 'fixtures', name), 'utf8');
const rule = (domain) => JSON.parse(readFileSync(path.join(src, domain, 'rule.json'), 'utf8'));

A(parseIdx('3,1-2,2,9', 5).join() === '1,2,3', 'ranges, dedupe, sort, clamp to the ToC');
A(htmlToText('<p>甲 &amp; 乙</p><p> </p>丙<br/>丁<br>') === '甲 & 乙\n丙\n丁', 'p/br split, entities, blanks dropped');

// Generic rules: toc_url → toc.item on that page; chapter.content minus chapter.remove.
for (const [domain, book, tocUrl, n, first, last, start, end] of [
  ['piaotia.com', 'https://www.piaotia.com/bookinfo/15/15702.html', 'https://www.piaotia.com/html/15/15702/index.html', 852,
    { title: '第1章 归零', url: 'https://www.piaotia.com/html/15/15702/11425412.html' }, '848、阉党细作', '洛城，秋。', '犹如黑色火焰般在地面不停摇曳、跳动。'],
  ['zhswx.com', 'https://www.zhswx.com/book/67504.html', 'https://www.zhswx.com/chapter/67504.html', 699,
    { title: '第1章 重生1984', url: 'https://www.zhswx.com/read/67504_26617005.html' }, '第697章 耶！黄尚驾到啊！（1.4w加更求月票！）', '“听说周砚那小子早上救的姑娘', '三天后要交店租，先把房租赚到再说。'],
]) {
  const p = genericParser(rule(domain));
  const fetched = [];
  const toc = await p.extractToC({ html: fx(domain, 'book.html'), url: book, fetch: async (u) => { fetched.push(u); return fx(domain, 'toc.html'); } });
  A(fetched.join() === tocUrl, `${domain}: toc_url followed, got ${fetched}`);
  A(toc.length === n, `${domain}: ${n} chapters, got ${toc.length}`);
  A(JSON.stringify(toc[0]) === JSON.stringify(first) && toc.at(-1).title === last, `${domain}: first/last ${JSON.stringify([toc[0], toc.at(-1)])}`);
  // The ToC page itself works too (toc_url matches nothing there: the engine falls back).
  A((await p.extractToC({ html: fx(domain, 'toc.html'), url: tocUrl, fetch: async () => { throw new Error('no fetch'); } })).length === n, `${domain}: ToC page as start URL`);
  const lines = htmlToText(await p.extractChapter({ html: fx(domain, 'chapter.html'), url: first.url })).split('\n');
  // piaotia's text ends with a stray "()" line: that is the site's text.
  A(lines.some((l) => l.startsWith(start)) && lines.slice(-2).some((l) => l.includes(end)), `${domain}: chapter text ${lines[0]} … ${lines.at(-1)}`);
  for (const junk of ['上一章', '返回目录', 'function', '最新章节']) A(!lines.join('').includes(junk), `${domain}: chapter has "${junk}"`);
}
const zh = genericParser(rule('zhswx.com'));
A(await rejects(zh.extractChapter({ html: fx('piaotia.com', 'chapter.html'), url: 'x' })), 'no chapter.content → throw');
A(await rejects(zh.extractToC({ html: '<p>404</p>', url: 'https://www.zhswx.com/book/1.html', fetch: async () => '' })), 'no ToC links → throw');
let threw = false;
try { genericParser({ domain: 'a.com', selectors: { toc: { item: 'a', next_page: '.next' }, chapter: { content: 'p' } } }); } catch { threw = true; }
A(threw, 'paginated generic ToC → throw');

// Search ranking: titles containing the query, then edit distance, ties in site order.
const titles = (q, list) => rankHits(list.map((title) => ({ title })), q).map((h) => h.title).join();
A(titles('诡秘之主', ['詭異國度', '詭秘之主之時天使', '詭秘之主', '诡秘']) === '詭秘之主,诡秘,詭異國度,詭秘之主之時天使', 'closest title first');
A(titles('1984', ['生于1984', '轮回1984', '1984']) === '1984,生于1984,轮回1984', 'exact first, ties keep order');
A(titles('重生', ['神祇', '重生特烦恼', '重生']) === '重生,重生特烦恼,神祇', 'containing the query beats a short unrelated title');

console.log('OK: grab parses --idx and chapter text, reads generic rules, ranks search hits');
