const api = new URL(document.querySelector('meta[name=daemons-api-origin]').content).origin;
const page = document.querySelector('main').dataset.page;
const content = document.querySelector('#content');
const actions = document.querySelector('#account-actions');
const status = document.querySelector('#page-status');
let session;
let seat;

function node(tag, text, className) {
  const item = document.createElement(tag);
  if (text) item.textContent = text;
  if (className) item.className = className;
  return item;
}
function link(text, href) {
  const item = node('a', text);
  item.href = href;
  return item;
}
function safeLink(value) {
  try {
    if (typeof value !== 'string' || !value.trim()) return null;
    const url = new URL(value, api);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}
function button(text, fn, primary = false) {
  const item = node('button', text, primary ? 'primary-action' : '');
  item.type = 'button';
  item.onclick = async () => {
    item.disabled = true;
    try {
      await fn();
    } catch (error) {
      status.textContent = error.message;
    } finally {
      item.disabled = false;
    }
  };
  return item;
}
function login() {
  return link('Sign in with Intergraph', api + '/auth/login?return_to=' + encodeURIComponent('/' + page + '/'));
}
async function fetchJson(path, body, useSeat = false) {
  const headers = {};
  if (useSeat && seat) headers['X-Selected-Seat'] = seat['seat-id'];
  if (body) {
    headers['Content-Type'] = 'application/json';
    headers['X-CSRF-Token'] = session.csrf;
    headers['Idempotency-Key'] = crypto.randomUUID();
  }
  const response = await fetch(api + path, {
    credentials: 'include', headers, method: body ? 'POST' : 'GET',
    ...(body ? {body: JSON.stringify(body)} : {})
  });
  if (response.status === 401 && path.endsWith('/session')) return null;
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.success === false) {
    const error = result.message || result.error?.message || result.error;
    throw new Error(typeof error === 'string' ? error : 'This request could not be completed.');
  }
  return result;
}
function addField(form, label, name, area = false, required = true) {
  const wrapper = node('label', label);
  const input = node(area ? 'textarea' : 'input');
  input.name = name;
  input.required = required;
  wrapper.append(input);
  form.append(wrapper);
  return input;
}
function form(title, submitText, submit) {
  const wrapper = node('section', null, 'catalog-panel');
  const fields = node('form', null, 'catalog-form');
  const submitButton = node('button', submitText, 'primary-action');
  submitButton.type = 'submit';
  fields.onsubmit = async (event) => {
    event.preventDefault();
    submitButton.disabled = true;
    try {
      await submit(new FormData(fields));
      fields.reset();
    } catch (error) {
      status.textContent = error.message;
    } finally {
      submitButton.disabled = false;
    }
  };
  wrapper.append(node('h2', title), fields);
  return {wrapper, fields, finish: () => fields.append(submitButton)};
}
function articleUrl(slug) {
  return '/insights/' + encodeURIComponent(slug) + '/';
}

function articleImage(source, alt, featured = false) {
  const url = safeLink(source);
  if (!url) return node('span', alt);
  const image = node('img', null, 'catalog-image');
  image.src = url;
  image.alt = alt;
  image.decoding = 'async';
  if (featured) image.fetchPriority = 'high';
  else image.loading = 'lazy';
  return image;
}

async function renderBody(body) {
  const {markdown} = await import('/app/task-content.js');
  const prose = node('div', null, 'article-body');
  // The shared renderer escapes raw HTML. Resolve uploaded images against the API.
  prose.innerHTML = markdown(String(body || ''), {headingOffset: 0, imageUrl: safeLink});
  return prose;
}

function shareAction(path) {
  const action = node('button', 'Share to Earn', 'share-action');
  action.type = 'button';
  action.dataset.sharePath = path;
  return action;
}

async function renderInsights() {
  const path = location.pathname.match(/^\/insights\/([^/]+)\/?$/);
  const slug = path ? decodeURIComponent(path[1]) : new URLSearchParams(location.search).get('article');
  if (slug) {
    const article = await fetchJson('/v1/insights/article?slug=' + encodeURIComponent(slug));
    const canonical = articleUrl(article.slug || slug);
    if (!path) history.replaceState(null, '', canonical + location.hash);
    document.title = article.title + ' — Daemons.ai';
    document.querySelector('link[rel=canonical]').href = new URL(canonical, location.origin);
    const main = document.querySelector('main');
    main.classList.add('article-page');
    main.querySelector('h1').remove();
    main.querySelector('.catalog-lead').remove();
    const panel = node('article', null, 'catalog-article');
    panel.append(link('← All insights', '/insights/'), node('h1', article.title));
    if (article.summary) panel.append(node('p', article.summary, 'article-summary'));
    if (article.author) panel.append(node('small', 'By ' + article.author));
    if (article.image) panel.append(articleImage(article.image, '', true));
    panel.append(await renderBody(article.body), shareAction(new URL(canonical, location.origin).pathname));
    content.append(panel);
  } else {
    const {items = []} = await fetchJson('/v1/insights/feed');
    const grid = node('div', null, 'catalog-grid');
    for (const article of items) {
      const card = node('article', null, 'catalog-card');
      const heading = node('h2');
      heading.append(link(article.title, articleUrl(article.slug)));
      if (article.image) card.append(articleImage(article.image, ''));
      card.append(heading);
      if (article.summary) card.append(node('p', article.summary));
      grid.append(card);
    }
    content.append(items.length ? grid : node('p', 'Articles will appear here after editorial approval.'));
  }
  status.textContent = '';
  session = await fetchJson('/v1/insights/session');
  if (!session) {
    actions.append(login());
    return;
  }
  if (!session.seats?.length) return;
  const label = node('label', 'Editorial seat');
  const select = node('select');
  const placeholder = node('option', 'Choose your Intergraph seat');
  placeholder.value = '';
  select.append(placeholder);
  for (const candidate of session.seats) {
    const option = node('option', candidate['player-name']);
    option.value = candidate['seat-id'];
    select.append(option);
  }
  const editor = node('div');
  label.append(select);
  actions.append(label, editor);
  select.onchange = async () => {
    seat = session.seats.find(item => item['seat-id'] === select.value);
    editor.replaceChildren();
    if (!seat) return;
    try {
      await renderEditor(editor);
    } catch (error) {
      status.textContent = error.message;
    }
  };
}
async function sendEvent(type, data) {
  return fetchJson('/v1/insights/events', {'event/type': type, 'event/data': data}, true);
}
async function uploadImage(file) {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  const sha = Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, '0')).join('');
  const {data: ticket} = await sendEvent('uploads/prepare-image-upload', {size: file.size, sha256: sha, 'content-type': file.type});
  const destination = new URL(ticket['signed-url'], api);
  if (destination.origin !== api || !destination.pathname.startsWith('/api/uploads/')) throw new Error('Unexpected upload destination.');
  const response = await fetch(destination, {method: 'PUT', headers: ticket['required-headers'], body: file, redirect: 'error'});
  if (!response.ok) throw new Error('The image could not be uploaded.');
  const receipt = await response.json();
  const {data} = await sendEvent('uploads/complete-image-upload', {'upload-id': receipt['upload-id'], receipt: receipt.receipt});
  return safeLink(data.url);
}
async function renderEditor(editor) {
  const selected = seat;
  const roles = new Set(seat['player-roles'] || [seat['player-role']]);
  if (!['strategist', 'creator', 'contributor'].some(role => roles.has(role))) return;
  const {items = []} = await fetchJson('/v1/insights/tasks', null, true);
  if (seat !== selected) return;
  editor.replaceChildren();
  async function refresh(message) {
    status.textContent = message;
    if (seat === selected) await renderEditor(editor);
  }
  if (roles.has('strategist')) {
    const brief = form('Commission an article', 'Create brief', async values => {
      await sendEvent('attention/create-task', {spec: {title: values.get('title'), description: values.get('description')}});
      await refresh('Brief created.');
    });
    addField(brief.fields, 'Title', 'title');
    addField(brief.fields, 'Brief', 'description', true, false);
    brief.finish();
    editor.append(brief.wrapper);
  }
  const board = node('section', null, 'catalog-panel');
  board.append(node('h2', 'Editorial tasks'));
  if (!items.length) board.append(node('p', 'No open editorial tasks.'));
  for (const task of items) {
    const card = node('article', null, 'catalog-panel');
    const own = task.assignee === seat['player-name'];
    card.append(node('h3', task.spec?.title || 'Untitled brief'), node('small', task.status));
    if (task.spec?.description) card.append(node('p', task.spec.description));
    if (roles.has('creator') && task.status === 'defined') {
      card.append(button('Claim brief', async () => {
        await sendEvent('attention/claim-task', {'task-id': task.id});
        await refresh('Brief claimed.');
      }));
    }
    if (own && ['assigned', 'drafting', 'rejected'].includes(task.status)) {
      const draft = form('Draft article', 'Submit for review', async values => {
        const article = {title: values.get('title'), body: values.get('body')};
        const image = values.get('image');
        if (image?.size) article.featured_image = await uploadImage(image);
        await sendEvent('attention/submit-draft', {'task-id': task.id, content: article});
        await refresh('Draft submitted for review.');
      });
      addField(draft.fields, 'Title', 'title').value = task['draft-content']?.title || task.spec?.title || '';
      addField(draft.fields, 'Article', 'body', true).value = task['draft-content']?.body || '';
      const image = addField(draft.fields, 'Featured image', 'image', false, false);
      image.type = 'file';
      image.accept = 'image/png,image/jpeg,image/webp';
      draft.finish();
      card.append(draft.wrapper);
    }
    if (roles.has('strategist') && task.status === 'submitted') {
      card.append(node('p', task['draft-content']?.body, 'catalog-article'));
      const review = form('Review article', 'Request changes', async values => {
        await sendEvent('attention/review-task', {'task-id': task.id, decision: 'reject', feedback: values.get('feedback')});
        await refresh('Changes requested.');
      });
      addField(review.fields, 'Feedback', 'feedback', true);
      review.finish();
      review.fields.append(button('Approve and publish', async () => {
        if (!window.confirm('Publish this article on Daemons Insights?')) return;
        await sendEvent('attention/review-task', {'task-id': task.id, decision: 'approve'});
        location.href = '/insights/';
      }, true));
      card.append(review.wrapper);
    }
    board.append(card);
  }
  editor.append(board);
}
async function renderMarket() {
  const selected = new URLSearchParams(location.search).get('offer');
  function offer(element, id) {
    element.append(shareAction('/market/?offer=' + encodeURIComponent(id)));
    if (id === selected) element.classList.add('selected-offer');
  }
  const {sellers = []} = await fetchJson('/v1/market/catalog');
  session = await fetchJson('/v1/market/session');
  if (!session) actions.append(login());
  else if (session.plan?.plan) actions.append(node('p', 'Your Personal workspace plan: ' + session.plan.plan));
  for (const seller of sellers) {
    const section = node('section', null, 'catalog-panel');
    section.append(node('h2', seller.name));
    if (seller.kind === 'partner') {
      if (seller.description) section.append(node('p', seller.description));
      const href = safeLink(seller.url);
      if (href) section.append(link('Visit partner site ↗', href));
      offer(section, seller.id);
    } else {
      const grid = node('div', null, 'catalog-grid');
      for (const item of seller.listings) {
        const card = node('article', null, 'catalog-card');
        card.append(node('h3', item.name + ' · ' + (item.interval === 'year' ? 'Annual' : 'Monthly')),
                    node('p', item.units + ' units per Personal workspace'));
        if (item.checkout_enabled) {
          if (session) card.append(button('Continue to checkout', async () => {
            const result = await fetchJson('/v1/market/checkout', {sku: item.id});
            const url = safeLink(result.url);
            if (!url) throw new Error('Checkout link is unavailable.');
            location.assign(url);
          }, true));
          else card.append(login());
        } else {
          card.append(node('small', 'Checkout unavailable'));
        }
        offer(card, item.id);
        grid.append(card);
      }
      section.append(grid);
    }
    content.append(section);
  }
  content.querySelector('.selected-offer')?.scrollIntoView({block: 'center'});
  status.textContent = '';
}

(page === 'insights' ? renderInsights() : renderMarket()).catch(error => {
  status.textContent = error.message;
});
