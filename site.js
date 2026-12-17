{
const nav=document.getElementById('nav'),b=document.getElementById('burger');
const onScroll=()=>{nav.classList.toggle('solid',scrollY>40||!document.body.classList.contains('home'));
  const h=document.querySelector('.hero-img');if(h&&!matchMedia('(prefers-reduced-motion: reduce)').matches)h.style.transform=`translateY(${scrollY*.3}px) scale(${1.08+scrollY*.0002})`;};
addEventListener('scroll',onScroll,{passive:true});onScroll();
b&&b.addEventListener('click',()=>{const o=document.body.classList.toggle('open');b.setAttribute('aria-expanded',o)});
document.querySelectorAll('#menu a').forEach(a=>a.addEventListener('click',()=>document.body.classList.remove('open')));
document.querySelectorAll('.split').forEach(el=>{el.innerHTML=el.textContent.split(' ').map((w,i)=>`<span class="w"><span style="transition-delay:${.15+i*.06}s">${w}</span></span>`).join(' ')});
requestAnimationFrame(()=>document.body.classList.add('ready'));
const io=new IntersectionObserver(es=>es.forEach(e=>{if(e.isIntersecting){e.target.classList.add('in-view');io.unobserve(e.target)}}),{threshold:.15,rootMargin:'0px 0px -40px 0px'});
document.querySelectorAll('.rv').forEach(el=>io.observe(el));
}
