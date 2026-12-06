import '../_ctx/dom-env.mjs';
import { createScriptableContext } from '../_ctx/scriptable-context.mjs';
import { extractMetadata, htmlToText } from '../_ctx/generic-context.mjs';
import { parseHTML } from 'linkedom';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const A = (c, m) => { if (!c) { console.error('FAIL:', m); process.exit(1); } };
const fx = (name) => readFileSync(path.join(here, 'fixtures', name), 'utf8');

const rule = JSON.parse(readFileSync(path.join(here, 'rule.json'), 'utf8'));
const parser = new Function('return ' + readFileSync(path.join(here, 'parser.js'), 'utf8'))();

const bookUrl = 'http://www.23txxt.com/bqg/122291/';
const chapterUrl = 'http://www.23txxt.com/bqg/122291/46462669.html';

const fetched = [];
const fetch = async (u) => {
  fetched.push(u);
  if (u === bookUrl) return fx('book.html');
  if (u === chapterUrl) return fx('chapter.html');
  if (u === 'http://www.23txxt.com/bqg/122291/46462669_2.html') return fx('chapter_2.html');
  throw new Error('unexpected fetch ' + u);
};
const ctx = (html, url, f = fetch) => createScriptableContext({ html, url, config: rule.config, fetch: f });

// 1. url_pattern: book page only.
const re = new RegExp(rule.url_pattern);
A(re.test(bookUrl) && re.test('http://www.23txxt.com/bqg/122291'), 'url_pattern must match the book page');
A(!re.test(chapterUrl) && !re.test('http://www.23txxt.com/bqg/122291/46462669_2.html'), 'url_pattern must not match a chapter');

// 2. Metadata via the generic selectors (no extractMetadata in parser.js).
const meta = extractMetadata(parseHTML(fx('book.html')).document, rule.selectors);
A(meta.title === '我，枪神！', `title: "${meta.title}"`);
A(meta.author === '如水意', `author must have no 作者 label: "${meta.author}"`);
A(meta.cover === 'http://www.23txxt.com/files/article/image/122/122291/122291s.jpg', `cover: "${meta.cover}"`);
A(meta.status === '连载' && meta.genres === '都市言情', `status/genres: ${meta.status} ${meta.genres}`);
const desc = htmlToText(meta.description);
// The site itself truncates the intro with "…" (div and og:description alike).
A(desc.startsWith('高飞做过很多事都失败了。') && desc.endsWith('杀穿俄…'), `desc: "${desc}"`);

// 3. ToC: the full 正文 list, not the 最新章节 box. 734 entries = 704 chapters + author notes.
const toc = await parser.extractToC(ctx(fx('book.html'), bookUrl));
A(toc.length === 734, `expected 734 entries, got ${toc.length}`);
A(toc[0].title === '第1章 国外讨债' && toc[0].url === chapterUrl, `bad first: ${JSON.stringify(toc[0])}`);
A(toc.at(-1).title === '第704章 威慑力' && toc.at(-1).url === 'http://www.23txxt.com/bqg/122291/51983104.html', `bad last: ${JSON.stringify(toc.at(-1))}`);
A(new Set(toc.map((c) => c.url)).size === toc.length, 'duplicate chapter urls');
A(toc.every((c) => /\/bqg\/122291\/\d+\.html$/.test(c.url)), 'non-chapter link in ToC');
A(fetched.length === 0, 'ToC must not refetch when ctx.html has it');

// A Cloudflare page in ctx.html → refetch; still nothing → throw.
const viaFetch = await parser.extractToC(ctx('<title>Just a moment...</title>', bookUrl));
A(viaFetch.length === 734, 'ToC must refetch the book page when ctx.html is a challenge');
let threw = false;
try { await parser.extractToC(ctx('', bookUrl, async () => '<title>Just a moment...</title>')); } catch { threw = true; }
A(threw, 'extractToC must throw on an empty ToC');

// 4. Chapter: both parts joined, header/本章未完 dropped, only part 2 fetched.
fetched.length = 0;
const body = await parser.extractChapter(ctx(fx('chapter.html'), chapterUrl));
A(body.startsWith('<p>2022年10月20日。</p>\n<p>莫斯科。</p>'), `bad start: ${body.slice(0, 60)}`);
A(body.includes('<p>侯彦国下车了，他朝着两个白人热情的打了个招呼，随后就嘀嘀咕咕的聊了起来。</p>'), 'part 2 text missing');
A(body.endsWith('<p>高飞撒腿就跑，朝着巷子口拼命的跑去。</p>'), `bad end: ${body.slice(-60)}`);
A(!/第\d+\/\d+页|本章未完|国外讨债|<script|<p><\/p>/.test(body), 'header/filler/script leaked');
A(fetched.length === 1 && fetched[0].endsWith('46462669_2.html'), `should fetch only part 2, got ${fetched}`);

// A failed part must throw, not return half a chapter.
threw = false;
try { await parser.extractChapter(ctx(fx('chapter.html'), chapterUrl, async () => '<title>Just a moment...</title>')); } catch { threw = true; }
A(threw, 'extractChapter must throw when a part fails');

console.log('OK: 23txxt.com — og metadata, 734-entry ToC, 2-part chapter joined');
