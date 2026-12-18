export async function billingPage({main,api,esc,notify}){
  const draw=data=>{
    const {plan_name,interval,status,used,limit,current_period_end,cancel_at_period_end,enforced}=data;
    const cents={month:{Plus:1999,Pro:3999,Team:7999,Business:15999,Scale:29999},year:{Plus:19990,Pro:39990,Team:79990,Business:159990,Scale:299990}}[interval]?.[plan_name];
    const price=cents?new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(cents/100):'';
    const available=Math.max(0,limit-used);
    const date=current_period_end?new Date(current_period_end).toLocaleDateString(undefined,{dateStyle:'medium'}):'';
    const warning=used>limit?'You are over your allowance. Existing work and access are preserved.'
      :used===limit?'You have used all your units.':used>=limit*.8?'You are approaching your plan limit.':'';
    const transfer=(workspace,request,action,label,units)=>`<button class="secondary" data-ws="${esc(workspace)}" data-request="${esc(request)}" data-action="${action}" data-units="${units}">${label}</button>`;
    main.innerHTML=`<div class="eyebrow">Account billing</div><h1>${esc(plan_name)} plan</h1>
      <p>${price} ${interval==='year'?'Annual':interval==='month'?'Monthly':''}
      ${status==='past_due'?'Payment retry pending.':status==='suspended'?'Paid access suspended.':date?(cancel_at_period_end?'Paid access ends ':'Next renewal ')+esc(date):''}</p>
      <section class="panel"><h2>${used} of ${limit} units used</h2>
      <progress aria-label="Units used" value="${Math.min(limit,used)}" max="${limit}"></progress>
      <p>${available} available across all workspaces you sponsor.</p>
      ${warning?`<p role="status"><strong>${warning}</strong> ${enforced&&used>=limit?'Reduce access before adding people or Daemons.':''}</p>`:''}
      ${enforced?'':'<p class="helper">Preview only. Usage limits are currently off.</p>'}
      <p>Paid checkout is coming soon. <a href="https://daemons.ai/pricing/">Compare plans and prices ↗</a></p></section>
      ${data.requests.length?`<section class="panel"><h2>Sponsorship requests</h2>
      <p>Accepting covers this workspace’s current and future usage from your allowance. It gives you no additional access to its contents.</p>
      ${data.requests.map(r=>`<article><h3>${esc(r.name)} · ${r.used} units</h3><div class="actions">${transfer(r.workspace_id,r.id,'accept','Accept sponsorship',r.used)}${transfer(r.workspace_id,r.id,'cancel','Decline',r.used)}</div></article>`).join('')}</section>`:''}
      <section class="panel"><h2>Workspaces you sponsor</h2>
      <p>Each person with access to a Daemon uses one unit, including viewers. Connected AI assistants use none.</p>
      ${data.workspaces.map(w=>`<article class="billing-row"><h3>${esc(w.name)} · ${w.used} units</h3>
      ${w.kind==='personal'?'':w.pending_transfer?transfer(w.id,w.pending_transfer,'cancel','Cancel transfer',0):
      `<details><summary>Transfer sponsorship</summary><p>The recipient will see the workspace name and usage. You remain responsible until they accept. Access and ownership stay unchanged.</p>
      <form data-offer="${esc(w.id)}"><label>Recipient’s Daemons email<input required type="email" name="email"></label><button>Offer transfer</button></form></details>`}</article>`).join('')}</section>`;
    const change=async(button,body)=>{
      button.disabled=true;
      try{draw(await api('billing/sponsorship',{method:'POST',body:JSON.stringify(body)}));notify('Sponsorship updated.');}
      catch(error){button.disabled=false;notify(error.message);}
    };
    for(const b of main.querySelectorAll('[data-request]'))b.onclick=()=>{
      const {ws,action,request,units}=b.dataset;
      change(b,{workspace_id:ws,request_id:request,operation:action,expected_units:Number(units)});
    };
    for(const form of main.querySelectorAll('[data-offer]'))form.onsubmit=e=>{
      e.preventDefault();
      change(form.querySelector('button'),{operation:'offer',email:new FormData(form).get('email'),workspace_id:form.dataset.offer});
    };
  };
  draw(await api('billing'));
}
