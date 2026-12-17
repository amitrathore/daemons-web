import {test,expect} from '@playwright/test';
const first='11111111-1111-4111-8111-111111111111',release='22222222-2222-4222-8222-222222222222',incident='33333333-3333-4333-8333-333333333333',conn='12345678-1000-4000-8000-000000000001',req='44444444-4444-4444-8444-444444444444';

async function fixture(page){
 const state={adds:[],decisions:[],requests:[{id:req,daemon_id:incident,requested_name:'Incident Scribe',reason:'User asked for the incident log'}],
  daemons:[{id:first,draft:{name:'Hey108 Cofounder Finder'}},{id:release,draft:{name:'Release Captain'}},{id:incident,draft:{name:'Incident Scribe'}}],
  row:{id:conn,short_id:'123456781',daemon_ids:[first],scopes:['daemons:read'],assistant:{name:'Muse'},client_name:'Muse',revoked:false,expires_at:'2099-01-01',created_at:'2026-11-01',last_seen_at:'2026-12-01',label:null,label_revision:0,pending_requests:1}};
 await page.route('https://api.daemons.ai/v1/**',async route=>{const r=route.request(),p=new URL(r.url()).pathname.slice(4);let data;
  if(p==='session')data={account:{email:'owner@example.test'},csrf:'csrf'};
  else if(p==='daemons')data=state.daemons;
  else if(p==='connections')data=[state.row];
  else if(p===`connections/${conn}/daemons`&&r.method()==='GET')data={connection_id:conn,workspaces:state.groups,requests:state.requests,available:state.daemons.filter(d=>!state.row.daemon_ids.includes(d.id)).map(d=>({id:d.id,name:d.draft.name,access_role:'manager',needs_manager_approval:false}))};
  else if(p===`connections/${conn}/daemons`){const body=r.postDataJSON();expect(r.headers()['x-csrf-token']).toBe('csrf');state.adds.push(body);state.row.daemon_ids=[...state.row.daemon_ids,...(body.daemon_ids||[])];data={};}
  else if(p===`connections/${conn}/requests`){const body=r.postDataJSON();state.decisions.push(body);state.requests=[];state.row.pending_requests=0;if(body.approve)state.row.daemon_ids=[...state.row.daemon_ids,incident];data={};}
  else throw Error(p);
  await route.fulfill({json:data});});
 return state;
}

test('add Daemons to a connection without reconnecting, and approve the assistant’s request',async({page})=>{
 const state=await fixture(page);await page.goto('/connections?group=connection');
 const card=page.locator(`[data-connection="${conn}"]`);
 await expect(card.getByText('1 access request waiting')).toBeVisible();
 await card.getByText('Add Daemons',{exact:false}).click();
 await expect(card.getByText('Requested by the assistant')).toBeVisible();
 await expect(card.getByText('User asked for the incident log')).toBeVisible();
 await card.getByRole('checkbox',{name:'Release Captain'}).check();
 await card.getByRole('button',{name:'Add selected'}).click();
 await expect(page.getByText('Daemon added to this connection.')).toBeVisible();
 expect(state.adds).toEqual([{daemon_ids:[release]}]);
 await card.getByText('Add Daemons',{exact:false}).click();
 await card.getByRole('button',{name:'Approve'}).click();
 await expect(page.getByText('Request approved.')).toBeVisible();
 expect(state.decisions).toEqual([{request_id:req,approve:true}]);
 await expect(card.getByText('access request waiting')).toHaveCount(0);
 await card.getByText('Permissions and Daemons').click();
 await expect(card.getByRole('link',{name:'Incident Scribe'})).toBeVisible();
 await expect(card.getByRole('link',{name:'Release Captain'})).toBeVisible();
});

test('creation and removal change only the chosen workspace',async({page})=>{
 const state=await fixture(page);
 state.groups=[{id:'team',kind:'org',name:'Launch',eligible:true,selected:true,create:false}];
 await page.goto('/connections?group=connection');
 const card=page.locator(`[data-connection="${conn}"]`);
 await card.locator('[data-add-daemons] summary').click();
 await card.getByText('Allow creation').click();
 await expect(page.getByText('Workspace access updated.')).toBeVisible();
 await card.locator('[data-add-daemons] summary').click();
 page.once('dialog',dialog=>dialog.accept());
 await card.getByText('Remove workspace access').click();
 await expect.poll(()=>state.adds).toEqual([{workspace_id:'team',create:true},{workspace_id:'team',remove_workspace:true}]);
});
