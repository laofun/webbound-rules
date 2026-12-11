({
  // Book-name search, page 1 only (30 rows): the site ignores &page=N and always
  // serves page 1 (GET or POST, with or without its cookie). It wants the query in GBK.
  // A single hit 302s (to http://) straight to that book's /bookinfo/ page;
  // ctx.fetch returns no final URL, so the URL is rebuilt from the page's
  // 查看全部章节 link /html/<a>/<b>/index.html (its other /bookinfo/ links are other books).
  search: async ({ query, fetch, utils }) => {
    const q = String(query || '').trim();
    if (!q) return [];
    // GBK percent-encoding: invert TextDecoder('gbk') over the double-byte range.
    const gbk = new Map();
    const dec = new TextDecoder('gbk');
    for (let a = 0x81; a <= 0xfe; a++) {
      for (let b = 0x40; b <= 0xfe; b++) {
        if (b === 0x7f) continue;
        const ch = dec.decode(new Uint8Array([a, b]));
        if (ch.length === 1 && !gbk.has(ch)) gbk.set(ch, '%' + a.toString(16).toUpperCase() + '%' + b.toString(16).toUpperCase());
      }
    }
    const key = Array.from(q, (ch) => {
      if (ch.charCodeAt(0) < 0x80) return encodeURIComponent(ch);
      if (!gbk.has(ch)) throw new Error('piaotia.com: "' + ch + '" has no GBK code');
      return gbk.get(ch);
    }).join('');

    const url = 'https://www.piaotia.com/modules/article/search.php?searchtype=articlename&searchkey=' + key;
    const doc = new DOMParser().parseFromString(await fetch(url), 'text/html');

    const grid = Array.from(doc.querySelectorAll('table.grid')).find((t) => utils.text('caption', t) === '搜索结果');
    if (grid) {
      const out = [];
      for (const tr of grid.querySelectorAll('tr')) {
        const a = tr.querySelector('td:nth-child(1) a[href*="/bookinfo/"]');
        if (a) out.push({
          title: utils.cleanText(a.textContent),
          author: utils.text('td:nth-child(3)', tr),
          url: utils.resolveUrl(a.getAttribute('href'), url).replace(/^http:/, 'https:'),
        });
      }
      return out;
    }

    const read = /\/html\/(\d+)\/(\d+)\//.exec(utils.attr('caption a[href*="/html/"]', 'href', doc) || '');
    const title = utils.text('h1', doc);
    if (!read || !title) throw new Error('piaotia.com: neither a result list nor a book page at ' + url);
    const author = Array.from(doc.querySelectorAll('td'), (td) => /^作\s*者：(.+)$/.exec(utils.cleanText(td.textContent))).find(Boolean);
    return [{ title, author: author ? author[1] : '', url: 'https://www.piaotia.com/bookinfo/' + read[1] + '/' + read[2] + '.html' }];
  },
})
