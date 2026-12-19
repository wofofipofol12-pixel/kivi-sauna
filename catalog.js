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
  function apply(){
    var toks=qtoks(q);
    list=P.filter(function(p){if((cat&&p.c!==cat)||(sub&&p.s!==sub)||(only&&!p.a))return false;if(!toks.length)return true;p._sc=score(p,toks);return p._sc>0});
    if(toks.length&&!sort)list.sort(function(a,b){return(b._sc-a._sc)||(b.a-a.a)});else if(sort==='pa')list.sort(function(a,b){return a.p-b.p});else if(sort==='pd')list.sort(function(a,b){return b.p-a.p});else if(sort==='n')list.sort(function(a,b){return a.n.localeCompare(b.n,'fi')});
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
