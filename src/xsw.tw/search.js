({
  // Keyword search (title or author): one page, no pager, at most 100 hits. GET
  // works like the site's POST form; a simplified query finds the traditional titles too.
  search: async ({ query, fetch, utils }) => {
    const q = String(query || '').trim();
    if (!q) return [];
    const url = 'https://www.xsw.tw/modules/article/search.php?searchkey=' + encodeURIComponent(q);
    const doc = new DOMParser().parseFromString(await fetch(url), 'text/html');
    const list = doc.querySelector('#alist');
    if (!list) throw new Error('xsw.tw: no result list at ' + url);
    // Each hit is a div#alistbox (the id repeats), so select by class.
    return Array.from(list.querySelectorAll('.info .title'), (box) => ({
      title: utils.text('h2 a', box),
      author: utils.text('span', box).replace(/^作者：/, ''),
      url: utils.resolveUrl(utils.attr('h2 a', 'href', box), url),
    }));
  },
})
