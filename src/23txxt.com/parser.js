({
  // The book page has two .section-box lists: 最新章节 (newest 10) then 正文
  // (the whole book). The last box is the full ToC.
  async extractToC(ctx) {
    const { utils } = ctx;
    const P = (h) => new DOMParser().parseFromString(h || '', 'text/html');
    const pick = (d) => utils.qsa('div.section-box', d).at(-1)?.querySelectorAll('a') || [];

    let anchors = pick(P(ctx.html));
    if (!anchors.length) anchors = pick(P(await ctx.fetch(ctx.url)));
    const chapters = [];
    const seen = new Set();
    for (const a of anchors) {
      const title = utils.cleanText(a.textContent);
      const url = utils.resolveUrl(a.getAttribute('href'), ctx.url);
      if (!title || seen.has(url)) continue;
      seen.add(url);
      chapters.push({ title, url });
    }
    if (!chapters.length) {
      throw new Error('23txxt: no chapters at ' + ctx.url + ' — open the site in a tab to pass Cloudflare, or enable Force Hybrid Mode');
    }
    return chapters;
  },

  // Chapters are split into <cid>.html, <cid>_2.html, ...; 下一页 stays on the
  // same cid until the last part, then 下一章 points at the next chapter.
  // #content is text + <br>: a "第1章 标题 (第1/2页)" header line, the body,
  // and a 「（本章未完，请点击下一页继续阅读）」 line on every part but the last.
  async extractChapter(ctx) {
    const { utils } = ctx;
    const P = (h) => new DOMParser().parseFromString(h || '', 'text/html');
    const cid = (ctx.url.match(/\/(\d+)(?:_\d+)?\.html/) || [])[1];
    const sameChapter = new RegExp(`/${cid}_\\d+\\.html$`);
    const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

    let url = ctx.url;
    let doc = P(ctx.html);
    if (!doc.querySelector('#content')) doc = P(await ctx.fetch(url));

    const paras = [];
    for (let part = 1; part <= 20; part++) {
      const el = doc.querySelector('#content');
      if (!el) throw new Error('23txxt: chapter part failed to load (Cloudflare?): ' + url);
      const lines = [''];
      for (const n of el.childNodes) {
        if (n.nodeName === 'BR') lines.push('');
        else if (n.nodeName !== 'SCRIPT') lines[lines.length - 1] += n.textContent;
      }
      const head = (doc.title.split('_')[0] || '').trim();
      let first = true;
      for (const line of lines) {
        const text = utils.cleanText(line);
        if (!text) continue;
        const isHeader = first && (/\(第\d+\/\d+页\)$/.test(text) || (head && text.startsWith(head)));
        first = false;
        if (isHeader || /^（?本章未完/.test(text)) continue;
        paras.push(`<p>${esc(text)}</p>`);
      }
      const next = utils.qsa('a', doc).find((a) => a.textContent.trim() === '下一页')?.getAttribute('href') || '';
      if (!cid || !sameChapter.test(next)) break;
      url = utils.resolveUrl(next, url);
      doc = P(await ctx.fetch(url));
    }
    if (!paras.length) throw new Error('23txxt: empty chapter at ' + ctx.url);
    return paras.join('\n');
  },
})
