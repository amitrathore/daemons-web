import {expect, test} from '@playwright/test';
import {readFile} from 'node:fs/promises';

async function corporateSite(page) {
  const files = {
    '/': ['index.html', 'text/html'],
    '/coseller/': ['coseller/index.html', 'text/html'],
    '/coseller/network/': ['coseller/network/index.html', 'text/html'],
    '/coseller.js': ['coseller.js', 'text/javascript'],
    '/coseller.css': ['coseller.css', 'text/css'],
    '/insights/': ['insights/index.html', 'text/html'],
    '/market/': ['market/index.html', 'text/html'],
    '/insights/one-daemon/': ['insights/index.html', 'text/html'],
    '/app/task-content.js': ['app/task-content.js', 'text/javascript'],
    '/catalog.js': ['catalog.js', 'text/javascript'],
    '/catalog.css': ['catalog.css', 'text/css'],
    '/site.css': ['site.css', 'text/css']
  };
  await page.route('http://127.0.0.1:8096/**', async route => {
    const file = files[new URL(route.request().url()).pathname];
    if (file) return route.fulfill({body: await readFile(file[0]), contentType: file[1]});
    return route.continue();
  });
}

test('published article links reload and render untrusted body as text', async ({page}) => {
  await corporateSite(page);
  await page.route('https://api.daemons.ai/v1/insights/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/session')) return route.fulfill({status: 401, json: {}});
    if (path.endsWith('/article')) return route.fulfill({json: {title: 'One Daemon per job', image: '/files/cover', body: '## A heading\n\nA wrapped\nparagraph.\n\n![Example](/files/body)\n\n<script>invalid()</script>'}});
    return route.fulfill({json: {items: [{title: 'One Daemon per job', slug: 'one-daemon'}]}});
  });
  await page.goto('/insights/');
  await page.getByRole('link', {name: 'One Daemon per job'}).click();
  await expect(page.getByRole('heading', {name: 'One Daemon per job'})).toBeVisible();
  await expect(page.getByText('<script>invalid()</script>', {exact: true})).toBeVisible();
  await expect(page).toHaveURL(/\/insights\/one-daemon\/$/);
  await expect(page.locator('article h2')).toHaveText('A heading');
  await expect(page.locator('article img').first()).toHaveAttribute('src', 'https://api.daemons.ai/files/cover');
  await expect(page.getByAltText('Example')).toHaveAttribute('src', 'https://api.daemons.ai/files/body');
  await page.reload();
  await expect(page.getByRole('heading', {name: 'One Daemon per job'})).toBeVisible();
});

test('market distinguishes Daemons checkout from partner listings', async ({page}) => {
  await corporateSite(page);
  await page.route('https://api.daemons.ai/v1/market/**', route => {
    if (route.request().url().endsWith('/session')) return route.fulfill({json: {csrf: 'fixture', plan: {plan: 'free'}}});
    if (route.request().url().endsWith('/checkout')) {
      expect(route.request().postDataJSON()).toEqual({sku: 'daemons-plus-month'});
      expect(route.request().headers()['x-csrf-token']).toBe('fixture');
      return route.fulfill({json: {url: 'https://shop.example.test/plus'}});
    }
    return route.fulfill({json: {sellers: [
      {name: 'Daemons', kind: 'native', listings: [
        {id: 'daemons-plus-month', name: 'Plus', units: 5, interval: 'month', checkout_enabled: true}
      ]},
      {id:'partner', name: 'Partner service', kind: 'partner', url: 'https://partner.example.test/'}
    ]}});
  });
  await page.route('https://shop.example.test/**', route => route.fulfill({body: 'Checkout fixture'}));
  await page.goto('/market/?offer=daemons-plus-month');
  await expect(page.locator('.selected-offer .share-action')).toHaveAttribute('data-share-path', '/market/?offer=daemons-plus-month');
  await expect(page.locator('.share-action').last()).toHaveAttribute('data-share-path', '/market/?offer=partner');
  await expect(page.getByRole('link', {name: 'Visit partner site ↗'})).toHaveAttribute('href', 'https://partner.example.test/');
  await page.getByRole('button', {name: 'Continue to checkout'}).click();
  await expect(page).toHaveURL('https://shop.example.test/plus');
});

test('only a strategist can explicitly approve their own submitted article', async ({page}) => {
  await corporateSite(page);
  const events = [];
  await page.route('https://api.daemons.ai/v1/insights/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/session')) return route.fulfill({json: {csrf: 'fixture', seats: [
      {'seat-id': 'writer', 'player-name': 'writer', 'player-roles': ['creator']},
      {'seat-id': 'editor', 'player-name': 'editor', 'player-roles': ['creator', 'strategist']}
    ]}});
    if (path.endsWith('/tasks')) {
      const assignee = route.request().headers()['x-selected-seat'];
      return route.fulfill({json: {items: [{id: 'article', assignee, status: 'submitted',
        spec: {title: assignee + ' draft'}, 'draft-content': {body: 'Ready to review'}}]}});
    }
    if (path.endsWith('/events')) events.push(route.request().postDataJSON());
    return route.fulfill({json: {items: []}});
  });
  await page.goto('/insights/');
  const seat = page.getByLabel('Editorial seat');
  const approve = page.getByRole('button', {name: 'Approve and publish'});
  await seat.selectOption('writer');
  await expect(page.getByText('writer draft')).toBeVisible();
  await expect(approve).toHaveCount(0);
  await seat.selectOption('editor');
  await expect(page.getByText('editor draft')).toBeVisible();
  page.once('dialog', dialog => dialog.dismiss());
  await approve.click();
  expect(events).toEqual([]);
  page.once('dialog', dialog => dialog.accept());
  await approve.click();
  await expect.poll(() => events).toEqual([{'event/type': 'attention/review-task',
    'event/data': {'task-id': 'article', decision: 'approve'}}]);
});

test('first participation, separate opt-in and sharing the original article', async ({page, context}) => {
  await corporateSite(page);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  let seats = [];
  const events = [];
  await page.route('https://api.daemons.ai/v1/insights/**', route =>
    route.request().url().endsWith('/session') ? route.fulfill({status:401, json:{}}) :
    route.fulfill({json:{slug:'one-daemon', title:'One Daemon', body:'An article.'}}));
  await page.route('https://api.daemons.ai/v1/coseller/**', route => {
    const req = route.request();
    const path = new URL(req.url()).pathname.split('/').pop();
    if (req.method() === 'POST') {
      events.push([path, req.postDataJSON()]);
      if (path !== 'touch') expect(req.headers()['x-csrf-token']).toBe('fixture');
    }
    if (path === 'touch') return route.fulfill({json:{recorded:true}});
    if (path === 'session') return route.fulfill({json:{csrf:'fixture', seats}});
    if (path === 'join') seats = [{id:'one', handle:req.postDataJSON().handle}];
    if (path === 'register') seats[0].code = 'ref-mine';
    if (path === 'dashboard') return route.fulfill({json:{shares:2, visits:4, unique:3, signups:2, conversions:1, pages:[]}});
    if (path === 'network') return route.fulfill({json:{direct:[{referee:'reader', joined:1, descendants:5}]}});
    return route.fulfill({json:{}});
  });
  await page.goto('/insights/one-daemon/?ref=ref-first');
  await expect(page).toHaveURL(/one-daemon\/$/);
  await page.locator('.share-action').click();
  await page.getByLabel('Public handle').fill('writer-2');
  await page.getByRole('button', {name:'Create profile'}).click();
  await expect(page.getByText('@writer-2')).toBeVisible();
  expect(events).toEqual([['touch',{token:'ref-first', path:'/insights/one-daemon/'}], ['join',{handle:'writer-2'}]]);
  await page.getByRole('button', {name:'Become a Coseller'}).click();
  await expect(page.getByLabel('Referral link')).toHaveValue('http://127.0.0.1:8096/insights/one-daemon/?ref=ref-mine');
  await page.getByRole('button', {name:'Copy link'}).click();
  await expect.poll(() => events.at(-1)).toEqual(['share',{path:'/insights/one-daemon/'}]);
  await page.getByRole('button', {name:'Close'}).click();
  await page.getByRole('button', {name:'7 days'}).click();
  await expect(page.locator('dd')).toHaveText(['2','4','3','2','1']);
  await page.getByRole('link', {name:'Referral network'}).click();
  await page.getByText('@reader · Member').click();
  await expect(page.getByText(/Further referrals: 5/)).toBeVisible();
  await expect(page.getByText(/Full network/)).toHaveCount(0);
});

test('signed out entry points use Sign in and preserve each return path', async ({page}) => {
  await corporateSite(page);
  await page.route('https://api.daemons.ai/v1/{coseller,insights,market}/**', route =>
    route.request().url().endsWith('/session')
      ? route.fulfill({status:401,json:{}})
      : route.fulfill({json:{}}));
  await page.goto('/');
  await page.locator('.share-action').click();
  for (const path of ['/coseller/', '/coseller/network/', '/insights/', '/market/']) {
    if (path !== '/coseller/') await page.goto(path);
    await expect(page.getByRole('link', {name:'Sign in', exact:true})).toHaveAttribute('href',
      'https://api.daemons.ai/auth/login?return_to=' + encodeURIComponent(path));
  }
});

test('operator can expand the full tree on a mobile screen', async ({page}) => {
  await corporateSite(page);
  await page.setViewportSize({width:375, height:800});
  await page.route('https://api.daemons.ai/v1/coseller/**', route => {
    if (route.request().url().endsWith('/session')) return route.fulfill({json:{seats:[{id:'host', handle:'host', operator:true}]}});
    expect(route.request().headers()['x-selected-seat']).toBe('host');
    return route.fulfill({json:{direct:[], edges:[
      {referrer:'creator', referee:'writer', joined:1, converted:2},
      {referrer:'writer', referee:'reader', joined:2}
    ]}});
  });
  await page.goto('/coseller/network/');
  await page.getByText('@creator').click();
  await page.getByText('@writer · Coseller').click();
  await expect(page.getByText('@reader · Member')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
});
