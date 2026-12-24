import { symbolLayers, wordmarkPieces } from "@/ui/brand-paths";
import styles from "./opening.module.css";

/*
 * The DEALER opening: the camera starts inside the front layer of the symbol and pulls
 * back, the two layers behind it come forward, the name assembles, and both fly to their
 * places in the page. 1.75 seconds, each time the page is opened or refreshed.
 *
 * It is plain script in the HTML so that it never waits for React, and the page under it
 * is complete and clickable from the start. It stays away when someone comes from
 * another page of the site or goes back, from people who prefer reduced motion, links to a section, and connections where the page itself
 * already took long. Any key, click, touch or scroll ends it. /?opening plays it again.
 */
const script = `(()=>{try{
const o=document.querySelector('[data-opening]'),q=s=>document.querySelector(s),again=new URLSearchParams(location.search).has('opening'),nav=performance.getEntriesByType('navigation')[0]?.type;
if(!o||matchMedia('(prefers-reduced-motion:reduce)').matches)return;
if(!again&&(nav==='back_forward'||nav!=='reload'&&document.referrer.startsWith(location.origin+'/')||location.hash||scrollY>0||navigator.connection?.saveData||performance.now()>3000))return;
const deal=q('[data-deal-symbol]'),logo=q('[data-site-logo] svg');if(!deal||!logo)return;
const L=[...o.querySelectorAll('[data-layer]')],N=o.querySelector('[data-name]'),P=[...N.children],G=o.querySelector('[data-ground]');
o.dataset.opening='play';
const c=x=>x<0?0:x>1?1:x,io=x=>x<.5?4*x*x*x:1-(2-2*x)**3/2,ou=x=>1-(1-x)**4,mix=(a,b,t)=>a+(b-a)*t;
const w=document.documentElement.clientWidth,h=innerHeight,k=Math.min(w*.6,h*.6,500)/1000,x0=(w-1000*k)/2,y0=(h-582*k)/2,sx=x0+305.5*k,ss=.5466*k,big=Math.max(w/150,h/120);
let raf=0,t0=0;const E=['pointerdown','wheel','touchmove','keydown'];
const end=()=>{cancelAnimationFrame(raf);o.dataset.opening='';E.forEach(e=>removeEventListener(e,end));dispatchEvent(new Event('dealer-opening-end'))};
const put=(e,x,y,s)=>e.setAttribute('transform','translate('+x+' '+y+') scale('+s+')');
const draw=t=>{t0||=t;const T=t-t0,z=io(c(T/820)),f=io(c((T-1130)/620)),d=deal.getBoundingClientRect(),g=logo.getBoundingClientRect();
let s=Math.exp(mix(Math.log(big),Math.log(ss),z)),x=mix(w/2,sx+142*ss,z)-142*s,y=mix(h/2,y0+515*ss,z)-515*s;
x=mix(x,d.left,f);y=mix(y,d.top,f);s=mix(s,d.width/712,f);
[1,0].forEach((i,j)=>{const e=1-ou(c((T-330-j*110)/560)),r=j?1:.55;put(L[i],x-300*e*r*s,y+260*e*r*s,s)});put(L[2],x,y,s);
put(N,mix(x0,g.left,f),mix(y0+366.4*k,g.top,f),mix(.57283*k,g.width/1746,f));
P.forEach((p,i)=>{const e=ou(c((T-560-i*36)/340));p.setAttribute('transform','translate('+(i<3?-90:-46)*(1-e)+' '+(i<3?60*(1-e):0)+')');p.setAttribute('opacity',c(e*1.6))});
o.style.setProperty('--fly',f);G.setAttribute('opacity',1-c(f*1.6));
T<1750?raf=requestAnimationFrame(draw):end()};
E.forEach(e=>addEventListener(e,end,{passive:true}));raf=requestAnimationFrame(draw);
}catch{}})()`;

const drawing = `<svg width="100%" height="100%" aria-hidden="true"><rect data-ground="" width="100%" height="100%"/>${symbolLayers
  .map((path) => `<g data-layer=""><path d="${path}"/></g>`)
  .join("")}<g data-name="" fill-rule="evenodd">${wordmarkPieces
  .map((path) => `<g><path d="${path}"/></g>`)
  .join("")}</g></svg>`;

export function Opening() {
  return (
    <>
      <div
        data-opening=""
        className={styles.opening}
        suppressHydrationWarning
        dangerouslySetInnerHTML={{ __html: drawing }}
      />
      <script dangerouslySetInnerHTML={{ __html: script }} />
    </>
  );
}
