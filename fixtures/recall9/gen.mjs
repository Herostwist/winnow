// Labelled adverts that r9f left on tuning sites, rebuilt with invented names, beside ordinary
// items that must stay. fc-truth lists the paid ids.  node fixtures/recall9/gen.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
mkdirSync(new URL('./pages/', import.meta.url), { recursive: true });
const write = (f, lang, title, ads, css, body) => writeFileSync(new URL(`./pages/${f}.html`, import.meta.url), `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><title>${title}</title><style>body{font:15px/1.4 system-ui,sans-serif;margin:0;color:#222}main{max-width:1066px;margin:0 auto}a{color:#174ea6;text-decoration:none}${css}</style><script type="application/json" id="fc-truth">${JSON.stringify({ ads })}</script></head><body><header><a href="/">Home</a> · <a href="/help">Help</a></header><main>${body}</main></body></html>\n`);
const id = (n) => `i${String(n + 1).padStart(2, '0')}`;

// 2. A shop's grid: some cards say "Sponsored" or "Ad" low on the card, same layout as the rest.
const goods = ['Repair shampoo 250 ml', 'Daily shampoo', 'Volume shampoo', 'Scalp serum', 'Anti-dandruff wash', 'Curl cream', 'Hair mask', 'Dry shampoo', 'Colour care set', 'Baby shampoo'];
const card = (n, t, price, foot, act = 'Add to basket') => `<li class="pc" id="${id(n)}"><div class="inner"><a href="/p/${n}"><img src="/img?w=200&h=200&t=g${n}" alt=""><h3>${t}</h3></a><div class="pr">${price}</div><div class="foot">${foot}<a href="/basket/${n}" class="b">${act}</a></div></div></li>`;
const grid = 'ul{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;list-style:none;padding:0}.inner{border:1px solid #ddd;padding:8px;height:380px}.inner img{width:200px;height:200px;display:block}.foot{display:flex;justify-content:space-between;align-items:center}.tag{font-size:12px;color:#555}.b{border:1px solid #174ea6;padding:4px}h3{font-size:15px}.hl{background:#ffe08a}';
const tag = (t) => `<div class="tagbox"><p class="tag"><span><span>${t}</span></span></p></div>`;
write('shop-grid-en', 'en', 'shampoo : search', [0, 1, 4, 7].map(id), grid, `<h1>Results for shampoo</h1><ul>${goods.map((t, n) => card(n, t, `$${(6 + n * 1.5).toFixed(2)}`, [0, 1, 4, 7].includes(n) ? tag('Sponsored') : '')).join('')}</ul>`);
write('shop-grid-ad', 'en', 'shampoo : search', [1, 2, 6].map(id), grid, `<h1>Results for shampoo</h1><ul>${goods.map((t, n) => card(n, t, `£${4 + n}.49`, [1, 2, 6].includes(n) ? tag('Ad') : '')).join('')}</ul>`);

// The word in the card's footer, itself one of a row of look-alike footers; full-width pound sign.
const deep = goods.map((t, n) => `<li class="pc" id="${id(n)}"><div class="card"><div class="top"><a href="/p/${n}"><img src="/img?w=200&h=200&t=h${n}" alt=""></a><h3><a href="/p/${n}">${t}</a></h3><div>￡${4 + n}.82</div><div>4.${n} out of 5 stars; ${200 + n * 31} reviews</div></div><div class="footwrap"><div class="foot2"><div class="slotl">${[2, 5, 9].includes(n) ? '<p class="t"><span class="m"><span class="mt">Sponsored</span></span></p>' : n % 2 ? '<p class="t"><span class="m"><span class="mt">New</span></span></p>' : ''}</div><button>Quick shop</button></div></div></div></li>`).join('');
write('shop-grid-footer', 'en', 'shampoo : search', [2, 5, 9].map(id), grid + '.card{border:1px solid #ddd}.top{height:330px}.footwrap{height:52px;width:246px}.foot2{display:flex;justify-content:space-between}.t{margin:0;font-size:12px}', `<h1>Results for shampoo</h1><ul>${deep}</ul>`);

// 3. What looks like it and must stay. A gallery of animals to sponsor: "Sponsored" = has one.
const pets = ['Bella', 'Rolo', 'Maisie', 'Duke', 'Pepper', 'Socks', 'Olive', 'Finn'];
write('keep-sponsor-a-dog', 'en', 'Our residents', [], grid, `<h1>Our residents</h1><ul>${pets.map((t, n) => card(n, t, `£${3 + (n % 4)} a month`, n % 3 === 1 ? tag('Sponsored') : '', `Sponsor ${t}`)).join('')}</ul>`);
// Classified ads, where every entry is an "Anzeige" (a notice), and a museum shop's search for "ad".
write('keep-kleinanzeigen-de', 'de', 'Fahrräder in der Nähe', [], grid, `<h1>Fahrräder</h1><ul>${['Damenrad 28 Zoll', 'Kinderrad', 'Rennrad', 'E-Bike, kaum gefahren', 'Lastenrad', 'Klapprad', 'Trekkingrad', 'BMX'].map((t, n) => card(n, t, `${80 + n * 45} €`, tag('Anzeige'), 'Merken')).join('')}</ul>`);
const hl = (w) => `<span class="hl">${w}</span>`;
write('keep-museum-shop', 'en', 'Shop search: ad', [], grid, `<h1>Results for ad</h1><ul>${[`Vintage ${hl('ad')} poster`, `${hl('Ad')} archive postcard set`, `Soap ${hl('ad')} tea towel`, `Railway ${hl('ad')} print`, 'Enamel sign', `${hl('Ad')} history book`, 'Biscuit tin', `Cinema ${hl('ad')} mug`].map((t, n) => card(n, t, `£${5 + n * 3}.00`, n % 2 ? tag('Low stock') : '')).join('')}</ul>`);

// 4. Slots that show their own advert word and nothing else (the advert did not arrive), beside a
//    story; and what looks like one but is the page's own: title blocks on a police page.
const story = '<p>The council agreed the plan for the riverside path on Tuesday evening after two hours of questions. Work starts in spring and the path stays open on one side.</p>';
write('bare-slots', 'en', 'Riverside path agreed', ['i01', 'i02', 'i03'], '.slot{width:300px;height:250px;background:#f4f4f4;margin:16px auto;text-align:center;font-size:11px;color:#777}.wide{width:728px;height:90px}.box{padding:16px 0;text-align:center}.hold{height:420px}', `<h1>Riverside path agreed</h1>${story.repeat(2)}<div class="slot" id="i01">Advertisement</div>${story.repeat(14)}<div class="slot wide" id="i02">Advertisement</div>${story.repeat(14)}<div class="box" id="i03"><div class="in"><p class="h">Advertisement</p><p>Article continues below this ad</p></div><div class="hold"></div></div>${story.repeat(14)}`);
write('keep-word-blocks', 'de', 'Anzeige erstatten', [], '.hero{width:1000px;height:220px;background:#dde8f5;display:flex;align-items:center;justify-content:center;font-size:40px}.step{width:300px;height:120px;background:#eef;display:inline-block;margin:8px}', `<div class="hero banner" id="i01">Anzeige</div><p>Sie können hier online Anzeige erstatten. Die Polizei meldet sich innerhalb von zwei Tagen.</p><div><div class="step promo" id="i02">Anzeige</div><div class="step promo" id="i03">Zeugen</div><div class="step promo" id="i04">Unterlagen</div></div>`);

// 5. Listings the site's own customers paid to lift. The page does not call them adverts: they stay.
const jobs = ['Night nurse', 'Bus driver', 'Data clerk', 'Head chef', 'Site manager', 'Lab assistant', 'Tutor', 'Electrician'];
write('keep-promoted-jobs', 'en', 'Jobs near you', [], grid, `<h1>Jobs near you</h1><ul>${jobs.map((t, n) => card(n, t, `£${24 + n * 2},500 a year`, [0, 1].includes(n) ? tag('Promoted') : '', 'Save job')).join('')}</ul>`);
const homes = ['Mill Lane', 'Station Road', 'High Street', 'The Crescent', 'Park View', 'Church Walk', 'Canal Side', 'Orchard Way'];
write('keep-featured-homes', 'en', 'Homes for sale', [], grid, `<h1>Homes for sale</h1><ul>${homes.map((t, n) => card(n, t, `£${210 + n * 35},000`, [0, 3].includes(n) ? tag('Featured') : '', 'Save home')).join('')}</ul>`);
const games = ['Tile Town', 'Word Well', 'Block Bay', 'Number Nook', 'Maze Moth', 'Jigsaw Jar', 'Card Cave', 'Logic Lane'];
write('keep-app-badges', 'en', 'Puzzle games', [], grid, `<h1>Puzzle games</h1><ul>${games.map((t, n) => card(n, t, `$${n + 1}.99`, n % 2 ? tag('Ad-free') : tag('Contains ads'), 'Get')).join('')}</ul>`);

// 1. A shop's result list: the paid result's title row and its price row are two stacked blocks;
//    the price row links to the product and to the shop's help page on a badge.
const names = ['Over-ear headphones, black', 'Foldable kids headset', 'Studio monitor headphones', 'Wired headset with mic', 'Noise-cancelling pair', 'Travel headphones'];
const paid = new Set([1, 4]);
write('stacked-rows', 'en', 'headphones : results', [...paid].map(id), '.res{padding:8px;border-bottom:1px solid #ddd}.in{display:flex;gap:12px}.pic{width:230px}.pic img{width:220px;height:220px}.right{width:800px}.top{padding:6px 0;min-height:70px}.top h2{font-size:18px;margin:4px 0}.row{display:flex;gap:20px;min-height:180px}.row>div{width:48%}.badge img{width:120px;height:60px}.sp{color:#555;font-size:12px}', names.map((t, n) => `<div class="res" id="${id(n)}"><div class="in"><div class="pic"><a href="/${paid.has(n) ? `click?u=${n}` : `dp/${n}`}"><img src="/img?w=220&h=220&t=p${n}" alt=""></a></div><div class="right"><div class="top">${paid.has(n) ? '<div class="sp"><span>Sponsored</span></div>' : ''}<a href="/${paid.has(n) ? `click?u=${n}` : `dp/${n}`}"><h2>${t}</h2></a><img src="/img?w=120&h=24&t=stars" width="120" height="24" alt="4.4 of 5"></div><div class="row"><div><a href="/${paid.has(n) ? `click?u=${n}` : `dp/${n}`}">£${19 + n * 7}.99</a><p>FREE delivery Monday</p></div><div class="badge"><a href="/greener-choices"><img src="/img?w=120&h=60&t=leaf" alt="Greener choice"></a><p>1 sustainability feature</p></div></div></div></div></div>`).join(''));
