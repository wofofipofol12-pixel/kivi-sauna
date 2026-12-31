/* hero: one product at a time; the thumbnails pick it, and it moves on by itself until someone touches it */
(function(){
  var box=document.getElementById('hshow');if(!box)return;
  var s=[].slice.call(box.querySelectorAll('.hs')),b=[].slice.call(box.querySelectorAll('.hth button')),cur=0,tm;if(s.length<2)return;
  function show(i){cur=(i+s.length)%s.length;s.forEach(function(x,k){var on=k===cur;x.classList.toggle('on',on);if(on){x.removeAttribute('tabindex');x.removeAttribute('aria-hidden')}else{x.tabIndex=-1;x.setAttribute('aria-hidden','true')}});b.forEach(function(x,k){x.classList.toggle('on',k===cur)})}
  function stop(){clearInterval(tm)}
  b.forEach(function(x,i){x.addEventListener('click',function(){stop();show(i)})});
  box.addEventListener('pointerenter',stop);box.addEventListener('focusin',stop);
  if(!matchMedia('(prefers-reduced-motion:reduce)').matches)tm=setInterval(function(){if(!document.hidden)show(cur+1)},4500);
})();
