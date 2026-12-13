const api = document.querySelector('meta[name=daemons-api-origin]')?.content || 'https://api.daemons.ai';
const panel = document.querySelector('#cos-panel');
const status = document.querySelector('#cos-status');
const network = location.pathname === '/coseller/network/';
const pending = 'daemons.share';
const profile = 'daemons.profile';
let session, seat;

function element(tag, text, className) {
  const el = document.createElement(tag);
  if (text != null) el.textContent = text;
  if (className) el.className = className;
  return el;
}
function link(label, url) {
  const a = element('a', label);
  a.href = url;
  return a;
}
function button(label, run, primary = false) {
  const el = element('button', label, primary ? 'primary-action' : '');
  el.type = 'button';
  el.onclick = async () => {
    el.disabled = true;
    try { await run(); }
    catch (error) { (el.closest('dialog')?.querySelector('[role=status]') || status).textContent = error.message; }
    finally { el.disabled = false; }
  };
  return el;
}
async function request(action, data, key) {
  const headers = {};
  if (action !== 'touch' && seat) headers['X-Selected-Seat'] = seat.id;
  if (data) {
    headers['Content-Type'] = 'application/json';
    if (session) headers['X-CSRF-Token'] = session.csrf;
    if (key) headers['Idempotency-Key'] = key;
  }
  const options = {credentials: 'include', headers, method: data ? 'POST' : 'GET',
    body: JSON.stringify(data), keepalive: Boolean(key)};
  const send = () => fetch(api + '/v1/coseller/' + action, options);
  const response = await send().catch(error => {
    if (key) return send();
    throw error;
  });
  if (response.status === 401 && action === 'session') return null;
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Please refresh and try again.');
  return result;
}

async function identify() {
  session = await request('session');
  const seats = session?.seats || [];
  seat = seats.length === 1 ? seats[0] : seats.find(item => item.id === sessionStorage.getItem(profile));
  if (seat?.claim) await request('claim-visitor', {});
}

function validPath(path) {
  return /^\/(?:insights\/[\w-]+\/|market\/\?offer=[\w-]+)?$/.test(path);
}
async function track() {
  const url = new URL(location.href);
  const token = url.searchParams.get('ref');
  if (!token || !/^[\w-]{1,80}$/.test(token)) return;
  const offer = url.searchParams.get('offer');
  const path = url.pathname + (offer ? '?offer=' + encodeURIComponent(offer) : '');
  if (!validPath(path)) return;
  if (document.hidden) await new Promise(resolve => document.addEventListener('visibilitychange', resolve, {once:true}));
  const result = await request('touch', {token, path}, crypto.randomUUID());
  if (result.recorded) {
    url.searchParams.delete('ref');
    history.replaceState(history.state, '', url);
    await identify();
  }
}

function share(path) {
  if (!validPath(path)) throw new Error('Open the page you want to share and try again.');
  const url = new URL(path, location.origin);
  url.searchParams.set('ref', seat.code);
  const encoded = encodeURIComponent(url.href);
  const dialog = element('dialog', null, 'cos-dialog');
  const feedback = element('p');
  feedback.setAttribute('role', 'status');
  const input = element('input');
  input.readOnly = true;
  input.setAttribute('aria-label', 'Referral link');
  input.value = url.href;
  const actions = element('div', null, 'cos-row');
  async function record(message) {
    feedback.textContent = message;
    try { await request('share', {path}, crypto.randomUUID()); }
    catch { feedback.textContent += ' We couldn’t confirm the share count.'; }
  }
  actions.append(button('Copy link', async () => {
    await navigator.clipboard.writeText(url.href);
    await record('Link copied.');
  }, true));
  if (navigator.share) actions.append(button('Share…', async () => {
    try { await navigator.share({url:url.href}); }
    catch (error) { if (error.name === 'AbortError') return; throw error; }
    await record('Link shared.');
  }));
  for (const [name, href] of Object.entries({
    LinkedIn:'https://www.linkedin.com/sharing/share-offsite/?url=',
    WhatsApp:'https://wa.me/?text=', X:'https://twitter.com/intent/tweet?url=', Email:'mailto:?body='
  })) {
    const channel = link(name, href + encoded);
    channel.target = '_blank';
    channel.rel = 'noopener noreferrer';
    channel.onclick = () => record('Share started.');
    actions.append(channel);
  }
  dialog.append(element('h2', 'Share as @' + seat.handle), input, actions, feedback,
    element('p', 'We count copies and share actions. Earnings start at Market launch. Earlier activity won’t earn money.'),
    link('View dashboard', '/coseller/'), button('Close', () => dialog.close()));
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
}

function renderTree(data) {
  const group = element('div', null, 'cos-tree');
  group.append(element('h2', 'Direct referrals'));
  if (!data.direct.length) group.append(element('p', 'When someone joins through your link, their handle will appear here.'));
  function branch(edge) {
    const details = element('details');
    details.append(element('summary', '@' + edge.referee + (edge.converted ? ' · Coseller' : ' · Member')));
    details.append(element('p', 'Joined ' + new Date(edge.joined).toLocaleDateString() +
      (edge.descendants == null ? '' : ' · Further referrals: ' + edge.descendants)));
    return details;
  }
  for (const edge of data.direct) group.append(branch(edge));
  if (data.edges) {
    group.append(element('h2', 'Full network · Operators'));
    const children = new Map(), referred = new Set();
    for (const edge of data.edges) {
      if (!children.has(edge.referrer)) children.set(edge.referrer, []);
      children.get(edge.referrer).push(edge);
      referred.add(edge.referee);
    }
    const seen = new Set();
    function expand(parent, handle) {
      if (seen.has(handle)) return;
      seen.add(handle);
      for (const edge of children.get(handle) || []) {
        const child = branch(edge);
        parent.append(child);
        expand(child, edge.referee);
      }
    }
    for (const root of children.keys()) {
      if (referred.has(root)) continue;
      const tree = element('details');
      tree.append(element('summary', '@' + root));
      expand(tree, root);
      group.append(tree);
    }
  }
  panel.append(group);
}

function dashboard() {
  const filters = element('div', null, 'cos-row');
  const results = element('div');
  panel.append(filters, results);
  let current;
  async function load(period) {
    current = period;
    for (const el of filters.children) el.setAttribute('aria-pressed', el.value === period);
    const data = await request('dashboard?period=' + period);
    if (current !== period) return;
    const metrics = element('dl', null, 'cos-metrics');
    for (const [key, label] of Object.entries({shares:'Share actions', visits:'Visits', unique:'Unique visitors', signups:'Signups', conversions:'New Cosellers'})) {
      const metric = element('div');
      metric.append(element('dt', label), element('dd', data[key].toLocaleString()));
      metrics.append(metric);
    }
    results.replaceChildren(metrics, element('p', 'Share actions include copied links and handoffs to sharing apps. Signups and new Cosellers count direct referrals. Periods use UTC days.'));
    if (data.pages.length) {
      const table = element('table');
      const head = table.createTHead().insertRow();
      for (const title of ['Top pages', 'Shares', 'Visits', 'Unique']) head.append(element('th', title));
      const body = table.createTBody();
      for (const row of data.pages) {
        if (!validPath(row.path)) continue;
        const tr = body.insertRow();
        tr.insertCell().append(link(row.path === '/' ? 'Homepage' : row.path, row.path));
        for (const n of [row.shares, row.visits, row.unique]) tr.insertCell().textContent = n;
      }
      results.append(table);
    } else results.append(element('p', 'Share a link to see your first results here.'));
  }
  for (const [value, label] of [['7','7 days'],['30','30 days'],['all','All time']]) {
    const choice = button(label, () => load(value));
    choice.value = value;
    filters.append(choice);
  }
  return load('30');
}

async function render() {
  await identify();
  panel.replaceChildren();
  panel.setAttribute('aria-busy', 'false');
  status.textContent = '';
  if (!session) {
    panel.append(link('Sign in with Intergraph', api + '/auth/login?return_to=' + encodeURIComponent(location.pathname)),
      element('p', 'Choose a public handle after sign-in. Joining as a Coseller is a separate choice.'));
    return;
  }
  if (!session.seats.length) {
    const form = element('form');
    const input = element('input');
    const label = element('label', 'Public handle ');
    input.required = true;
    input.pattern = '[a-z0-9][a-z0-9_\\-]{1,30}[a-z0-9]';
    input.placeholder = 'your-handle';
    label.append(input);
    const save = element('button', 'Create profile', 'primary-action');
    form.append(label, element('p','Choose a permanent handle of 3–32 lowercase letters or numbers. Hyphens and underscores are allowed inside. Your direct referrer can see your handle and Coseller status.'), save);
    form.onsubmit = async event => {
      event.preventDefault();
      save.disabled = true;
      try { await request('join', {handle: input.value}); await render(); }
      catch (error) { status.textContent = error.message; }
      finally { save.disabled = false; }
    };
    panel.append(form);
    return;
  }
  if (!seat) {
    panel.append(element('h2', 'Choose your profile'));
    for (const item of session.seats) panel.append(button('@' + item.handle, () => {
      sessionStorage.setItem(profile, item.id);
      return render();
    }));
    return;
  }
  const row = element('div', null, 'cos-row');
  row.append(element('strong', '@' + seat.handle));
  if (session.seats.length > 1) row.append(button('Switch profile', () => {
    sessionStorage.removeItem(profile);
    return render();
  }));
  if (seat.code || seat.operator) row.append(network ? link('Dashboard', '/coseller/') : link('Referral network', '/coseller/network/'));
  panel.append(row);
  if (network && (seat.code || seat.operator)) return renderTree(await request('network'));
  if (!seat.code) {
    panel.append(element('p', 'Join to get a personal link and track referrals. Your direct referrer will see when you become a Coseller.'),
      button('Become a Coseller', async () => { await request('register', {}); await render(); }, true),
      link('Privacy policy', '/privacy/'));
    return;
  }
  row.append(button('Share homepage', () => share('/'), true), link('Insights', '/insights/'), link('Market', '/market/'));
  const path = sessionStorage.getItem(pending);
  sessionStorage.removeItem(pending);
  if (path && validPath(path)) share(path);
  await dashboard();
}

if (panel) render().catch(error => {
  panel.setAttribute('aria-busy', 'false');
  panel.textContent = error.message;
  panel.append(button('Retry', render));
});
else {
  const tracked = track().catch(() => {}); // A failed referral must never block the public page.
  document.addEventListener('click', async event => {
    const action = event.target.closest('[data-share-path]');
    if (!action) return;
    const path = action.dataset.sharePath;
    action.disabled = true;
    try {
      await tracked;
      await identify();
      if (seat?.code) return share(path);
    } catch { /* Retry on the dashboard, where errors can be shown. */ }
    finally { action.disabled = false; }
    sessionStorage.setItem(pending, path);
    location.assign('/coseller/');
  });
}
