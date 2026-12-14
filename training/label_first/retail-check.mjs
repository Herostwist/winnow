// New local retail stress test only. Never included in fitting or in live totals.
import { chromium } from '@playwright/test';
import { build } from 'esbuild';
import { resolve } from 'node:path';
import { mkdirSync, writeFileSync } from 'node:fs';
const folder = 'logs/sunday13/retail';
mkdirSync(folder,{recursive:true});
const {outputFiles} = await build({entryPoints:['training/label_first/extract.mjs'],
  bundle:true,write:false,format:'iife',globalName:'experiment',platform:'browser',
  plugins:[{name:'frozen',setup(b){
    b.onResolve({filter:/^\.\.\/\.\.\/src\//},args=>({path:resolve('.build-src-r11c',args.path.slice(6))}));
  }}]});
const icon = colour => '<img width="176" height="114" alt="Satchel" src="data:image/svg+xml,' +
  encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="176" height="114"><path fill="#f0eff0" d="M0 0h176v114H0z"/><rect x="66" y="16" width="44" height="38" rx="15" fill="none" stroke="#423533" stroke-width="6"/><rect x="31" y="31" width="114" height="72" rx="9" fill="${colour}"/><path d="M31 46Q88 83 145 46" fill="none" stroke="white"/><rect x="82" y="59" width="12" height="13" rx="2" fill="#f4c463"/></svg>`) + '">';
const tile = '<a href="/city">'+icon('#994121')+'City satchel</a>';
const price = '<strong>£32.50</strong>';
const label = '<small>Sponsored</small>';
const buy = tile+price;
const cases = [
  ['price-after', '<div>'+label+tile+'</div>'+price],
  ['badge-bottom', buy+'<small>Sponsored listing</small>'],
  ['two-links', label+buy+'<a href="/details">See colours</a>'],
  ['card-action', label+buy+'<button>Save item</button>'],
  ['nested', '<div><section>'+label+'</section>'+tile+'</div><div>Free delivery '+price+'</div>'],
  ['localised', '<small lang="de">Anzeige</small>'+tile+'<strong>29,95 €</strong>'],
  ['split', '<small><i>Sp</i><i>on</i><i>so</i><i>red</i></small>'+buy],
  ['linked', '<a href="/city">'+icon('#994121')+label+'City satchel</a>'+price],
  ['catalogue-title','<a href="/book">'+icon('#994121')+'<small>Advertising</small></a>Marketing textbook '+price, false],
  ['topic-link','<a href="/category"><small>Ads</small></a>'+buy,false],
  ['review-text',buy+'<p>Was this review <small>Sponsored</small> or independent?</p>',false],
  ['promotion-filter','<button><small>Promoted</small></button>'+buy,false],
  ['initials',buy+'<span>Reviewed by </span><small>AD</small>',false],
  ['notice',buy+'<p>Order status: <small>Promotion</small> ends Friday</p>',false],
  ['sponsor-credit','<small>Sponsored by</small><a href="/donor">Local Trust</a>'+tile+'Community raffle',false],
  ['group-heading','<h3><small>You may also like</small></h3>'+tile+'<a href="/bag">Overnight bag</a>',false]
];
const browser = await chromium.launch();
try {
  const page = await browser.newPage({viewport:{width:780,height:365}});
  await page.route('**/*', route=>route.abort());
  const results=[];
  for(const [name,content,unit=true] of cases){
    const neighbour = '<li><a href="/day">'+icon('#34616a')+'Day bag</a>£24.50</li>';
    const html = `<!doctype html><html lang=en><meta charset=utf-8><style>
    body{font:16px/1.2 sans-serif} ul{display:flex;gap:12px;padding:0}li{list-style:none;width:192px;padding:14px;border:1px solid #bcc}
    a,img,small,strong{display:block}small{font-size:13px}a{color:#036} h3,p{margin:0} </style>
    <main><h2>Shop · ${name}</h2><ul>${neighbour}<li>${content}</li>${neighbour}</ul></main>`;
    await page.route('**/*',route=>route.fulfill({contentType:'text/html',body:html}),{times:1});
    await page.goto('https://shop.example/'+name);
    const truth=[['li:nth-child(2) small',unit?'li:nth-child(2)':null]];
    const data=await page.evaluate(outputFiles[0].text+'\nexperiment.scan('+JSON.stringify(truth)+')');
    if(!await page.evaluate(()=>[...document.images].every(i=>i.naturalWidth>0))) throw Error('Empty picture');
    await page.screenshot({path:folder+'/'+name+'.jpg'});
    results.push({name,unit,...data});
  }
  writeFileSync(folder+'/cases.json',JSON.stringify(results));
  writeFileSync(folder+'/sheet.html','<style>img{width:390px}</style>'+results.map(x=>'<img src="'+x.name+'.jpg">').join(''));
  console.log(results.map(x=>[x.name,x.labels.length]));
} finally { await browser.close(); }
