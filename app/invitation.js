// Keep the original secret in this document only. The resume selector is useless
// without the API's HttpOnly cookie and survives the single-tab login round trip.
export async function invitationPage({main,api,esc,base,setSession}){
  const params=new URLSearchParams(location.search);
  const token=location.hash.slice(1);
  let resume=token?null:params.get('resume'),id=token?null:params.get('status');
  const embedded=/WhatsApp|FBAN|FBAV|Instagram|Slack|Gmail|; wv\)/i.test(navigator.userAgent);
  const browser=/iPhone|iPad|iPod/i.test(navigator.userAgent)?'Safari':/Android/i.test(navigator.userAgent)?'Chrome':'Safari or Chrome';
  const path=()=>id?'/invite?status='+encodeURIComponent(id):resume?'/invite?resume='+encodeURIComponent(resume):'/invite';
  const save=()=>history.replaceState(null,'',path());
  save();
  let timer,checks=0,waiting=false,busy=false,account;
  const button=(label,action)=>`<button type="button" data-action="${action}">${label}</button>`;
  function render(title,content,recover=false){
    clearTimeout(timer);
    waiting=false;
    main.innerHTML=`<section class="panel invite-card"><div class="eyebrow">Daemons.ai · Invitation</div>
      <h1>${esc(title)}</h1>${content}
      ${recover?`<details ${embedded?'open':''}><summary>Open in ${browser}</summary>
      <p>Messaging apps may use a separate browser. Sign in at app.daemons.ai in ${browser}, then paste the original invitation link into the same browser.</p>
      ${token?button('Copy invitation link','copy'):'<p>Copy the original link from the message your inviter sent you.</p>'}
      <p class="helper" role="status" id="copy-state"></p></details>`:''}
      </section>`;
  }
  function signin(){
    render('You’ve been invited to Daemons',`
      <p>Work with your team and their AI assistants on shared tasks, decisions and knowledge.</p>
      ${params.has('error')?'<p role="alert">Sign-in was interrupted. Try again or open your original link in a regular browser.</p>':''}
      <a class="button" href="${esc(base)}/auth/login?return_to=${encodeURIComponent(path())}">Sign in</a>
      <p class="helper">New to Daemons? Your account will be created when you sign in.</p>`,true);
  }
  function failure(error){
    if(error.status===401)return signin();
    const expired=error.status===410;
    if(error.status===404)return render('Invitation unavailable','<p>Check the link or ask the inviter for a new one. If you switched accounts, sign in with the account that accepted it.</p>');
    render(expired?'Reopen your invitation':'We couldn’t load your invitation',`
      <p role="alert">${expired?'Your browser lost the sign-in request or it expired. Open the original link again.':error.status===429?'Wait a minute before trying again.':'Check your connection and try again. If you already accepted, we’ll check the latest status.'}</p>
      ${expired?'':button('Try again','retry')} <a href="/">Go to Daemons</a>`,true);
  }
  function schedule(){
    clearTimeout(timer);
    if(waiting&&!document.hidden)timer=setTimeout(refresh,Math.min(30000,5000*(1+Math.floor(checks/6))));
  }
  function show(inv){
    const messages={
      revoked:['Invitation withdrawn','The inviter withdrew this invitation. Contact them if you still need access.'],
      expired:['Invitation expired','Ask the inviter for a new link.'],
      used:['Invitation already claimed','Another account has claimed this invitation. Ask for a new link.'],
      removed:['Access no longer available','Contact the person who shared this with you.'],
      own:['This is your invitation','Send the original link to the person you want to invite.']
    };
    const message=messages[inv.status];
    if(message)return render(message[0],`<p>${message[1]}</p><a href="/">Go to Daemons</a>`);
    if(!['pending','claimed','accepted'].includes(inv.status))throw Error('Unexpected invitation');
    const org=inv.kind==='org';
    const detail=`<h2>${esc(inv.name)}</h2><p>Invited by ${esc(inv.inviter||'a teammate')} · ${esc(inv.role)}</p>`;
    if(inv.status==='pending'){
      render('Accept an invitation',`${detail}
        <p>${org?'You’ll join this organization with the role shown above.':'Your role may give you access to existing instructions, tasks, memory and history.'}
        You will have no access until the inviter confirms your identity.</p>
        <p>Signed in as <strong>${esc(account.email||account.id)}</strong></p>
        <div class="actions">${button('Accept invitation','accept')}${button('Use a different account','switch')}</div>`,embedded);
      return;
    }
    id=inv.id;save();
    if(inv.status==='accepted'){
      const href=org?'/?workspace_id='+encodeURIComponent(inv.workspace_id):'/daemons/'+encodeURIComponent(inv.daemon_id);
      render('You’re in!',`${detail}<p>Your access is confirmed.</p>
        <a class="button" href="${href}${org?'&':'?'}invitation=${encodeURIComponent(id)}">Open ${org?'workspace':'Daemon'}</a>`);
    }else{
      if(!waiting)render('Invitation accepted',`${detail}<p id="accept-state" role="status">Waiting for the inviter to confirm your identity.</p>
        <p>You can close this page and check your invitations in the control room later.</p>
        <div class="actions">${button('Check again','retry')}<a href="/">Go to control room</a></div>`);
      waiting=true;schedule();
    }
  }
  async function refresh(){
    if(busy)return;
    busy=true;
    try{
      if(!resume&&!id){
        if(!token)return render('Open the complete invitation link','<p>Use the original link from your inviter, including everything after the #.</p>');
        const result=await api('invitations/prepare',{method:'POST',body:JSON.stringify({token,embedded})});
        resume=result.resume;save();
      }
      const session=await api('session');
      account=session.account;setSession(session);
      const inv=await api(id?'invitations/'+encodeURIComponent(id)+'/status':'invitations/current?resume='+encodeURIComponent(resume));
      checks++;show(inv);
    }catch(error){failure(error);}
    finally{busy=false;}
  }
  main.onclick=async e=>{
    const action=e.target.dataset.action;
    if(action==='copy'){
      const url=location.origin+'/invite#'+token,notice=main.querySelector('#copy-state');
      try{await navigator.clipboard.writeText(url);notice.textContent='Invitation link copied.';}
      catch{const input=document.createElement('input');input.readOnly=true;input.value=url;notice.textContent='Select and copy this link.';notice.append(input);input.select();}
    }
    if(action==='retry')return refresh();
    if(busy||!['accept','switch'].includes(action))return;
    busy=true;e.target.disabled=true;
    try{
      if(action==='switch'){
        const logout=await api('logout',{method:'POST',body:JSON.stringify({return_to:path()})});
        location.assign(logout.logout_url);return;
      }
      show(await api('invitations/claim',{method:'POST',body:JSON.stringify({resume})}));
    }catch(error){
      if(error.status===409){busy=false;return refresh();}
      failure(error);
    }finally{busy=false;}
  };
  document.addEventListener('visibilitychange',()=>{
    clearTimeout(timer);
    if(waiting&&!document.hidden)refresh();
  });
  await refresh();
}

export async function invitationInbox({main,api,esc}){
  const {waiting=[],confirm=[]}=await api('invitations');
  if(!waiting.length&&!confirm.length)return;
  const section=document.createElement('section');
  section.className='panel';
  section.innerHTML=`<h2>Invitations</h2>
    ${confirm.map(i=>`<p><a href="${i.daemon_id?'/daemons/'+esc(i.daemon_id)+'#sharing':'/workspaces/'+esc(i.workspace_id)}">Review ${i.daemon_id?'Daemon':'workspace'} invitation</a> · Needs your confirmation</p>`).join('')}
    ${waiting.map(i=>`<p><a href="/invite?status=${esc(i.id)}">${esc(i.name||'Shared invitation')}</a> · ${i.status==='accepted'?'Access confirmed':'Waiting for confirmation'}</p>`).join('')}`;
  main.querySelector('.room-heading')?.after(section);
}
