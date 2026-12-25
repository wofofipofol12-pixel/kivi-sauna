/* Home page: steam over the heater, the sauna evening in degrees, heater calculator */
(function(){
var calm=matchMedia('(prefers-reduced-motion: reduce)').matches,$=function(i){return document.getElementById(i)};

/* ---- steam: a small WebGL noise shader, anchored to the heater in the photo. "Heitä löylyä" throws water on the stones. ---- */
(function(){
  var cv=$('steam'),hero=$('hero'),btn=$('throw'),scene=cv.parentNode,gl=cv.getContext('webgl',{alpha:true,premultipliedAlpha:true,antialias:false});
  if(!gl){btn.hidden=true;return}
  function sh(t,s){var o=gl.createShader(t);gl.shaderSource(o,s);gl.compileShader(o);return o}
  var pr=gl.createProgram();
  gl.attachShader(pr,sh(gl.VERTEX_SHADER,'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}'));
  gl.attachShader(pr,sh(gl.FRAGMENT_SHADER,[
  'precision highp float;uniform vec2 r,o;uniform float t,b,s,w;',
  'float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}',
  'float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}',
  'float f(vec2 p){float v=0.,a=.5;for(int i=0;i<5;i++){v+=a*n(p);p=p*2.03+vec2(1.7,9.2);a*=.5;}return v;}',
  'void main(){vec2 p=(gl_FragCoord.xy-o)/s;float y=p.y;',   // p: heater widths, y up from the stones
  'vec2 q=vec2(p.x*1.1,y*.75-t*.42);float k=f(q+f(q*1.3+t*.08)*1.2);',
  'float wd=.42+max(y,0.)*(.34+.5*b);float x=p.x+(f(vec2(y*.6-t*.2,3.))-.5)*max(y,0.)*.9;',
  'float col=exp(-x*x/(wd*wd))*smoothstep(-.12,.22,y)*exp(-max(y,0.)*(.85-.55*b));',
  'float d=col*smoothstep(.34,.86,k)*(.42+2.1*b);',
  'float room=w*smoothstep(.3,.9,f(p*.45+vec2(t*.05,-t*.07)))*.6;',       // löyly spreads through the room
  'd=clamp(d+room,0.,.88);vec3 c=mix(vec3(1.,.86,.72),vec3(.93,.95,.98),clamp(y*.6,0.,1.));gl_FragColor=vec4(c*d,d);}'].join('\n')));
  gl.linkProgram(pr);if(!gl.getProgramParameter(pr,gl.LINK_STATUS)){btn.hidden=true;return}
  gl.useProgram(pr);gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);gl.bindAttribLocation(pr,0,'a');gl.vertexAttribPointer(gl.getAttribLocation(pr,'a'),2,gl.FLOAT,false,0,0);
  var U={};['r','o','t','b','s','w'].forEach(function(k){U[k]=gl.getUniformLocation(pr,k)});
  var Q=.5,burst=0,want=0,room=0,on=true,T0=performance.now(),raf=0,prev=T0;
  function size(){
    var W=scene.clientWidth,H=scene.clientHeight,m=innerWidth<=760,iw=m?1000:2400,ih=m?1500:1602,oy=m?1:.6;
    // same maths as object-fit:cover, so the plume starts exactly at the stones
    var k=Math.max(W/iw,H/ih),x=(W-iw*k)*.5+iw*k*.503,y=(H-ih*k)*oy+ih*k*(m?.665:.655),s=ih*k*(m?.24:.17);
    Q=Math.min(.55,900/W);cv.width=W*Q;cv.height=H*Q;gl.viewport(0,0,cv.width,cv.height);
    gl.uniform2f(U.r,cv.width,cv.height);gl.uniform2f(U.o,x*Q,(H-y)*Q);gl.uniform1f(U.s,s*Q);
    btn.style.left=x+'px';btn.style.top=Math.min(y+s*(m?.5:.72),hero.clientHeight-(m?0:70))+'px';if(m){btn.style.top=(y+s*.2)+'px'}
  }
  function draw(){gl.uniform1f(U.t,(performance.now()-T0)/1000+20);gl.uniform1f(U.b,burst);gl.uniform1f(U.w,room);gl.drawArrays(gl.TRIANGLES,0,3)}
  function loop(now){raf=0;var f=Math.min(6,(now-prev)/16.7);prev=now;want*=Math.pow(.99,f);burst+=(want-burst)*(1-Math.pow(.92,f));room+=(want-room)*(1-Math.pow(want>room?.975:.992,f));draw();if(on&&!document.hidden)raf=requestAnimationFrame(loop)}
  function kick(){if(!raf&&!calm)raf=requestAnimationFrame(loop)}
  size();draw();if(window.ResizeObserver)new ResizeObserver(function(){size();draw()}).observe(scene);else addEventListener('resize',function(){size();draw()});
  new IntersectionObserver(function(e){on=e[0].isIntersecting;if(on)kick()}).observe(hero);document.addEventListener('visibilitychange',kick);kick();
  btn.addEventListener('click',function(){btn.classList.remove('go');void btn.offsetWidth;btn.classList.add('go');
    if(calm){burst=.6;room=.4;draw();return}setTimeout(function(){want=1;kick()},330)});
})();

/* ---- sauna evening: the step in the middle of the screen sets the temperature and the colour of the band ---- */
(function(){
  var R=$('ritual'),D=$('deg'),st=[].slice.call(R.querySelectorAll('.stage')),nav=[].slice.call(R.querySelectorAll('.gauge nav a')),v=80,to=80,raf=0,wide=matchMedia('(min-width:1001px)');
  function run(){v+=(to-v)*.09;if(Math.abs(to-v)<.5){v=to;raf=0}else raf=requestAnimationFrame(run);D.textContent=Math.round(v)}
  function set(s){R.dataset.k=s.dataset.k;to=+s.dataset.t;if(calm){v=to;D.textContent=to}else if(!raf)raf=requestAnimationFrame(run);
    nav.forEach(function(a,i){var o=st[i]===s;a.classList.toggle('on',o);if(o)a.setAttribute('aria-current','step');else a.removeAttribute('aria-current')})}
  var io=new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting)set(e.target)})},{rootMargin:'-49% 0px -49% 0px'});
  st.forEach(function(s){io.observe(s)});set(st[0]);
})();

/* ---- heater calculator: 1 kW per m³, +1,2 m³ per m² of uninsulated surface, ×1,5 for bare log walls (Harvia's sizing guide) ---- */
(function(){
  var ids=['cw','cd','ch','cg'],E={},room=$('room'),kwv=$('kwv'),box=$('kwp'),P=null,last='';
  ids.forEach(function(i){E[i]=$(i)});var log=$('clog');
  function f1(x,d){return x.toFixed(d==null?1:d).replace('.',',')}
  function poly(p,c,o){return '<polygon points="'+p.map(function(q){return q[0].toFixed(1)+','+q[1].toFixed(1)}).join(' ')+'" fill="'+c+'"'+(o||'')+'/>'}
  function drawRoom(w,d,h,g){
    var S=62*Math.min(1.55,Math.sqrt(8/(w+d))),cx=260-(w-d)*S*.43,by=386-0;            // isometric: x to the right, y to the left, z up
    function I(x,y,z){return[cx+(x-y)*S*.866,by-(w+d)*S*.5+(x+y)*S*.5-z*S]}
    var o='',i,n;
    o+=poly([I(0,0,0),I(w,0,0),I(w,d,0),I(0,d,0)],'#8a5a35');
    n=Math.round(h/.14);for(i=0;i<n;i++){var a=h*i/n,b=h*(i+1)/n;o+=poly([I(0,0,a),I(w,0,a),I(w,0,b),I(0,0,b)],i%2?'#d9a876':'#d2a06d');o+=poly([I(0,0,a),I(0,d,a),I(0,d,b),I(0,0,b)],i%2?'#b98553':'#b27e4c')}
    // glass on the right-hand wall, in proportion to the area given
    var gw=Math.min(w*.94,g/(h*.92));if(gw>.12){o+=poly([I(w-gw,0,.05),I(w,0,.05),I(w,0,h*.95),I(w-gw,0,h*.95)],'#bfdbe6',' stroke="#17201c" stroke-width="3"')}
    function block(x,y,z,X,Y,Z,t,l,r){o+=poly([I(x,Y,z),I(X,Y,z),I(X,Y,Z),I(x,Y,Z)],l)+poly([I(X,y,z),I(X,Y,z),I(X,Y,Z),I(X,y,Z)],r)+poly([I(x,y,Z),I(X,y,Z),I(X,Y,Z),I(x,Y,Z)],t)}
    var bd=Math.min(.6,w*.35);block(0,0,.82,bd,d,.92,'#efcb9d','#c08c59','#a87443');if(w>1.4)block(bd,0,.38,bd+.42,d,.48,'#efcb9d','#c08c59','#a87443');
    var s=.36;block(w-s-.12,.1,.05,w-.12,.1+s,.62,'#55524f','#2b2826','#3a3633');
    [[.08,.1],[.2,.08],[.12,.22],[.26,.22],[.18,.16]].forEach(function(q){var c=I(w-s-.12+q[0],.1+q[1],.67);o+='<circle cx="'+c[0].toFixed(1)+'" cy="'+c[1].toFixed(1)+'" r="8" fill="#75706b"/><circle cx="'+(c[0]-2).toFixed(1)+'" cy="'+(c[1]-2.5).toFixed(1)+'" r="4" fill="#97918b"/>'});
    room.innerHTML=o}
  function calc(){
    var w=+E.cw.value,d=+E.cd.value,h=+E.ch.value,g=+E.cg.value,vol=w*d*h,v=vol*(log.checked?1.5:1)+g*1.2,k=Math.max(3,Math.ceil(v*2)/2);
    $('cwo').textContent=f1(w)+' m';$('cdo').textContent=f1(d)+' m';$('cho').textContent=f1(h,2)+' m';$('cgo').textContent=f1(g)+' m²';
    ids.forEach(function(i){var e=E[i];e.style.setProperty('--p',((e.value-e.min)/(e.max-e.min)*100)+'%')});
    kwv.textContent=f1(k,k%1?1:0);$('kwn').textContent='Saunan tilavuus '+f1(vol)+' m³, laskettava tilavuus '+f1(v)+' m³';
    $('kwall').href='tuotteet.html?k=kiukaat&s=sahkokiukaat&kw='+k;drawRoom(w,d,h,g);show(k)}
  function show(k){if(!P)return;
    var m=P.filter(function(p){return p.c==='Kiukaat'&&p.kw&&!/Puu/.test(p.s)&&p.a&&p.kw.some(function(x){return x>=k*.95&&x<=k*1.3})}).sort(function(a,b){return a.p-b.p});
    var pick=m.length>3?[m[0],m[m.length>>1],m[m.length-1]]:m,key=pick.map(function(p){return p.h}).join();if(key===last&&box.childNodes.length)return;last=key;box.textContent='';
    pick.forEach(function(p){box.appendChild(SK.card(p))});
    if(!pick.length){var t=document.createElement('p');t.className='nores';t.textContent='Näin suureen saunaan valitsemme kiukaan kanssasi. Lähetä mitat meille, niin ehdotamme sopivaa.';box.appendChild(t)}}
  ids.forEach(function(i){E[i].addEventListener('input',calc)});log.addEventListener('change',calc);calc();
  new IntersectionObserver(function(e,o){if(e[0].isIntersecting){o.disconnect();SK.products().then(function(d){P=d;calc()})}},{rootMargin:'600px'}).observe($('laskuri'));
})();
})();
