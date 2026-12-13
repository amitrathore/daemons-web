import {expect, test} from '@playwright/test';
import {readFile} from 'node:fs/promises';

async function corporateSite(page) {
  const files = {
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
      {name: 'Partner service', kind: 'partner', url: 'https://partner.example.test/'}
    ]}});
  });
  await page.route('https://shop.example.test/**', route => route.fulfill({body: 'Checkout fixture'}));
  await page.goto('/market/');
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
