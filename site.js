(function(){
var b=document.getElementById('burger');
var hdr=document.getElementById('nav'),B=document.body;
function navTop(){B.style.setProperty('--navtop',Math.max(0,Math.round(hdr.getBoundingClientRect().bottom))+'px')}
b&&b.addEventListener('click',function(){navTop();var o=B.classList.toggle('open');b.setAttribute('aria-expanded',o);b.setAttribute('aria-label',o?'Sulje valikko':'Avaa valikko')});
document.querySelectorAll('.cnav .tg').forEach(function(t){t.addEventListener('click',function(){var o=t.parentNode.classList.toggle('x');t.setAttribute('aria-expanded',o)})});
function onScroll(){B.classList.toggle('scrolled',scrollY>80)}
addEventListener('scroll',onScroll,{passive:true});onScroll();
var io=new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting){e.target.classList.add('in-view');io.unobserve(e.target)}})},{threshold:.12,rootMargin:'0px 0px -30px 0px'});
document.querySelectorAll('.rv').forEach(function(el){io.observe(el)});
/* ---- cart ---- */
var K='sk_cart';
function get(){try{return JSON.parse(localStorage.getItem(K))||[]}catch(e){return[]}}
function put(c){localStorage.setItem(K,JSON.stringify(c));render()}
function fmt(p){var s=p.toFixed(2).replace('.',',');return s.replace(/\B(?=(\d{3})+(?!\d))/g,'\u00a0')+'\u00a0€'}
var root=document.querySelector('[data-root]');var R=root?root.getAttribute('data-root'):'';
window.SK={get:get,put:put,fmt:fmt,root:R,add:function(it,q){var c=get(),f=c.filter(function(x){return (x.s||x.h)===(it.s||it.h)})[0];if(f)f.q+=q;else{it.q=q;c.push(it)}put(c);open();document.querySelectorAll('.cartbtn').forEach(function(x){x.classList.remove('hit');void x.offsetWidth;x.classList.add('hit')})}};
var dr=document.getElementById('drawer');
var back=null;
function open(){if(dr){if(!dr.classList.contains('open'))back=document.activeElement;dr.classList.add('open');dr.setAttribute('aria-hidden','false');dr.querySelector('.x').focus({preventScroll:true})}}
function close(){if(dr&&dr.classList.contains('open')){if(back&&back.focus)back.focus({preventScroll:true});dr.classList.remove('open');dr.setAttribute('aria-hidden','true')}}
document.querySelectorAll('[data-cart]').forEach(function(x){x.addEventListener('click',function(e){e.preventDefault();open()})});
dr&&dr.addEventListener('click',function(e){if(e.target.closest('.x')||e.target.classList.contains('sh'))close()});
dr&&dr.addEventListener('keydown',function(e){if(e.key!=='Tab')return;var f=[].filter.call(dr.querySelectorAll('button,a[href]'),function(x){return x.offsetParent}),a=f[0],z=f[f.length-1];if(e.shiftKey&&document.activeElement===a){e.preventDefault();z.focus()}else if(!e.shiftKey&&document.activeElement===z){e.preventDefault();a.focus()}});
document.addEventListener('keydown',function(e){if(e.key==='Escape'){close();if(B.classList.contains('open'))b.click()}});
function line(it){
  var d=document.createElement('div');d.className='ci';
  var im=document.createElement('img');im.src=R+'img/p/'+encodeURIComponent(it.h)+'/1.webp';im.alt='';d.appendChild(im);
  var m=document.createElement('div');var nm=document.createElement('div');nm.className='nm';nm.textContent=it.n;m.appendChild(nm);
  var q=document.createElement('div');q.className='q';
  var mi=document.createElement('button');mi.type='button';mi.textContent='−';mi.setAttribute('aria-label','Vähennä');
  var qs=document.createElement('span');qs.textContent=it.q+'\u00a0kpl';
  var pl=document.createElement('button');pl.type='button';pl.textContent='+';pl.setAttribute('aria-label','Lisää');
  var rm=document.createElement('button');rm.type='button';rm.className='rm';rm.textContent='Poista';
  mi.addEventListener('click',function(){var c=get();c.forEach(function(x){if((x.s||x.h)===(it.s||it.h))x.q=Math.max(1,x.q-1)});put(c)});
  pl.addEventListener('click',function(){var c=get();c.forEach(function(x){if((x.s||x.h)===(it.s||it.h))x.q+=1});put(c)});
  rm.addEventListener('click',function(){put(get().filter(function(x){return (x.s||x.h)!==(it.s||it.h)}))});
  q.appendChild(mi);q.appendChild(qs);q.appendChild(pl);q.appendChild(rm);m.appendChild(q);d.appendChild(m);
  var p=document.createElement('div');p.className='cp';p.textContent=(it.f?'alk. ':'')+fmt(it.p*it.q);d.appendChild(p);return d}
function render(){
  var c=get(),n=0,t=0;c.forEach(function(x){n+=x.q;t+=x.p*x.q});
  document.querySelectorAll('.cartbtn .n').forEach(function(e){e.textContent=n?n:'';if(n)e.removeAttribute('data-z');else e.setAttribute('data-z','')});
  document.querySelectorAll('[data-items]').forEach(function(box){box.textContent='';if(!c.length){var p=document.createElement('p');p.className='empty';p.textContent='Ostoskori on tyhjä.';box.appendChild(p)}c.forEach(function(x){box.appendChild(line(x))})});
  document.querySelectorAll('[data-cnt]').forEach(function(e){e.textContent=n+(n===1?' tuote':' tuotetta')});
  document.querySelectorAll('[data-total]').forEach(function(e){e.textContent=fmt(t)});
  document.querySelectorAll('[data-need]').forEach(function(e){e.style.display=c.length?'':'none'});
  var ta=document.getElementById('tilaus-tuotteet');if(ta){ta.value=c.map(function(x){return x.q+' × '+x.n+' ('+x.s+') '+(x.f?'alkaen ':'')+fmt(x.p)}).join('\n')}
  var tt=document.getElementById('tilaus-summa');if(tt)tt.value=fmt(t);
}
render();
var bb=document.getElementById('buy');
if(bb){var qi=document.getElementById('qty');
  document.querySelectorAll('.qty button').forEach(function(x){x.addEventListener('click',function(){qi.value=Math.max(1,(parseInt(qi.value,10)||1)+(+x.dataset.d))})});
  bb.addEventListener('click',function(){var d=bb.dataset;SK.add({h:d.h,n:d.n,p:+d.p,f:d.f==='1',s:d.s,c:d.c?+d.c:undefined},Math.max(1,parseInt(qi.value,10)||1))})}
/* ---- product gallery + full-screen view ---- */
var th=[].slice.call(document.querySelectorAll('.th')),pim=document.getElementById('pimg'),pmain=pim&&pim.closest('.main'),cur=0;
var bento=document.querySelector('.bento');
function show(i){if(!th.length)return;if(bento){cur=(i+th.length)%th.length;var b=document.querySelector('.lb img');if(b)b.src=th[cur].dataset.src;return}cur=(i+th.length)%th.length;var x=th[cur];pim.src=x.dataset.src;pmain.className='main '+(x.dataset.fit||'');th.forEach(function(y){y.classList.toggle('on',y===x)});var l=document.querySelector('.lb img');if(l)l.src=x.dataset.src}
th.forEach(function(x,i){x.addEventListener('click',function(){show(i);if(bento)zoom(x.dataset.src)})});
var ARR=function(d){return '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+d+'"/></svg>'};
if(pmain&&!bento)pmain.addEventListener('click',function(){zoom(pim.src)});
function zoom(src){
  var d=document.createElement('dialog');d.className='lb';d.setAttribute('aria-label','Tuotekuva');
  var i=document.createElement('img');i.src=src;i.alt=pim.alt;d.appendChild(i);
  [['c','Sulje','m6 6 12 12M18 6 6 18',function(){d.close()}]].concat(th.length>1?[['p','Edellinen kuva','M15 5 8 12l7 7',function(){show(cur-1)}],['nx','Seuraava kuva','m9 5 7 7-7 7',function(){show(cur+1)}]]:[]).forEach(function(q){var k=document.createElement('button');k.type='button';k.className=q[0];k.setAttribute('aria-label',q[1]);k.innerHTML=ARR(q[2]);k.addEventListener('click',q[3]);d.appendChild(k)});
  d.addEventListener('keydown',function(ev){if(ev.key==='ArrowLeft')show(cur-1);if(ev.key==='ArrowRight')show(cur+1)});
  d.addEventListener('close',function(){d.remove()});document.body.appendChild(d);d.showModal()}
/* ---- buy bar: price and button stay reachable once the main button has scrolled away ---- */
if(bb){(function(){
  var pr=document.querySelector('.info .price'),h1=document.querySelector('.info h1'),bar=document.createElement('div');bar.className='bbar';bar.setAttribute('aria-hidden','true');bar.inert=true;
  bar.innerHTML='<div class="in"><img alt=""><div class="bt"><span></span><b></b></div><button type="button" class="btn pri">Lisää ostoskoriin</button></div>';
  bar.querySelector('img').src=pim?pim.src:'';bar.querySelector('.bt span').textContent=h1.textContent;
  var pb=bar.querySelector('b');function sync(){pb.innerHTML=pr.innerHTML;document.querySelectorAll('[data-price]').forEach(function(x){x.innerHTML=pr.innerHTML})}sync();new MutationObserver(sync).observe(pr,{childList:true,subtree:true,characterData:true});
  var go=bar.querySelector('button'),cfg=document.querySelector('.cfg');function early(){return cfg&&cfg.getBoundingClientRect().top>innerHeight*.4}
  function lab(){go.textContent=early()?'Valitse varusteet':'Lisää ostoskoriin'}if(cfg){lab();addEventListener('scroll',lab,{passive:true})}
  go.addEventListener('click',function(){if(early())cfg.scrollIntoView({behavior:'smooth'});else bb.click()});B.appendChild(bar);B.classList.add('has-buy');
  function place(){var q=bb.getBoundingClientRect(),on=q.bottom<0||q.top>innerHeight&&innerWidth<1000;bar.classList.toggle('on',on);bar.inert=!on;bar.setAttribute('aria-hidden',!on)}place();addEventListener('scroll',place,{passive:true});addEventListener('resize',place)})()}
/* ---- product cards (search results, catalogue grid, heater calculator share this) ---- */
function el(t,c,x){var e=document.createElement(t);if(c)e.className=c;if(x!=null)e.textContent=x;return e}
SK.card=function(p,cls){
  var a=el('a','pcard'+(cls?' '+cls:''));a.href=R+'tuote/'+encodeURIComponent(p.h)+'.html';if(p.g)a.dataset.alt=p.g;
  var f=el('div','ph'+(p.x?' photo':'')),im=el('img');im.loading='lazy';im.src=R+'img/p/'+encodeURIComponent(p.h)+'/1.webp';im.alt=p.n;im.width=400;im.height=400;f.appendChild(im);
  if(!p.a)f.appendChild(el('span','tag no','Tilapäisesti loppu'));
  a.appendChild(f);a.appendChild(el('p','pb',p.b));a.appendChild(el('h3',null,SK.name(p)));if(p.t)a.appendChild(el('p','pf',p.t));
  var pr=el('p','pp');if(p.f)pr.appendChild(el('small',null,'alkaen '));pr.appendChild(document.createTextNode(fmt(p.p)));a.appendChild(pr);if(p.i)a.appendChild(el('p','pi','Sis. asennuksen ja 10 vuoden takuun'));return a};
/* the brand has its own line on a card, so the name does not repeat it */
SK.name=function(p){var n=p.n,b=p.b||'';if(b&&n.toLowerCase().indexOf(b.toLowerCase()+' ')===0){n=n.slice(b.length+1);n=n.charAt(0).toUpperCase()+n.slice(1)}return n};
var prodP;SK.products=function(){return prodP||(prodP=fetch(R+'products.json').then(function(r){return r.json()}))};
/* second photo on hover, loaded only when asked for */
document.addEventListener('pointerover',function(e){if(e.pointerType==='touch')return;var a=e.target.closest&&e.target.closest('a.pcard[data-alt]');if(!a||a._alt||a.classList.contains('sm'))return;a._alt=1;
  var i=el('img','alt'+(a.dataset.alt==='2'?' p':''));i.alt='';i.onload=function(){i.classList.add('rdy')};i.src=a.querySelector('.ph img').src.replace(/\/1\.webp$/,'/2.webp');a.querySelector('.ph img').after(i)});
/* the tapped photo grows into the product page (browsers with cross-page view transitions) */
document.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('a.pcard');if(!a||a.classList.contains('sm'))return;document.querySelectorAll('.pcard .ph').forEach(function(x){x.style.viewTransitionName=''});a.querySelector('.ph').style.viewTransitionName='pimg'});
addEventListener('pageshow',function(){document.querySelectorAll('.pcard .ph').forEach(function(x){x.style.viewTransitionName=''})});
document.querySelectorAll('[data-rail]').forEach(function(x){var r=x.closest('section').querySelector('.rail');x.addEventListener('click',function(){r.scrollBy({left:x.dataset.rail*r.clientWidth*.7,behavior:'smooth'})});
  function st(){x.disabled=+x.dataset.rail<0?r.scrollLeft<8:r.scrollLeft+r.clientWidth>r.scrollWidth-8}r.addEventListener('scroll',st,{passive:true});st();if(window.ResizeObserver)new ResizeObserver(st).observe(r)});
// search: Finnish word forms, compounds and intent ranking
var HEADS=['kiuas','sauna','allas','amme','tynnyri','tuoksu','pyyhe','kivet','takki','hattu','kiulu','kauha','tuoli','peitto','tyyny','lakana','mittari','kello','valaisin','ohjauskeskus'];
var ALIAS={kiuas:['kiuas','kiuka'],kiukaat:['kiuas','kiuka'],kiukaan:['kiuas','kiuka'],kiuasta:['kiuas','kiuka'],kiukaita:['kiuas','kiuka'],allas:['allas','alta'],altaat:['allas','alta'],poreallas:['poreal'],porealtaat:['poreal'],pyyhe:['pyyhe','pyyhk'],pyyhkeet:['pyyhe','pyyhk'],kivet:['kivet','kiviä'],kiuaskivet:['kiuaskiv']};
var HEAT=['Sähkökiukaat','Puukiukaat','BIO-saunan kiukaat'];
var INTENT=[[['kiuas','kiuka'],HEAT],[['sauna'],['Ulkosaunat','Sisäsaunat']],[['poreal','tynnyri'],['DROP-ympärivuotiset porealtaat','VESI-kylpytynnyrit']],[['allas','alta'],['Maanpäälliset ja puoliupotettavat altaat','Maanpäälliset minialtaat','DROP-ympärivuotiset porealtaat']],[['kiuaskiv'],['Kiuaskivet ja kiuastarvikkeet']]];
function tok(t){
  var o={t:t,a:ALIAS[t]||(t.length>5?[t,t.slice(0,t.length-2)]:[t]),pre:null,head:null};
  if(!ALIAS[t])for(var i=0;i<HEADS.length;i++){var h=HEADS[i],j=t.indexOf(h);if(j>2&&t.length-j-h.length<=3){o.pre=t.slice(0,j);o.head=ALIAS[h]||[h];break}}
  return o}
function qtoks(q){return q.toLowerCase().replace(/[^a-z0-9åäöé\s-]/g,' ').split(/[\s-]+/).filter(function(t){return t.length>1}).map(tok)}
function wscore(name,x){var i=name.indexOf(x);if(i<0)return 0;var st=name.charAt(i-1)===' ',nx=name.charAt(i+x.length),end=!/[a-zåäö]/.test(nx)||x.length>=5&&!/[a-zåäö]/.test(name.charAt(i+x.length+2)||' ');return st&&end?8:st?5:end?6:3}
function score(p,toks){
  var name=' '+p.n.toLowerCase()+' ',hay=name+(p.b+' '+p.c+' '+p.s+' '+(p.k||'')).toLowerCase(),sc=0;
  for(var i=0;i<toks.length;i++){
    var o=toks[i],best=0,keys=o.a.slice();
    o.a.forEach(function(x){best=Math.max(best,wscore(name,x)||(hay.indexOf(x)>=0?2:0))});
    if(o.head){var hb=0;o.head.forEach(function(x){hb=Math.max(hb,wscore(name,x)||(hay.indexOf(x)>=0?2:0))});
      if(hb&&hay.indexOf(o.pre)>=0)best=Math.max(best,hb+2);else if(hb&&o.pre==='sauna')best=Math.max(best,hb);keys=keys.concat(o.head)}
    if(!best)return 0;sc+=best;
    INTENT.forEach(function(it){if(it[0].some(function(k){return keys.indexOf(k)>=0}))if(it[1].indexOf(p.s)>=0)sc+=6})}
  return sc}
SK.search=function(P,q){var t=qtoks(q),kw=(q.match(/\d+(?:[.,]\d+)?/g)||[]).map(function(x){return parseFloat(x.replace(',','.'))});if(!t.length)return P.slice();return P.map(function(p){var s=score(p,t);return[s&&p.kw&&kw.some(function(k){return p.kw.indexOf(k)>=0})?s+12:s,p]}).filter(function(x){return x[0]>0}).sort(function(x,y){return(y[0]-x[0])||(y[1].a-x[1].a)}).map(function(x){return x[1]})};
/* ---- instant search ---- */
var fd=document.getElementById('find'),fq=document.getElementById('findq'),fr=document.getElementById('findres');
if(fd&&fd.showModal){
  fd.querySelector('form').action=R+'tuotteet.html';
  document.querySelectorAll('[data-search]').forEach(function(x){x.addEventListener('click',function(e){e.preventDefault();if(B.classList.contains('open'))b.click();fd.showModal();fq.focus();SK.products()})});
  fd.querySelector('.x').addEventListener('click',function(){fd.close()});fd.addEventListener('click',function(e){if(e.target===fd)fd.close()});fq.addEventListener('keydown',function(e){if(e.key==='Escape'){e.preventDefault();fd.close()}});
  var ft;fq.addEventListener('input',function(){clearTimeout(ft);ft=setTimeout(function(){SK.products().then(function(P){
    var q=fq.value.trim();fr.textContent='';if(q.length<2)return;var l=SK.search(P,q);
    l.slice(0,8).forEach(function(p){fr.appendChild(SK.card(p,'sm'))});
    if(!l.length){fr.appendChild(el('p','none','Ei tuloksia haulla ”'+q+'”. Kokeile lyhyempää sanaa tai merkin nimeä.'));return}
    var a=el('a','btn line fall',l.length===1?'Näytä tuote hakusivulla':'Näytä kaikki '+l.length+' tulosta');a.href=R+'tuotteet.html?q='+encodeURIComponent(q);fr.appendChild(a)})},120)})}
var tm;function toast(s){var t=document.querySelector('.toast');if(!t){t=document.createElement('div');t.className='toast';document.body.appendChild(t)}t.textContent=s;t.classList.add('on');clearTimeout(tm);tm=setTimeout(function(){t.classList.remove('on')},1800)}
if(document.body.dataset.clear==='1')put([]);
})();
