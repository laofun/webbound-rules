({
  // Keyword search is the listing page /list/<word>.html (also used for genres),
  // page 1 only. Slow: 10-50s per search.
  search: async ({ query, fetch, utils }) => {
    const q = String(query || '').trim();
    if (!q) return [];
    const url = 'https://www.zhswx.com/list/' + encodeURIComponent(q) + '.html';
    const doc = new DOMParser().parseFromString(await fetch(url), 'text/html');
    const table = doc.querySelector('#newest table.updating');
    if (!table) throw new Error('zhswx.com: no result list at ' + url);
    // No hit: the table holds only 对不起,没有找到文章.
    return Array.from(table.querySelectorAll('tr.odd, tr.even'), (tr) => ({
      title: utils.text('td.td2 a', tr),
      author: utils.text('td.td4', tr),
      url: utils.resolveUrl(utils.attr('td.td2 a', 'href', tr), url),
    }));
  },
})
