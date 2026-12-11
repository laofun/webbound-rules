({
  // Keyword search is the listing page /list/<word>.html (also used for genres),
  // 50 rows a page. Later pages are the pagenav's /zhslist/<word>_N.html links (raw
  // Chinese hrefs); read up to page 5. Slow: 10-50s per page.
  search: async ({ query, fetch, utils }) => {
    const q = String(query || '').trim();
    if (!q) return [];
    const url = 'https://www.zhswx.com/list/' + encodeURIComponent(q) + '.html';
    const parse = (html, at) => {
      const doc = new DOMParser().parseFromString(html, 'text/html');
      // No hit: the table holds only 对不起,没有找到文章.
      const table = doc.querySelector('#newest table.updating');
      if (!table) throw new Error('zhswx.com: no result list at ' + at);
      return { doc, rows: Array.from(table.querySelectorAll('tr.odd, tr.even'), (tr) => ({
        title: utils.text('td.td2 a', tr),
        author: utils.text('td.td4', tr),
        url: utils.resolveUrl(utils.attr('td.td2 a', 'href', tr), url),
      })) };
    };
    const first = parse(await fetch(url), url);
    const more = new Map();
    for (const a of first.doc.querySelectorAll('.pagenav a')) {
      const n = +((/_(\d+)\.html$/.exec(a.getAttribute('href') || '') || [])[1] || 0);
      if (n >= 2 && n <= 5) more.set(n, utils.resolveUrl(a.getAttribute('href'), url));
    }
    const pages = [...more.keys()].sort((x, y) => x - y).map((n) => more.get(n));
    const rest = await Promise.all(pages.map(async (u) => parse(await fetch(u), u).rows));
    return first.rows.concat(...rest);
  },
})
