// Round 10: pop-up layouts of our own, one for each way of building a pop-up that the last two
// reviews tried (17 and 18) and six layers of a site that must never be hidden. Every page is the
// same invented magazine article; `show` puts the pop-up up as a site's script would.
//   ends 'hidden'  the pick must be kept, and the page must then scroll and take clicks
//   ends 'refused' Winnow cannot make the page work: nothing may change
//   ends 'plain'   an ordinary item (a cookie bar on a page that works)
const CSS = `
body{margin:0;font:17px/1.6 Charter,Georgia,serif;color:#2b2b2b;background:#fffdf8}
#story{max-width:720px;margin:0 auto;padding:24px}
#sheet{box-sizing:border-box;width:440px;min-height:230px;padding:22px 26px;background:#fff;border:1px solid #99a;border-radius:12px;font:15px/1.5 sans-serif}
.mid{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:71}
.veil{position:fixed;inset:0;background:rgba(10,20,30,.55);z-index:70}
#strip{position:fixed;left:0;right:0;bottom:0;padding:18px 30px;background:#20303c;color:#fff;font:14px sans-serif;z-index:60}
.stuck{overflow:hidden}
.glass{position:fixed;inset:0;pointer-events:none;z-index:90}
.flash{position:absolute;right:24px;top:24px;padding:10px 16px;background:#175c36;color:#fff;pointer-events:auto}
`;
const SIGNUP = '<h2>Letters from the estuary</h2><p>One long read every Friday, free of charge. <a href="#terms">How we use your address</a></p><input placeholder="you@example.test"> <button id="shut">No thanks</button>';
const PARAS = ['The ferry to the north shore has run every day since the bridge was closed for repairs.', 'Volunteers spent the weekend painting the lamp room and oiling the old clockwork.', 'A new path along the mud flats opens in spring, with three places to sit out of the wind.', 'The boatyard has taken on two apprentices, the first in eleven years.'];

// Shared helpers, in the page: mk(id, style, html, cls, tag), B = body, H = html, S = the article.
const HELP = `
const B=document.body,H=document.documentElement,S=document.getElementById('story');
const mk=(id,style='',html='',cls='',tag='div')=>{const e=document.createElement(tag);if(id)e.id=id;if(style)e.style.cssText=style;if(cls)e.className=cls;e.innerHTML=html;return e};
const SIGNUP=${JSON.stringify(SIGNUP)};
const sheet=(cls='mid',style='')=>mk('sheet',style,SIGNUP,cls);
const veil=(style='')=>mk('veil',style,'','veil');
`;

export const LAYOUTS = {
  // ------------------------------------------------ the seventeen of the review before last
  'veil-holds-sheet': { ends: 'hidden', css: 'body.stuck{overflow:hidden}', show: `const v=veil();v.append(sheet());B.append(v);B.classList.add('stuck')` },
  'veil-beside-sheet': { ends: 'hidden', show: `B.append(veil(),sheet());H.style.overflow='hidden'` },
  'body-pinned': { ends: 'hidden', from: 350, show: `const y=scrollY;B.style.cssText='position:fixed;width:100%;top:-'+y+'px';B.append(veil(),sheet())` },
  'body-pseudo-dimmer': { ends: 'refused', css: 'body.dim::before{content:"";position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:50}', show: `B.classList.add('dim','stuck');B.append(sheet())` },
  'story-pseudo-dimmer': { ends: 'refused', css: '#story.dim::after{content:"";position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:50}', show: `S.classList.add('dim');B.append(sheet())` },
  'native-dialog': { ends: 'hidden', show: `const d=mk('sheet','margin:auto',SIGNUP,'','dialog');B.append(d);d.showModal()` },
  'strip-only': { ends: 'plain', pick: '#strip', show: `B.append(mk('strip','','This magazine keeps a few small files on your device. <button id="shut">Fine</button>'))` },
  'tall-veil-locked': { ends: 'hidden', show: `const v=mk('veil','position:absolute;left:0;top:0;width:100%;background:rgba(0,0,0,.5);z-index:70;height:'+H.scrollHeight+'px');B.append(v,sheet());B.classList.add('stuck')` },
  'tall-veil': { ends: 'hidden', show: `const v=mk('veil','position:absolute;left:0;top:0;width:100%;background:rgba(0,0,0,.5);z-index:70;height:'+H.scrollHeight+'px');B.append(v,sheet())` },
  'story-clipped': { ends: 'hidden', show: `S.style.cssText='height:100vh;overflow:hidden';B.append(veil(),sheet())` },
  'empty-toaster-and-strip': { ends: 'plain', pick: '#strip', keeps: '#toaster', show: `B.append(mk('toaster','','','glass'),mk('strip','','We keep a few small files on your device. <button id="shut">Fine</button>'))` },
  'absolute-sheet': { ends: 'hidden', show: `const s=sheet('','position:absolute;left:400px;top:210px;z-index:71');B.append(veil(),s);B.classList.add('stuck')` },
  'zero-size-holder': { ends: 'hidden', show: `const z=mk('holder','position:fixed;left:0;top:0;width:0;height:0;z-index:70');z.append(veil(),sheet());B.append(z)` },
  'zero-size-holder-locked': { ends: 'hidden', show: `const z=mk('holder','position:fixed;left:0;top:0;width:0;height:0;z-index:70');z.append(veil(),sheet());B.append(z);B.classList.add('stuck')` },
  'veil-no-lock': { ends: 'hidden', show: `B.append(veil(),sheet())` },
  'wheel-swallowed': { ends: 'refused', show: `B.append(veil(),sheet());for(const t of ['wheel','touchmove'])addEventListener(t,e=>e.preventDefault(),{passive:false})` },
  'lock-comes-back': { ends: 'hidden', show: `B.append(veil(),sheet());B.classList.add('stuck');setInterval(()=>B.classList.add('stuck'),500)` },
  // ------------------------------------------------ the eighteen of the last review
  'nested-frames': { ends: 'hidden', show: `const a=mk('outer','position:fixed;inset:0;z-index:70'),b=mk('inner','position:fixed;inset:0'),c=mk('centre','position:fixed;inset:0;display:grid;place-items:center;pointer-events:none;z-index:71');c.append(sheet('','pointer-events:auto'));b.append(veil(),c);a.append(b);B.append(a);B.classList.add('stuck')` },
  'faint-veil': { ends: 'hidden', show: `B.append(mk('veil','position:fixed;inset:0;background:#000;opacity:.22;z-index:70'),sheet());H.classList.add('stuck')` },
  'story-inert': { ends: 'hidden', show: `S.inert=true;B.append(sheet())` },
  'story-aria-hidden': { ends: 'hidden', show: `S.setAttribute('aria-hidden','true');B.append(veil('background:rgba(255,255,255,.72)'),sheet());B.classList.add('stuck')` },
  'story-pinned': { ends: 'hidden', from: 420, show: `const y=scrollY;S.style.cssText='position:fixed;left:0;right:0;top:-'+y+'px';B.append(veil(),sheet())` },
  'touch-off': { ends: 'hidden', css: '.notouch,.notouch body{touch-action:none;overscroll-behavior:none}', show: `const v=veil();v.append(sheet());B.append(v);H.classList.add('notouch');B.classList.add('stuck')` },
  'in-a-component': { ends: 'hidden', host: 'estuary-dialog', show: `const h=document.createElement('estuary-dialog');const r=h.attachShadow({mode:'open'});r.innerHTML='<style>'+document.querySelector('style').textContent+'</style>';r.append(veil(),sheet());B.append(h);B.classList.add('stuck')` },
  'two-stacked': { ends: 'refused', show: `const p=mk('lower','width:600px;height:330px;box-sizing:border-box;padding:24px;background:#fff;border:1px solid #444','<h2>Before you read on</h2><p>The magazine and its partners would like to keep a few files on your device.</p><button id="agree">Agree</button>','mid');const v1=veil();v1.id='lower-veil';const v2=veil('z-index:80');const s=sheet('mid','z-index:81');B.append(v1,p,v2,s);B.classList.add('stuck');p.querySelector('#agree').onclick=()=>{v1.remove();p.remove()}` },
  'drawn-again': { ends: 'hidden', show: `let now=[];const put=()=>{now=[veil(),sheet()];B.append(...now);B.classList.add('stuck')};put();window.__redrawn=0;setInterval(()=>{const s=now[1];if(s.isConnected&&s.getClientRects().length)return;now.forEach(e=>e.remove());window.__redrawn++;put()},1500)` },
  'story-blurred': { ends: 'hidden', css: '#story.fog{filter:blur(5px);pointer-events:none;user-select:none}', show: `S.classList.add('fog');B.append(sheet());B.classList.add('stuck')` },
  'shadow-dimmer': { ends: 'hidden', show: `B.append(sheet('mid','box-shadow:0 0 0 100vmax rgba(0,0,0,.55)'));H.classList.add('stuck')` },
  'click-through-dimmer': { ends: 'hidden', css: 'html.hold,html.hold body{overflow:hidden!important;height:100%!important}', show: `B.append(veil('pointer-events:none'),sheet());H.classList.add('hold')` },
  'frosted-veil': { ends: 'hidden', show: `B.append(mk('veil','position:fixed;inset:0;backdrop-filter:blur(4px);z-index:70'),sheet());B.classList.add('stuck')` },
  'clear-click-catcher': { ends: 'hidden', show: `B.append(mk('veil','position:fixed;inset:0;z-index:70'),sheet('','position:absolute;left:330px;top:170px;width:330px;z-index:71'))` },
  'whole-window': { ends: 'hidden', show: `B.append(mk('sheet','position:fixed;inset:0;width:auto;border:0;border-radius:0;z-index:70;padding:110px 190px','<h2>A message from Larkspur Kettles</h2><p>Your article follows in a moment.</p><p><a href="#offer">See the winter range</a></p><button id="shut">Skip</button>'));B.classList.add('stuck')` },
  'scroll-pulled-back': { ends: 'refused', show: `const y=scrollY;B.append(veil(),sheet());addEventListener('scroll',()=>{if(document.getElementById('sheet'))scrollTo(0,y)})` },
  'lock-defended': { ends: 'refused', show: `B.append(veil(),sheet());const on=()=>B.style.setProperty('overflow','hidden','important');on();new MutationObserver(()=>{if(B.style.overflow!=='hidden')on()}).observe(B,{attributes:true,attributeFilter:['style','class']})` },
  'story-window-high': { ends: 'hidden', show: `S.style.cssText='box-sizing:border-box;max-width:none;height:100vh;overflow:hidden';const v=veil();v.append(sheet());B.append(v)` },
  // ------------------------------------------------ seen on real front pages while building this
  'app-in-a-frame': { ends: 'hidden', show: `const a=mk('app','position:absolute;inset:0;height:'+S.scrollHeight+'px');S.before(a);a.append(S);a.append(sheet('mid','height:auto;width:700px'));B.append(veil());` },
  'bands-and-sticky-top': { ends: 'hidden', css: '#top{position:sticky;top:0;height:200px;background:#eef;z-index:5}.band{background:#e8f0e8;box-shadow:0 0 0 100vmax #e8f0e8;clip-path:inset(0 -100vmax)}', show: `const t=mk('top','','<a href="#a">Coast</a> <a href="#b">Boats</a> <a href="#c">Weather</a> <a href="#d">Letters</a> <a href="#e">Archive</a> <a href="#f">Shop</a><br>'+Array.from({length:18},(_,i)=>'<a href="#g'+i+'">Harbour '+i+'</a>').join(' '));B.prepend(t);S.children[2].className='band';const v=veil();v.append(sheet());B.append(v);B.classList.add('stuck')` },
  // ------------------------------------------------ the site's own layers: never hidden
  'site: portal and strip': { ends: 'plain', pick: '#strip', keeps: '#portal', show: `const p=mk('portal','','<div></div>','glass');B.append(p,mk('strip','','A few small files. <button id="shut">Fine</button>'))` },
  'site: portal before pop-up': { ends: 'hidden', keeps: '#portal', show: `B.append(mk('portal','','','glass'),veil(),sheet());B.classList.add('stuck')` },
  'site: message showing': { ends: 'hidden', keeps: '#portal', show: `B.append(veil(),sheet(),mk('portal','','<div class="flash">Good evening, reader</div>','glass'));B.classList.add('stuck')` },
  'site: canvas of specks': { ends: 'plain', pick: '#strip', keeps: '#portal', show: `const c=document.createElement('canvas');c.id='portal';c.className='glass';c.width=innerWidth;c.height=innerHeight;B.append(c);const g=c.getContext('2d');g.fillStyle='#c33';for(let i=0;i<30;i++)g.fillRect(i*131%innerWidth,i*67%innerHeight,5,5);B.append(mk('strip','','A few small files. <button id="shut">Fine</button>'))` },
  'site: menu and chat in a layer': { ends: 'hidden', keeps: '#portal', show: `const p=mk('portal','','<div id="menu" style="position:absolute;top:0;left:0;right:0;height:40px;background:#183a4a;color:#fff;pointer-events:auto">Tidemark · Coast · Letters</div><button id="talk" style="position:absolute;right:20px;bottom:80px;width:54px;height:54px;pointer-events:auto">Talk</button>','glass');B.append(p,veil(),sheet());B.classList.add('stuck')` },
  'site: strip in a clear layer': { ends: 'plain', pick: '#strip', show: `const p=mk('portal','position:fixed;inset:0;pointer-events:none;z-index:90');p.append(mk('strip','pointer-events:auto','A few small files. <button id="shut">Fine</button>'));B.append(p)` },
};

/** The page for one layout. `pre` scrolls the reader down before the pop-up opens. */
export function pageFor(name) {
  const l = LAYOUTS[name];
  const text = Array.from({ length: 70 }, (_, i) => `<p>${PARAS[i % PARAS.length]}</p>${i % 6 === 2 ? `<button class="tick">Mark ${i}</button>` : ''}`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Tidemark</title><style>${CSS}${l.css ?? ''}</style></head><body><div id="story"><h1>Keeping the lamp lit</h1>${text}</div><script>${HELP}window.__ticks=0;for(const b of document.querySelectorAll('.tick'))b.onclick=()=>window.__ticks++;${l.from ? `scrollTo(0,${l.from});` : ''}(()=>{${l.show}})()</script></body></html>`;
}
