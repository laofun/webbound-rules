// Download a book's ToC and chapters with a BUILT scriptable or generic rule, from node.
//   node scripts/grab.mjs <book_url> --out DIR [--toc-only] [--idx 1,5,10-20] [--curl]
//   npm run grab -- https://xsw.tw/book/1758250/ --out /tmp/x --idx 149-151
// Search a site whose rule has a search_script (any parser_type):
//   node scripts/grab.mjs --search '<query>' --site xsw.tw [--curl]
// prints one hit per line, closest title first, `title<TAB>author<TAB>book_url`
// (the count goes to stderr).
// Rule = rules/<host>.json (leading www./m. stripped). Writes DIR/toc.json
// ([{i, title, url}], i 1-based) and DIR/NNNN.txt (one paragraph per line).
// Resumable: existing NNNN.txt are skipped; a failed chapter is logged and the
// run goes on, exit 1 at the end. No --idx = every chapter. --curl: fetch through
// curl, for sites Node's fetch can't reach: 403 to Node (ixdzs8.com), or a TLS
// chain Node won't verify (m.xsw.tw: "unable to verify the first certificate").
import '../src/_ctx/dom-env.mjs';
import { createScriptableContext } from '../src/_ctx/scriptable-context.mjs';
import { pickCharset, decode } from './fetch-fixture.mjs';
import { parseHTML } from 'linkedom';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const CHALLENGE = /<title>\s*(Just a moment|Attention Required|Vercel Security Checkpoint|DDoS-Guard)/i;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

export function parseIdx(spec, max) {
  const out = new Set();
  for (const part of spec.split(',')) {
    const [a, b] = part.split('-').map(Number);
    for (let i = a; i <= (b || a); i++) if (i >= 1 && i <= max) out.add(i);
  }
  return [...out].sort((x, y) => x - y);
}

export function htmlToText(html) {
  const marked = html.replace(/<br\s*\/?>|<\/(p|div|h\d)>/gi, '\n');
  const { document } = parseHTML(`<html><body>${marked}</body></html>`);
  return document.body.textContent.split('\n').map(l => l.trim()).filter(Boolean).join('\n');
}

function readRule(host) {
  host = host.replace(/^(www|m)\./, '');
  const file = path.join(root, 'rules', host + '.json');
  if (!existsSync(file)) throw new Error(`no rules/${host}.json — run npm run build`);
  return JSON.parse(readFileSync(file, 'utf8'));
}

function loadRule(url) {
  const rule = readRule(new URL(url).hostname);
  if (rule.parser_type !== 'scriptable' && rule.parser_type !== 'generic')
    throw new Error(`${rule.domain}: only scriptable and generic rules are supported (got ${rule.parser_type})`);
  return rule;
}

// A generic rule as the extension's GenericParser reads it, in the scriptable shape:
// toc_url (falls back to the page itself, like the engine) → every toc.item <a> with
// text and href; the first chapter.content match minus chapter.remove and what the
// engine's sanitizer drops. Paginated generic ToCs are not ported (no rule uses one).
export function genericParser(rule) {
  const { toc, chapter } = rule.selectors;
  if (toc.total_page || toc.next_page || toc.page_url_pattern)
    throw new Error(`${rule.domain}: grab does not follow a paginated generic ToC`);
  return {
    extractToC: async ({ html, url, fetch }) => {
      let doc = parseHTML(html).document;
      const href = toc.toc_url && doc.querySelector(toc.toc_url)?.getAttribute('href');
      if (href) {
        url = new URL(href, url).toString();
        doc = parseHTML(await fetch(url)).document;
      }
      const out = [];
      for (const a of doc.querySelectorAll(toc.item)) {
        const title = a.textContent.trim(), link = a.getAttribute('href');
        if (title && link) out.push({ title, url: new URL(link, url).toString() });
      }
      if (!out.length) throw new Error(`${rule.domain}: toc.item matched no links at ${url}`);
      return out;
    },
    extractChapter: async ({ html, url }) => {
      const doc = parseHTML(html).document;
      // linkedom keeps a <body>-less page (piaotia.com) under <head>; cheerio infers a body.
      const el = doc.querySelector(chapter.content) || (chapter.content === 'body' ? doc.documentElement : null);
      if (!el) throw new Error(`${rule.domain}: chapter.content matched nothing at ${url}`);
      for (const sel of [...(chapter.remove || []), 'script', 'style', 'iframe', 'title', 'meta', 'link'])
        el.querySelectorAll(sel).forEach((n) => n.remove());
      if (!el.textContent.trim()) throw new Error(`${rule.domain}: empty chapter at ${url}`);
      return el.innerHTML;
    },
  };
}

// Closest title first: titles containing the query, then edit distance to it, ties in
// site order. Sites keep their own order (xsw.tw lists 詭秘之主 at row 90 of 91 for
// 诡秘之主; zhswx.com puts 神祇 first for 重生).
// ponytail: "contains" is literal, so a title in the other script (xsw.tw is
// traditional) only ranks by distance; fold simplified/traditional if that bites.
export function rankHits(hits, query) {
  const dist = (a, b) => {
    a = [...a]; b = [...b];
    let prev = b.map((_, j) => j + 1); prev.unshift(0);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[b.length];
  };
  return hits.map((h) => [h.title.includes(query) ? 0 : 1, dist(h.title, query), h])
    .sort((x, y) => x[0] - y[0] || x[1] - y[1]).map((x) => x[2]);
}

// Run a rule's search_script: ctx = the scriptable ctx (html '') + query. Every hit
// needs a title and an absolute url the rule's url_pattern matches.
export async function searchRule(rule, query, fetch) {
  if (!rule.search_script) throw new Error(`${rule.domain}: rule has no search_script`);
  const { search } = new Function('return ' + rule.search_script)();
  const ctx = createScriptableContext({ html: '', url: '', config: rule.config, fetch });
  ctx.query = query;
  const hits = await search(ctx);
  if (!Array.isArray(hits)) throw new Error(`${rule.domain}: search must return an array`);
  const re = rule.url_pattern ? new RegExp(rule.url_pattern) : null;
  for (const h of hits) {
    if (!h?.title || !/^https?:\/\//.test(h.url || '') || (re && !re.test(h.url)))
      throw new Error(`${rule.domain}: bad search hit ${JSON.stringify(h)}`);
  }
  return hits;
}

// Raw request → { status, type, buf: ArrayBuffer }. A network error (no response)
// is tried 3 times: zhswx.com drops about half the TLS connects from some networks.
async function viaFetch(url, init) {
  for (let n = 1; ; n++) {
    try {
      const res = await fetch(url, init);
      return { status: res.status, type: res.headers.get('content-type'), buf: await res.arrayBuffer(), wall: res.headers.get('cf-mitigated') };
    } catch (e) {
      if (n === 3) throw e;
    }
  }
}

async function viaCurl(url, { method = 'GET', headers = {}, body } = {}) {
  const args = ['-sL', '--max-time', '60', '-X', method, '-w', '\n%{http_code} %{content_type}'];
  for (const [k, v] of Object.entries(headers)) args.push('-H', `${k}: ${v}`);
  if (body != null) args.push('--data-binary', String(body));
  const { stdout } = await promisify(execFile)('curl', [...args, url], { encoding: 'buffer', maxBuffer: 64 << 20 });
  const cut = stdout.lastIndexOf(10), tail = stdout.subarray(cut + 1).toString(), sp = tail.indexOf(' ');
  return { status: +tail.slice(0, sp), type: tail.slice(sp + 1), buf: stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + cut) };
}

const makeFetch = (rateMs, referer, get) => async (url, init = {}) => {
  await sleep(rateMs);
  const res = await get(url, { ...init, headers: { 'User-Agent': UA, Referer: referer, ...(init.headers || {}) } });
  const html = decode(res.buf, pickCharset(res.type, res.buf));
  if (res.wall || CHALLENGE.test(html.slice(0, 4000))) throw new Error(`bot challenge at ${url}`);
  if (res.status < 200 || res.status > 299) throw new Error(`HTTP ${res.status} for ${url}`);
  return html;
};

async function main() {
  const args = process.argv.slice(2);
  const opt = (name) => { const i = args.indexOf(name); return i < 0 ? undefined : args[i + 1]; };
  const get = args.includes('--curl') ? viaCurl : viaFetch;
  if (args.includes('--search')) {
    const query = opt('--search'), site = opt('--site');
    if (!query || !site) {
      console.error("usage: node scripts/grab.mjs --search '<query>' --site <domain> [--curl]");
      process.exit(2);
    }
    const rule = readRule(site);
    const hits = await searchRule(rule, query, makeFetch(rule.config?.rate_limit_ms ?? 1000, `https://www.${rule.domain}/`, get));
    for (const h of rankHits(hits, query)) console.log([h.title, h.author || '', h.url].join('\t'));
    console.error(`${hits.length} results for ${query} on ${rule.domain}`);
    return;
  }
  const bookUrl = args[0], out = opt('--out');
  if (!bookUrl || bookUrl.startsWith('--') || !out) {
    console.error('usage: node scripts/grab.mjs <book_url> --out DIR [--toc-only] [--idx 1,5,10-20] [--curl]');
    process.exit(2);
  }
  const rule = loadRule(bookUrl);
  const parser = rule.parser_type === 'generic' ? genericParser(rule) : new Function('return ' + rule.script)();
  const rate = rule.config?.rate_limit_ms ?? 1000;
  mkdirSync(out, { recursive: true });

  const tocFetch = makeFetch(rate, bookUrl, get);
  const toc = (await parser.extractToC(createScriptableContext({ html: await tocFetch(bookUrl), url: bookUrl, config: rule.config, fetch: tocFetch })))
    .map((c, k) => ({ i: k + 1, title: c.title, url: c.url }));
  writeFileSync(path.join(out, 'toc.json'), JSON.stringify(toc, null, 1));
  console.log(`toc: ${toc.length} chapters → ${out}/toc.json (last: ${toc.at(-1)?.title})`);
  if (args.includes('--toc-only')) return;

  const pick = opt('--idx') ? parseIdx(opt('--idx'), toc.length) : toc.map(c => c.i);
  const failed = [];
  for (const i of pick) {
    const file = path.join(out, String(i).padStart(4, '0') + '.txt');
    if (existsSync(file)) continue;
    const { url, title } = toc[i - 1];
    try {
      const f = makeFetch(rate, url, get);
      const body = await parser.extractChapter(createScriptableContext({ html: await f(url), url, config: rule.config, fetch: f }));
      writeFileSync(file, title + '\n' + htmlToText(body) + '\n');
      console.log(`${i} ${title}`);
    } catch (e) {
      console.error(`FAIL ${i} ${title}: ${e.message}`);
      failed.push(i);
    }
  }
  if (failed.length) {
    console.error(`${failed.length} failed: ${failed.join(',')} — rerun the same command to retry`);
    process.exit(1);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();
