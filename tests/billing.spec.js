import {test,expect} from '@playwright/test';
import {readFile} from 'node:fs/promises';

test('fixed plan calculator pools groups and switches intervals',async({page})=>{
  await page.route('https://daemons.ai/**',async route=>{
    const path=new URL(route.request().url()).pathname;
    if(!['/pricing/','/pricing/pricing.js','/pricing/pricing.css','/site.css','/brand.css','/footer.css','/theme.js'].includes(path))return route.abort();
    const file=path==='/pricing/'?'pricing/index.html':path.slice(1);
    return route.fulfill({body:await readFile(file),contentType:file.endsWith('html')?'text/html':file.endsWith('js')?'text/javascript':'text/css'});
  });
  await page.goto('https://daemons.ai/pricing/');
  await page.getByLabel('Daemons',{exact:true}).fill('3');
  await page.getByLabel('People per Daemon').fill('4');
  await expect(page.locator('output')).toContainText('12 units · Pro · $39.99/month');
  await page.getByText('+ Add group').click();
  await page.getByRole('button',{name:/Annual/}).click();
  await expect(page.locator('output')).toContainText('13 units · Team · $799.90/year');
  await page.getByText('Remove',{exact:true}).click();
  await expect(page.locator('output')).toContainText('$399.90/year');
  await page.setViewportSize({width:390,height:844});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('billing shows pooled usage and confirms the reviewed transfer amount',async({page})=>{
  const data={plan_name:'Plus',interval:'month',status:'active',used:4,limit:5,enforced:false,
    workspaces:[{id:'home',kind:'personal',name:'Personal',used:4}],requests:[{id:'req',workspace_id:'w',name:'Company',used:1}]};
  await page.route('https://api.daemons.ai/v1/**',async route=>{
    const r=route.request(),path=new URL(r.url()).pathname;
    if(path.endsWith('/session'))return route.fulfill({json:{billing_visible:true,account:{id:'home'},csrf:'csrf'}});
    if(path.endsWith('/sponsorship')){
      expect(r.headers()['x-csrf-token']).toBe('csrf');
      expect(r.postDataJSON()).toEqual({workspace_id:'w',operation:'accept',request_id:'req',expected_units:1});
      data.used++;data.requests=[];
    }
    await route.fulfill({json:data});
  });
  await page.goto('/billing');
  await expect(page.getByText('You are approaching your plan limit.')).toBeVisible();
  await page.getByText('Accept sponsorship').click();
  await expect(page.getByText('5 of 5 units used')).toBeVisible();
  await expect(page.getByText('Sponsorship requests')).toHaveCount(0);
});
