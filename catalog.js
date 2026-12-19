(function(){
  var P=[],cat='',sub='',q='',sort='',only=false,shown=0,STEP=48,list=[];
  var grid=document.getElementById('grid'),more=document.getElementById('more'),cnt=document.getElementById('count'),subSel=document.getElementById('sub');
  function slug(s){return s.toLowerCase().replace(/ä/g,'a').replace(/ö/g,'o').replace(/å/g,'a').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')}
  function fmt(p){var s=p.toFixed(2).replace('.',',');s=s.replace(/\B(?=(\d{3})+(?!\d))/g,'\u00a0');return s+'\u00a0€'}
  function card(p){
    var a=document.createElement('a');a.className='pcard';a.href='tuote/'+encodeURIComponent(p.h)+'.html';
    var f=document.createElement('div');f.className='ph';var im=document.createElement('img');im.loading='lazy';im.src='img/p/'+encodeURIComponent(p.h)+'/1.webp';im.alt=p.n;im.width=400;im.height=400;f.appendChild(im);
    if(!p.a){var t=document.createElement('span');t.className='tag';t.textContent='Tilapäisesti loppu';f.appendChild(t)}
    var b=document.createElement('p');b.className='pb';b.textContent=p.b;
    var n=document.createElement('h3');n.textContent=p.n;
    var pr=document.createElement('p');pr.className='pp';pr.textContent=(p.f?'alkaen ':'')+fmt(p.p);
    a.appendChild(f);a.appendChild(b);a.appendChild(n);a.appendChild(pr);return a}
  function subs(){subSel.length=1;var s={};P.forEach(function(p){if(p.c===cat&&p.s)s[p.s]=1});Object.keys(s).sort().forEach(function(k){var o=document.createElement('option');o.value=k;o.textContent=k;subSel.appendChild(o)});subSel.style.display=cat?'':'none'}
  function apply(){
    var qq=q.toLowerCase();
    list=P.filter(function(p){return(!cat||p.c===cat)&&(!sub||p.s===sub)&&(!only||p.a)&&(!qq||(p.n+' '+p.b).toLowerCase().indexOf(qq)>=0)});
    if(sort==='pa')list.sort(function(a,b){return a.p-b.p});else if(sort==='pd')list.sort(function(a,b){return b.p-a.p});else if(sort==='n')list.sort(function(a,b){return a.n.localeCompare(b.n,'fi')});
    grid.textContent='';shown=0;page();cnt.textContent=list.length+' tuotetta'}
  function page(){var fr=document.createDocumentFragment();list.slice(shown,shown+STEP).forEach(function(p){fr.appendChild(card(p))});grid.appendChild(fr);shown+=STEP;more.style.display=shown<list.length?'':'none'}
  function setCat(c){cat=c;sub='';document.querySelectorAll('.chip').forEach(function(b){b.classList.toggle('on',b.dataset.c===c)});subs();apply()}
  document.getElementById('chips').addEventListener('click',function(e){var b=e.target.closest('.chip');if(!b)return;setCat(b.dataset.c);history.replaceState(null,'',b.dataset.c?'?k='+slug(b.dataset.c):'tuotteet.html')});
  subSel.addEventListener('change',function(){sub=subSel.value;apply()});
  document.getElementById('q').addEventListener('input',function(e){q=e.target.value;apply()});
  document.getElementById('sort').addEventListener('change',function(e){sort=e.target.value;apply()});
  document.getElementById('instock').addEventListener('change',function(e){only=e.target.checked;apply()});
  more.addEventListener('click',page);
  fetch('products.json').then(function(r){return r.json()}).then(function(d){P=d;
    var u=new URLSearchParams(location.search),k=u.get('k'),c='';
    if(k)document.querySelectorAll('.chip').forEach(function(b){if(b.dataset.c&&slug(b.dataset.c)===k)c=b.dataset.c});
    if(u.get('q')){q=u.get('q');document.getElementById('q').value=q}
    setCat(c)});
})();
