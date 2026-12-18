import {test,expect} from '@playwright/test';
const resume='11111111-1111-4111-8111-111111111111',secret='original-invitation-secret';
const api='https://api.daemons.ai';
async function setup(page,{signedIn=true,kind='daemon',status='pending'}={}){
  const state={signedIn,status,claims:0,reads:0,prepared:0};
  const info={id:'invite-id',name:'Founders',kind,inviter:'owner@example.test',role:'editor'};
  await page.route(api+'/**',async route=>{
    const req=route.request(),url=new URL(req.url()),path=url.pathname;
    expect(req.url()).not.toContain(secret);
    if(path==='/auth/login'){
      expect(url.searchParams.get('return_to')).toBe('/invite?resume='+resume);
      state.signedIn=true;
      // WebKit interception cannot synthesize a 303. The HTTP suite covers the actual redirect.
      return route.fulfill({contentType:'text/html',body:`<script>location.replace('http://127.0.0.1:8096/invite?resume=${resume}')</script>`});
    }
    if(path==='/v1/invitations/prepare'){
      state.prepared++;
      expect(req.postDataJSON().token).toBe(secret);
      return route.fulfill({json:{resume}});
    }
    if(!state.signedIn)return route.fulfill({status:401,json:{error:'Please log in.'}});
    if(path==='/v1/session')return route.fulfill({json:{account:{id:'member',email:'member@example.test'},csrf:'csrf',collaboration_enabled:true}});
    if(path==='/v1/invitations/current'){
      expect(url.searchParams.get('resume')).toBe(resume);
      if(state.status==='lost')return route.fulfill({status:410,json:{error:'Reopen the original invitation.'}});
    }else if(path==='/v1/invitations/claim'){
      expect(req.headers()['x-csrf-token']).toBe('csrf');
      expect(req.postDataJSON()).toEqual({resume});
      state.claims++;
      state.status='claimed';
    }else if(path.endsWith('/status'))state.reads++;
    else return route.fulfill({status:404,json:{}});
    return route.fulfill({json:{...info,status:state.status,daemon_id:'daemon-id',workspace_id:'org-id'}});
  });
  await page.goto('/invite#'+secret);
  return state;
}

test('signed-out mobile login resumes in one tab and polls until confirmed',async({page,context})=>{
  await page.setViewportSize({width:390,height:844});
  const state=await setup(page,{signedIn:false});
  await expect(page.getByRole('link',{name:'Sign in'})).toBeVisible();
  await expect(page.getByText('Founders')).toHaveCount(0);
  expect(page.url()).not.toContain(secret);
  await page.getByRole('link',{name:'Sign in'}).click();
  await expect(page.getByText('member@example.test')).toBeVisible();
  expect(context.pages()).toHaveLength(1);
  expect(state.prepared).toBe(1);expect(state.claims).toBe(0);
  expect(await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage]))).not.toContain(secret);
  await page.getByText('Accept invitation',{exact:true}).click();
  await expect(page.locator('#accept-state')).toBeVisible();
  expect(state.claims).toBe(1);
  state.status='accepted';
  await expect(page.getByRole('link',{name:'Open Daemon'})).toHaveAttribute('href','/daemons/daemon-id?invitation=invite-id',{timeout:12000});
  expect(state.reads).toBeGreaterThan(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('a returning Org recipient resumes without a second claim',async({page})=>{
  const state=await setup(page,{kind:'org',status:'claimed'});
  await expect(page.locator('#accept-state')).toBeVisible();
  await page.reload();
  state.status='accepted';
  await expect(page.getByRole('link',{name:'Open workspace'})).toHaveAttribute('href','/?workspace_id=org-id&invitation=invite-id',{timeout:11000});
  expect(state.claims).toBe(0);
});

test('embedded browser provides a copy fallback and never claims automatically',async({browser})=>{
  const page=await browser.newPage({userAgent:'WhatsApp iPhone',viewport:{width:375,height:780}});
  await page.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{value:undefined}));
  const state=await setup(page,{signedIn:false});
  await expect(page.getByText('Open in Safari',{exact:true})).toBeVisible();
  await page.getByText('Copy invitation link').click();
  await expect(page.locator('#copy-state input')).toHaveValue('http://127.0.0.1:8096/invite#'+secret);
  expect(state.claims).toBe(0);
  await page.close();
});

for(const [status,title] of Object.entries({lost:'Reopen your invitation',expired:'Invitation expired',revoked:'Invitation withdrawn',used:'Invitation already claimed',removed:'Access no longer available'})){
  test('recover from '+status,async({page})=>{
    const state=await setup(page,{status});
    await expect(page.getByRole('heading',{name:title})).toBeVisible();
    expect(state.claims).toBe(0);
    await expect(page.getByText('Founders')).toHaveCount(0);
  });
}
