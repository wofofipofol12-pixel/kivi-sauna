(function(){
  var P=[],cat='',sub='',q='',sort='',only=false,shown=0,STEP=36,list=[];
  var $=function(id){return document.getElementById(id)};
  var grid=$('grid'),more=$('more'),cnt=$('count');
  function slug(s){return s.toLowerCase().replace(/ä/g,'a').replace(/ö/g,'o').replace(/å/g,'a').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')}
  function el(t,c,x){var e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e}
  function card(p){
    var a=el('a','pcard');a.href='tuote/'+encodeURIComponent(p.h)+'.html';
    var f=el('div','ph'),im=el('img');im.loading='lazy';im.src='img/p/'+encodeURIComponent(p.h)+'/1.webp';im.alt=p.n;im.width=400;im.height=400;f.appendChild(im);
    if(!p.a)f.appendChild(el('span','tag no','Tilapäisesti loppu'));if(p.i)f.appendChild(el('span','tag ins','Sis. asennus · 10 v takuu'));
    a.appendChild(f);a.appendChild(el('p','pb',p.b));a.appendChild(el('h3',null,p.n));
    var pr=el('p','pp');if(p.f)pr.appendChild(el('small',null,'alkaen '));pr.appendChild(document.createTextNode(SK.fmt(p.p)));a.appendChild(pr);return a}
  function apply(){
    var qq=q.toLowerCase();
    list=P.filter(function(p){return(!cat||p.c===cat)&&(!sub||p.s===sub)&&(!only||p.a)&&(!qq||(p.n+' '+p.b+' '+p.s).toLowerCase().indexOf(qq)>=0)});
    if(sort==='pa')list.sort(function(a,b){return a.p-b.p});else if(sort==='pd')list.sort(function(a,b){return b.p-a.p});else if(sort==='n')list.sort(function(a,b){return a.n.localeCompare(b.n,'fi')});
    else list.sort(function(a,b){return(b.a-a.a)||(ORDER.indexOf(a.c)-ORDER.indexOf(b.c))});
    grid.textContent='';shown=0;page();cnt.textContent=list.length+' tuotetta'+(q?' haulla ”'+q+'”':'')}
  function page(){var fr=document.createDocumentFragment();list.slice(shown,shown+STEP).forEach(function(p){fr.appendChild(card(p))});grid.appendChild(fr);shown+=STEP;more.style.display=shown<list.length?'':'none'}
  function setup(){
    var u=new URLSearchParams(location.search),k=u.get('k')||'',s=u.get('s')||'';q=u.get('q')||'';
    ORDER.forEach(function(c){if(slug(c)===k)cat=c});
    if(cat)P.forEach(function(p){if(p.c===cat&&p.s&&slug(p.s)===s)sub=p.s});
    $('q').value=q;
    var t=$('ttl'),d=$('tdesc'),cr=$('crumb');
    if(cat){t.textContent=sub||cat;d.textContent=sub?cat+' · '+CATS[cat].d:CATS[cat].d;document.title=(sub||cat)+' · Saunakeskus';
      cr.textContent=' / ';var a=el('a',null,cat);a.href='tuotteet.html?k='+slug(cat);cr.appendChild(a);if(sub)cr.appendChild(document.createTextNode(' / '+sub))}
    else if(q){t.textContent='Hakutulokset';d.textContent='Haku: ”'+q+'”'}
    $('ctiles').style.display=(!cat&&!q)?'':'none';
    document.querySelectorAll('.side a[data-c]').forEach(function(a){if(a.dataset.c===cat&&!sub)a.classList.add('on')});
    document.querySelectorAll('.side ul[data-sub]').forEach(function(ul){if(ul.dataset.sub===cat)ul.hidden=false});
    document.querySelectorAll('.side a[data-s]').forEach(function(a){if(sub&&a.dataset.s===sub)a.classList.add('on')});
    var pills=$('pills');
    if(cat){var subs={};P.forEach(function(p){if(p.c===cat&&p.s)subs[p.s]=1});
      var all=el('a','pill'+(sub?'':' on'),'Kaikki');all.href='tuotteet.html?k='+slug(cat);pills.appendChild(all);
      Object.keys(subs).sort().forEach(function(x){var a=el('a','pill'+(x===sub?' on':''),x);a.href='tuotteet.html?k='+slug(cat)+'&s='+slug(x);pills.appendChild(a)})}
    else{ORDER.forEach(function(c){var a=el('a','pill',c);a.href='tuotteet.html?k='+slug(c);pills.appendChild(a)})}
    apply()}
  $('q').addEventListener('input',function(e){q=e.target.value;apply()});
  $('sort').addEventListener('change',function(e){sort=e.target.value;apply()});
  $('instock').addEventListener('change',function(e){only=e.target.checked;apply()});
  more.addEventListener('click',page);
  fetch('products.json').then(function(r){return r.json()}).then(function(d){P=d;setup()});
})();
