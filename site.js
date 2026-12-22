(function(){
var b=document.getElementById('burger');
b&&b.addEventListener('click',function(){var o=document.body.classList.toggle('open');b.setAttribute('aria-expanded',o)});
var io=new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting){e.target.classList.add('in-view');io.unobserve(e.target)}})},{threshold:.12,rootMargin:'0px 0px -30px 0px'});
document.querySelectorAll('.rv').forEach(function(el){io.observe(el)});
/* ---- cart ---- */
var K='sk_cart';
function get(){try{return JSON.parse(localStorage.getItem(K))||[]}catch(e){return[]}}
function put(c){localStorage.setItem(K,JSON.stringify(c));render()}
function fmt(p){var s=p.toFixed(2).replace('.',',');return s.replace(/\B(?=(\d{3})+(?!\d))/g,'\u00a0')+'\u00a0€'}
var root=document.querySelector('[data-root]');var R=root?root.getAttribute('data-root'):'';
window.SK={get:get,put:put,fmt:fmt,root:R,add:function(it,q){var c=get(),f=c.filter(function(x){return (x.s||x.h)===(it.s||it.h)})[0];if(f)f.q+=q;else{it.q=q;c.push(it)}put(c);toast('Lisätty ostoskoriin');open()}};
var dr=document.getElementById('drawer');
function open(){if(dr){dr.classList.add('open');dr.setAttribute('aria-hidden','false')}}
function close(){if(dr){dr.classList.remove('open');dr.setAttribute('aria-hidden','true')}}
document.querySelectorAll('[data-cart]').forEach(function(x){x.addEventListener('click',function(e){e.preventDefault();open()})});
dr&&dr.addEventListener('click',function(e){if(e.target.closest('.x')||e.target.classList.contains('sh'))close()});
document.addEventListener('keydown',function(e){if(e.key==='Escape')close()});
function line(it){
  var d=document.createElement('div');d.className='ci';
  var im=document.createElement('img');im.src=R+'img/p/'+encodeURIComponent(it.h)+'/1.webp';im.alt='';d.appendChild(im);
  var m=document.createElement('div');var nm=document.createElement('div');nm.className='nm';nm.textContent=it.n;m.appendChild(nm);
  var q=document.createElement('div');q.className='q';
  var mi=document.createElement('button');mi.type='button';mi.textContent='−';mi.setAttribute('aria-label','Vähennä');
  var qs=document.createElement('span');qs.textContent=it.q+' kpl';
  var pl=document.createElement('button');pl.type='button';pl.textContent='+';pl.setAttribute('aria-label','Lisää');
  var rm=document.createElement('button');rm.type='button';rm.className='rm';rm.textContent='Poista';
  mi.addEventListener('click',function(){var c=get();c.forEach(function(x){if((x.s||x.h)===(it.s||it.h))x.q=Math.max(1,x.q-1)});put(c)});
  pl.addEventListener('click',function(){var c=get();c.forEach(function(x){if((x.s||x.h)===(it.s||it.h))x.q+=1});put(c)});
  rm.addEventListener('click',function(){put(get().filter(function(x){return (x.s||x.h)!==(it.s||it.h)}))});
  q.appendChild(mi);q.appendChild(qs);q.appendChild(pl);q.appendChild(rm);m.appendChild(q);d.appendChild(m);
  var p=document.createElement('div');p.style.fontWeight='700';p.textContent=(it.f?'alk. ':'')+fmt(it.p*it.q);d.appendChild(p);return d}
function render(){
  var c=get(),n=0,t=0;c.forEach(function(x){n+=x.q;t+=x.p*x.q});
  document.querySelectorAll('.cartbtn .n').forEach(function(e){e.textContent=n?n:'';if(n)e.removeAttribute('data-z');else e.setAttribute('data-z','')});
  document.querySelectorAll('[data-items]').forEach(function(box){box.textContent='';if(!c.length){var p=document.createElement('p');p.className='empty';p.textContent='Ostoskori on tyhjä.';box.appendChild(p)}c.forEach(function(x){box.appendChild(line(x))})});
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
var th=document.querySelectorAll('.th');th.forEach(function(x){x.addEventListener('click',function(){document.getElementById('pimg').src=x.dataset.src;th.forEach(function(y){y.classList.remove('on')});x.classList.add('on')})});
var tm;function toast(s){var t=document.querySelector('.toast');if(!t){t=document.createElement('div');t.className='toast';document.body.appendChild(t)}t.textContent=s;t.classList.add('on');clearTimeout(tm);tm=setTimeout(function(){t.classList.remove('on')},1800)}
if(document.body.dataset.clear==='1')put([]);
})();
