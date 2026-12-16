import Lenis from 'lenis';
import 'lenis/dist/lenis.css';

/** Native touch and keyboard navigation remain available; desktop wheel gets inertia. */
export function mountMuseumMotion(root:HTMLElement){
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');let lenis:Lenis|undefined;
 function sync(){lenis?.destroy();lenis=undefined;if(!reduced.matches)lenis=new Lenis({autoRaf:true,lerp:.085,smoothWheel:true,syncTouch:false,anchors:{offset:-105},prevent:node=>!!node.closest('dialog')||!!document.querySelector('dialog[open]')});}
 sync();reduced.addEventListener('change',sync);
 const observer=new IntersectionObserver(entries=>entries.forEach(entry=>{if(entry.isIntersecting){entry.target.classList.add('is-revealed');observer.unobserve(entry.target);}}),{threshold:.08,rootMargin:'0px 0px -25px 0px'});
 function scan(){
  root.querySelectorAll<HTMLElement>('.atelier-intro h1,.atelier-intro h2,.atelier-intro-bottom,.atelier-shop-top,.atelier-product,.visit-offers article,.experience-card,.museum-program>h2,.atelier-note h2').forEach((el,i)=>{
   if(el.dataset.motionObserved)return;el.dataset.motionObserved='true';el.style.setProperty('--reveal-delay',`${(i%3)*65}ms`);
   if(reduced.matches||el.getBoundingClientRect().top<innerHeight*.94)el.classList.add('is-revealed');
   el.classList.add('motion-reveal');observer.observe(el);
  });
 }
 scan();const additions=new MutationObserver(scan);additions.observe(root,{childList:true,subtree:true});
 return()=>{lenis?.destroy();reduced.removeEventListener('change',sync);observer.disconnect();additions.disconnect();};
}
