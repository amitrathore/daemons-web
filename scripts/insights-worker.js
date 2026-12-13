// Cloudflare route: daemons.ai/insights/* . GitHub Pages supplies the page shell.
const site = 'https://daemons.ai';
const api = 'https://api.daemons.ai';

function escapeAttribute(value) {
  return String(value).replaceAll('&', '&amp;').replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function preview(article, canonical) {
  const title = article.title;
  const description = article.summary || '';
  const tags = [
    ['og:type', 'article'], ['og:site_name', 'Daemons.ai'], ['og:url', canonical],
    ['og:title', title], ['og:description', description]
  ];
  if (article.image) {
    try {
      const image = new URL(article.image, api);
      if (image.protocol === 'https:' && !image.username && !image.password) {
        tags.push(['og:image', image.href], ['twitter:image', image.href]);
      }
    } catch {
      // An invalid optional image should not prevent reading the article.
    }
  }
  tags.push(['twitter:card', tags.some(([key]) => key === 'og:image') ? 'summary_large_image' : 'summary']);
  return tags.map(([key, value]) => {
    const attribute = key.startsWith('og:') ? 'property' : 'name';
    return `<meta ${attribute}="${key}" content="${escapeAttribute(value)}">`;
  }).join('\n');
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (!['GET', 'HEAD'].includes(request.method)) return fetch(request);
    const path = url.pathname.match(/^\/insights\/([^/]+)\/?$/);
    const legacy = url.pathname === '/insights/' && url.searchParams.get('article');
    if (!path && !legacy) return fetch(request);
    let slug;
    try {
      slug = path ? decodeURIComponent(path[1]) : legacy;
    } catch {
      return new Response('Invalid article address', {status: 400});
    }
    if (!slug || /[\/\\]/.test(slug) || slug === '.' || slug === '..') {
      return new Response('Article not found', {status: 404});
    }
    const canonical = site + '/insights/' + encodeURIComponent(slug) + '/';
    if (legacy || !url.pathname.endsWith('/')) {
      const ref = url.searchParams.get('ref');
      if (ref && /^[a-zA-Z0-9_-]{1,80}$/.test(ref)) return Response.redirect(canonical + '?ref=' + ref, 302);
      return Response.redirect(canonical, 301);
    }
    const response = await fetch(api + '/v1/insights/article?slug=' + encodeURIComponent(slug));
    if (response.status === 404) return new Response('Article not found', {status: 404});
    if (!response.ok) return new Response('Article temporarily unavailable', {status: 503});
    const article = await response.json();
    const shell = await fetch(site + '/insights/');
    if (!shell.ok) return new Response('Insights temporarily unavailable', {status: 503});
    const page = new Response(shell.body, shell);
    for (const header of ['etag', 'last-modified', 'content-length']) page.headers.delete(header);
    page.headers.set('Cache-Control', 'public, max-age=60');
    return new HTMLRewriter()
      .on('title', {element(el) { el.setInnerContent(article.title + ' — Daemons.ai'); }})
      .on('meta[name="description"]', {element(el) { el.setAttribute('content', article.summary || ''); }})
      .on('link[rel="canonical"]', {element(el) { el.setAttribute('href', canonical); }})
      .on('head', {element(el) { el.append(preview(article, canonical), {html: true}); }})
      .transform(page);
  }
};
