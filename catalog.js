/* Catalogue: category from ?k= &s=, search ?q=, filters ?min= &max= &b= &kw= (kept in the address so a filtered list can be shared) */
(function(){
  var P=[],cat='',sub='',q='',sort='',only=false,min=0,max=0,brands=[],kw=0,shown=0,STEP=36,list=[];
  var $=function(id){return document.getElementById(id)},grid=$('grid'),more=$('more');
  var SHORT={'Porealtaat ja kylpytynnyrit':'Porealtaat'};
  function slug(s){return s.toLowerCase().replace(/ä/g,'a').replace(/ö/g,'o').replace(/å/g,'a').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')}
  function el(t,c,x){var e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e}
  function price(p){return window.SK_PRICE?window.SK_PRICE(p):p.p}
  function fits(p,k){return p.kw&&p.kw.some(function(x){return x>=k*.95&&x<=k*1.3})}
  function inCat(p){return(!cat||p.c===cat)&&(!sub||p.s===sub)}
  function apply(){
    list=(q?SK.search(P,q):P).filter(function(p){var c=price(p);return inCat(p)&&(!only||p.a)&&(!min||c>=min)&&(!max||c<=max)&&(!brands.length||brands.indexOf(p.b)>=0)&&(!kw||fits(p,kw))});
    if(sort==='pa')list.sort(function(a,b){return price(a)-price(b)});else if(sort==='pd')list.sort(function(a,b){return price(b)-price(a)});else if(sort==='n')list.sort(function(a,b){return a.n.localeCompare(b.n,'fi')});
    else if(!q)list=list.map(function(p,i){return[p,i]}).sort(function(a,b){return(b[0].a-a[0].a)||(ORDER.indexOf(a[0].c)-ORDER.indexOf(b[0].c))||(a[1]-b[1])}).map(function(x){return x[0]});
    grid.textContent='';shown=0;page();$('count').textContent=list.length+(list.length===1?' tuote':' tuotetta')+(q?' haulla ”'+q+'”':'');
    if(!list.length){var n=el('div','nores','Näillä rajauksilla ei löytynyt tuotteita.'),b=el('button','btn line','Poista rajaukset');b.type='button';b.addEventListener('click',reset);n.appendChild(el('br'));n.appendChild(b);grid.appendChild(n)}
    chips();url()}
  function page(){var fr=document.createDocumentFragment();list.slice(shown,shown+STEP).forEach(function(p){fr.appendChild(SK.card(p))});grid.appendChild(fr);shown+=STEP;more.style.display=shown<list.length?'':'none'}
  function reset(){min=max=kw=0;brands=[];only=false;q='';$('q').value=$('pmin').value=$('pmax').value='';$('instock').checked=false;facets();apply()}
  function chips(){var a=$('active');a.textContent='';function add(t,f){var b=el('button',null,t);b.type='button';b.setAttribute('aria-label','Poista rajaus: '+t);b.addEventListener('click',function(){f();facets();apply()});a.appendChild(b)}
    if(min)add('Vähintään '+min+' €',function(){min=0;$('pmin').value=''});if(max)add('Enintään '+max+' €',function(){max=0;$('pmax').value=''});if(kw)add('Teho noin '+String(kw).replace('.',',')+' kW',function(){kw=0});
    brands.slice().forEach(function(x){add(x,function(){brands.splice(brands.indexOf(x),1)})});if(only)add('Varastossa',function(){only=false;$('instock').checked=false})}
  function url(){var u=new URL(location.href),s=u.searchParams;function st(k,v){if(v)s.set(k,v);else s.delete(k)}st('q',q);st('min',min);st('max',max);st('kw',kw);st('b',brands.join('|'));try{history.replaceState(null,'',u)}catch(e){}}
  function facets(){
    var n={},pool=(q?SK.search(P,q):P).filter(inCat);pool.forEach(function(p){if(p.b)n[p.b]=(n[p.b]||0)+1});var bx=$('brands');bx.textContent='';var ks=Object.keys(n).sort(function(a,b){return a.localeCompare(b,'fi')});$('brandbox').hidden=ks.length<2;
    ks.forEach(function(x){var l=el('label'),i=el('input');i.type='checkbox';i.checked=brands.indexOf(x)>=0;i.addEventListener('change',function(){if(i.checked)brands.push(x);else brands.splice(brands.indexOf(x),1);apply()});l.appendChild(i);l.appendChild(el('span',null,x));l.appendChild(el('small',null,n[x]));bx.appendChild(l)});
    var hot=pool.filter(function(p){return p.kw}).length>3;$('kwbox').hidden=!(hot&&cat==='Kiukaat');var kb=$('kws');kb.textContent='';
    [3.5,4.5,6,7.5,9,10.5,13,17].forEach(function(k){var b=el('button',null,String(k).replace('.',',')+' kW');b.type='button';b.setAttribute('aria-pressed',kw===k);b.addEventListener('click',function(){kw=kw===k?0:k;facets();apply()});kb.appendChild(b)})}
  function setup(){
    var u=new URLSearchParams(location.search),k=u.get('k')||'',s=u.get('s')||'';q=u.get('q')||'';min=+u.get('min')||0;max=+u.get('max')||0;kw=+u.get('kw')||0;brands=(u.get('b')||'').split('|').filter(Boolean);
    ORDER.forEach(function(c){if(slug(c)===k)cat=c});
    if(cat)P.forEach(function(p){if(p.c===cat&&p.s&&slug(p.s)===s)sub=p.s});
    $('q').value=q;if(min)$('pmin').value=min;if(max)$('pmax').value=max;
    var t=$('ttl'),d=$('tdesc'),cr=$('crumb');
    if(cat){t.textContent=sub||cat;d.textContent=CATS[cat].d;document.title=(sub||cat)+' · Saunakeskus';$('cimg').src='img/ui/k-'+slug(cat)+'.webp';
      cr.textContent=' / ';var a=el('a',null,cat);a.href='tuotteet.html?k='+slug(cat);cr.appendChild(a);if(sub)cr.appendChild(document.createTextNode(' / '+sub));
      document.querySelectorAll('.cnav .it>a').forEach(function(x){if(x.getAttribute('href')==='tuotteet.html?k='+slug(cat))x.classList.add('on')})}
    else if(q){t.textContent='Hakutulokset';d.textContent='Haku: ”'+q+'”'}
    document.querySelectorAll('.side a[data-c]').forEach(function(a){if(a.dataset.c===cat&&!sub){a.classList.add('on');a.setAttribute('aria-current','page')}});
    document.querySelectorAll('.side ul[data-sub]').forEach(function(ul){if(ul.dataset.sub===cat)ul.hidden=false});
    document.querySelectorAll('.side a[data-s]').forEach(function(a){if(sub&&a.dataset.s===sub)a.classList.add('on')});
    var pills=$('pills');function pill(t,h,on){var a=el('a','pill'+(on?' on':''),t);a.href=h;pills.appendChild(a);if(on)requestAnimationFrame(function(){pills.scrollLeft=a.offsetLeft-pills.offsetLeft-20})}
    if(cat){var subs={};P.forEach(function(p){if(p.c===cat&&p.s)subs[p.s]=1});pill('Kaikki','tuotteet.html?k='+slug(cat),!sub);
      Object.keys(subs).sort(function(a,b){return a.localeCompare(b,'fi')}).forEach(function(x){pill(x,'tuotteet.html?k='+slug(cat)+'&s='+slug(x),x===sub)})}
    else ORDER.forEach(function(c){pill(SHORT[c]||c,'tuotteet.html?k='+slug(c),false)});
    facets();apply()}
  var tm;function later(f){return function(e){clearTimeout(tm);var v=e.target.value;tm=setTimeout(function(){f(v);apply()},180)}}
  $('q').addEventListener('input',later(function(v){q=v.trim();facets()}));
  $('pmin').addEventListener('input',later(function(v){min=parseInt(v.replace(/\s/g,''),10)||0}));$('pmax').addEventListener('input',later(function(v){max=parseInt(v.replace(/\s/g,''),10)||0}));
  $('sort').addEventListener('change',function(e){sort=e.target.value;apply()});
  $('instock').addEventListener('change',function(e){only=e.target.checked;apply()});
  more.addEventListener('click',page);
  document.addEventListener('sk-live',function(){if(P.length&&(min||max))apply()});
  var side=$('side');function sheet(o){side.classList.toggle('on',o);document.body.style.overflow=o?'hidden':'';if(o)side.querySelector('.x').focus();else $('fopen').focus({preventScroll:true})}
  $('fopen').addEventListener('click',function(){sheet(true)});side.querySelectorAll('[data-fclose]').forEach(function(b){b.addEventListener('click',function(){sheet(false)})});
  document.addEventListener('keydown',function(e){if(e.key==='Escape'&&side.classList.contains('on'))sheet(false)});
  SK.products().then(function(d){P=d;setup()});
})();
