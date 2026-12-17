const plans=[['Free',2,0],['Plus',5,1999],['Pro',12,3999],['Team',30,7999],['Business',70,15999],['Scale',150,29999],['Enterprise',Infinity,null]];
const groups=document.querySelector('#groups');
let annual=false;
const price=cents=>cents===null?'Contact us':cents===0?'$0':'$'+(cents*(annual?10:1)/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
function render(){
  const rows=[...groups.children];
  const valid=rows.every(row=>[...row.querySelectorAll('input')].every(x=>x.validity.valid));
  const units=rows.reduce((sum,row)=>sum+row.children[0].querySelector('input').valueAsNumber*row.children[1].querySelector('input').valueAsNumber,0);
  const best=valid&&plans.find(([,limit])=>limit>=units);
  const period=annual?'year':'month';
  document.querySelector('output').textContent=valid?
    `${units} unit${units===1?'':'s'} · ${best[0]} · ${price(best[2])}${best[2]?'/'+period:''}`:'Enter whole numbers from 1 to 10,000.';
  document.querySelector('#tiers').innerHTML=plans.map(([name,limit,cents])=>`
    <article class="${best&&best[0]===name?'fit':''}">
      <h3>${name}</h3><p>${Number.isFinite(limit)?limit+' units':'Custom capacity'}</p>
      <strong>${price(cents)}</strong>${cents?' / '+period:''}
      ${best&&best[0]===name?'<p class="match">Fits your estimate</p>':''}
      ${cents===null?'<a href="/contact/">Talk to us ↗</a>':cents===0?'<a href="https://app.daemons.ai/">Start free ↗</a>':''}
    </article>`).join('');
}
function add(){
  const row=document.createElement('div');
  row.innerHTML=['Daemons','People per Daemon'].map(name=>`<label>${name}<input type="number" min="1" max="10000" required value="1"></label>`).join('');
  if(groups.children.length){
    const remove=document.createElement('button');
    remove.textContent='Remove';
    remove.onclick=()=>{row.remove();render();};
    row.append(remove);
  }
  groups.append(row);render();
}
groups.oninput=render;
document.querySelector('#add').onclick=add;
for(const button of document.querySelectorAll('[data-period]'))button.onclick=()=>{
  annual=button.dataset.period==='year';
  for(const b of document.querySelectorAll('[data-period]'))b.setAttribute('aria-pressed',String(b===button));
  render();
};
add();
