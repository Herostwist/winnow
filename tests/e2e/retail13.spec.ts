// Local fixtures and the shipped built-in classifier. All hostnames resolve to loopback.
import { expect, test } from '@playwright/test';
import { startFixtureServer } from '../../fixtures/server.mjs';
import { launchWithExtension, configure, scrollThrough, tabIdFor, waitForQuiet } from '../harness.mjs';
import type { App } from './interim7c-helpers.ts';

let app: App;
let server: import('node:http').Server;
let port = 0;
test.beforeAll(async () => {
  server = await startFixtureServer(0);
  port = (server.address() as { port: number }).port;
  app = await launchWithExtension({ headless: true, mapAll: true });
  await configure(app.sw, { mode: 'auto', backend: { kind: 'builtin', hybrid: false } });
});
test.afterAll(async () => {
  await app?.close();
  server?.close();
});

async function scan(file: string, body: string) {
  const page = await app.context.newPage();
  const url = `http://store.test:${port}/${file}`;
  await page.route(url, route => route.fulfill({ contentType: 'text/html', body }));
  await page.goto(url);
  await scrollThrough(page, 100);
  await waitForQuiet(app.sw, await tabIdFor(app.sw, url), { quietMs: 900, timeoutMs: 20000 });
  return page;
}

const grid = (items: string, heading: string, lang = 'es') => `<!doctype html><html lang="${lang}"><meta charset="utf-8"><style>
  body{font:14px sans-serif}main{display:grid;grid-template-columns:repeat(4,230px);gap:10px}
  article{position:relative;min-height:350px;border:1px solid #ddd;padding:10px}
  b,a,span{display:block}small{position:absolute;bottom:8px;right:8px;font:11px sans-serif}
  img,.pending{display:block;width:192px;height:158px}
  </style><h1>${heading}</h1><main>${items}</main>`;

const image = '<img src="/img/192x158/item.svg" alt="Product photograph">';

const modes = ['retail', 'appeals', 'classifieds', 'single-price', 'all-labelled', 'category'] as const;
for (const mode of modes) test(`partly loaded, unlinked grid keeps organic items — ${mode}`, async () => {
  const items = Array.from({length: 12}, (_, i) => {
    const paid = i === 1 || i === 9;
    const badge = paid || mode === 'all-labelled' ? 'Patrocinado' :
      mode === 'category' ? (i % 2 ? 'Solicitado' : 'Disponible') : '';
    const price = mode === 'single-price' ? 10 : 13 + i;
    const title = mode === 'appeals' ? 'Donación mensual' : 'Auriculares inalámbricos';
    const action = mode === 'classifieds' ? 'Contactar al vendedor' : 'Agregar al carro';
    return `<article id="p${i}"><div role="button" tabindex="0">
      ${i < 5 ? image : '<picture class="pending"></picture>'}
      <b>${title} ${i}</b><span>Por la tienda</span><span>$  ${price}.990</span>
      <span>Envío gratis</span><span>Llega mañana</span>
      <button>${action}</button><div>${badge ? '<small>' + badge + '</small>' : ''}</div>
    </div></article>`;
  }).join('');
  const page = await scan(mode + '.html', grid(items, mode === 'appeals' ? 'Apadrina un animal' : 'Resultados'));
  await expect(page.locator('article')).toHaveCount(12);
  for (let i = 0; i < 12; i++) {
    const item = page.locator('#p' + i);
    if (mode === 'retail' && (i === 1 || i === 9)) await expect(item).toBeHidden({ timeout: 2000 });
    else {
      await expect(item).toBeVisible({ timeout: 2000 });
      await expect(item.locator('[data-winnow]')).toHaveCount(0, { timeout: 2000 });
    }
  }
  await page.close();
});


for (const gift of ['explicit', 'unlabelled', 'appeal']) test('an offer among priced products — ' + gift, async () => {
  const items = Array.from({ length: 12 }, (_, i) => {
    const word = gift === 'appeal' ? 'Sponsored' : 'Ad';
    const badge = i === 4 && gift !== 'unlabelled' ? '<div><small>' + word + '</small></div>' : '';
    const offer = [4, 7].includes(i) ? 'FREE with any purchase' : '£' + (10 + i) + '.99';
    return `<article id="p${i}"><div><div><a href="/shop/${i}">${image}
      <span>Wired lightweight sport earphones with microphone, carrying case and twelve interchangeable earbuds model ${i}</span>
      <span>1K+ sold</span><span>Free shipping</span><span>4.7 (300)</span><span>${offer}</span></a>${badge}</div></div></article>`;
  }).join('');
  const page = await scan('gift.html', grid(items, gift === 'appeal' ? 'Sponsor an animal' : 'Shop headphones', 'en'));
  await expect(page.locator('article')).toHaveCount(12);
  for (let i = 0; i < 12; i++) {
    const item = page.locator('#p' + i);
    if (i === 4 && gift === 'explicit') await expect(item).toBeHidden({ timeout: 2000 });
    else {
      await expect(item).toBeVisible({ timeout: 2000 });
      await expect(item.locator('[data-winnow]')).toHaveCount(0, { timeout: 2000 });
    }
  }
  await page.close();
});

for (const mode of ['status', 'appeal', 'directory', 'section', 'nav', 'store'] as const) test('priced profiles and products — ' + mode, async () => {
  const shop = mode === 'store';
  const directory = mode === 'directory' || mode === 'nav' || mode === 'section';
  const tagName = mode === 'directory' ? 'div' : mode;
  const items = Array.from({ length: 12 }, (_, i) => {
    const name = shop ? 'Canvas pack ' + i : 'Skipper ' + i;
    const tag = i % 3 === 1 ? 'Sponsored' : mode === 'status' ? 'Awaiting adoption' : directory ? 'Available' : 'New';
    return `<article id="item${i}"><small>${tag}</small><a href="/profile/${i}">${image}<h3>${name}</h3></a>
      <strong>£${i + 9}.99</strong><p>${shop ? 'Free delivery' : 'per month'}</p>
      <button>${shop ? 'Add to basket' : 'Meet ' + name}</button></article>`;
  }).join('');
  const heading = mode === 'appeal' ? 'Help us care for wildlife' : 'Our collection';
  const content = directory
    ? grid(items, 'Sponsor a rescue cat', 'en').replace('<main>', `<p>Monthly gifts support the cats at our sanctuary.</p><${tagName}><label>Order by<select><option>Name</option></select></label></${tagName}><output></output><main>`)
    : grid(items, heading, 'en');
  const page = await scan(mode + '-profiles.html', content);
  for (let i = 0; i < 12; i++) {
    const item = page.locator('#item' + i);
    if (shop && i % 3 === 1) await expect(item).toBeHidden();
    else await expect(item.locator('button')).toBeVisible();
  }
  await page.close();
});

for (const mode of ['brand', 'all', 'no checkout', 'unrelated'] as const) test('branded badges — ' + mode, async () => {
  const items = Array.from({length: 12}, (_, i) => {
    const tag = mode === 'all' || i % 3 === 1 ? (mode === 'unrelated' ? 'Club' : 'Quay') + ' | Sponsored' : 'New';
    return `<article id="item${i}"><small>${tag}</small><a href="/goods/${i}">${image}<h3>Quay canvas pack ${i}</h3></a>
      <strong>£${i + 9}.99</strong><p>Free delivery</p><button>${mode === 'no checkout' ? 'More info' : 'Add to basket'}</button></article>`;
  }).join('');
  const page = await scan(mode.replace(' ', '-') + '-brands.html', grid(items, 'Camping', 'en'));
  for (let i = 0; i < 12; i++) {
    const item = page.locator('#item' + i);
    if (mode === 'brand' && i % 3 === 1) await expect(item).toBeHidden();
    else await expect(item.locator('button')).toBeVisible();
  }
  await page.close();
});

for (const variant of ['products', 'appeals', 'allBadged', 'nestedLinks'] as const) {
  test('deeply nested labels on a long list — ' + variant, async () => {
    // The disclosure is eight levels below the repeated item, next to the
    // checkout button. The repeated footer is not a separate paid unit.
    const picture = '<img width="194" height="115" alt="Product photograph" src="data:image/svg+xml,' +
      encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="194" height="115"><rect width="100%" height="100%" fill="orange"/></svg>') + '">';
    const charity = variant === 'appeals';
    const items = Array.from({ length: 76 }, (_, i) => {
      const tag = i % 6 === 1 || variant === 'allBadged' ? 'Sponsored' : 'New';
      const badge = '<span><span>' + tag + '</span></span>';
      const link = '/item/' + i;
      return `<li id="item${i}"><div><div>
        <div><a href="${link}">${picture}<h3>${charity ? 'Skipper' : 'Shampoo'} ${i}</h3></a>
        <div>$${i + 9}.00 ${charity ? 'per month' : ''}</div></div>
        <div><div><button>${charity ? 'Meet Skipper' : 'Add to bag'}</button><div><p>
         ${variant === 'nestedLinks' ? '<a href="/glossary">' + badge + '</a>' : badge}
        </p></div></div></div></div></div></li>`;
    }).join('');
    const html = `<!doctype html><html lang=en><style>body{margin:0;font:16px sans-serif}
      ul{display:grid;grid-template-columns:repeat(4,1fr);gap:4px;list-style:none;padding:0}
      li{padding:8px}img{width:194px;height:115px}p{display:inline;font-size:12px}
      li>div>div>div:last-child{height:52px}</style><h1>${charity ? 'Sponsor a rescue cat' : 'All products'}</h1>
      <output></output><ul>${items}</ul>`;
    const page = await scan('long-' + variant + '.html', html);
    try {
      expect(await page.locator('li img').evaluateAll(images => images.filter(im => (im as HTMLImageElement).naturalWidth > 0).length)).toBe(76);
      const result = await page.locator('li').evaluateAll(els => els.map(el =>
        el.closest('[data-winnow=hold], [data-winnow=hide]') ? 'whole' :
          el.querySelector('[data-winnow=hold], [data-winnow=hide]') ? 'part' : 'kept'));
      expect(result).toEqual(Array.from({length:76}, (_, i) => variant === 'products' && i % 6 === 1 ? 'whole' : 'kept'));
    } finally {
      await page.close();
    }
  });
}

for (const mode of ['plain', 'branded', 'otherBrand', 'shortBrand', 'all', 'mixedBadges', 'noPeers', 'glossary', 'appeal', 'noCart', 'title', 'editorial'] as const) {
  test('disclosure inside the product link — ' + mode, async () => {
    const picture = '<img alt="Canvas bag" src="data:image/svg+xml,' + encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="192" height="158"><rect x="40" y="35" width="100" height="110" fill="purple"/></svg>') + '">';
    const items = Array.from({ length: 12 }, (_, i) => {
      const tag = i % 3 === 1 || mode === 'all'
        ? (mode === 'branded' ? 'Quay | ' : mode === 'otherBrand' ? 'Docks | ' : mode === 'shortBrand' ? 'AB|' : '') + 'Sponsored' : mode === 'mixedBadges' ? 'Quay | Sponsored' : 'New';
      const badge = '<small>' + tag + '</small>';
      const title = `<h3>${mode === 'title' ? badge : ''}Quay canvas bag ${i}</h3>`;
      const glossary = mode === 'glossary';
      return `<article id="item${i}">${glossary ? '<a href="/dictionary">' + badge + '</a>' : ''}
        <a href="/goods/${i}">${mode === 'title' || glossary ? '' : badge}${picture}${title}</a>
        <strong>£${i + 9}.99</strong><p>Free delivery</p>
        <button>${mode === 'noCart' || (mode === 'noPeers' && i % 3 !== 1) ? 'See details' : 'Add to basket'}</button>
        ${mode === 'editorial' ? '<a href="/reviews">Read our comparison</a>' : ''}</article>`;
    }).join('');
    const page = await scan('inside-' + mode + '.html', grid(items, mode === 'appeal' ? 'Sponsor a rescue cat' : 'Camping', 'en'));
    try {
      expect(await page.locator('article img').evaluateAll(images => images.filter(im => (im as HTMLImageElement).naturalWidth > 0).length)).toBe(12);
      const actual = await page.locator('article').evaluateAll(items => items.map(el =>
        [el, ...el.querySelectorAll('a,button,img,h3,small')].every(node => node.checkVisibility()) ? 'kept' :
          !el.checkVisibility() ? 'gone' : 'partial'));
      expect(actual).toEqual(Array.from({ length: 12 }, (_, i) =>
        (mode === 'plain' || mode === 'branded') && i % 3 === 1 ? 'gone' : 'kept'));
    } finally { await page.close(); }
  });
}

// A priced collection does not stop being a catalogue. Vary the work
// format and the name of the creator in the same fields across peers.
for (const mode of ['format', 'creator', 'collection', 'sale'] as const) {
  test('catalogue fields are not disclosures — ' + mode, async () => {
    const entries = Array.from({ length: 12 }, (_, n) => {
      const form = ['Poster', 'Handbill', 'Print'][n % 3];
      const name = ['Dawn', 'Harbour', 'Orchard', 'Sponsored'][n % 4];
      const kind = n === 4 ? 'Advertisement' : form;
      const field = mode === 'creator' ? name : mode === 'collection' ? (n === 2 ? 'Ad' : form) : kind;
      const meta = mode === 'sale' ? (n === 4 ? '<small>Sponsored</small>' : '') : `<small>${field}</small>`;
      return `<article><a href="/work/${n}">${image}<h3>Design collection no. ${n}</h3></a>
        ${meta}<div>£${12 + n}.00</div><button>Add to basket</button></article>`;
    }).join('');
    const page = await scan('archive-' + mode + '.html', grid(entries, 'Museum shop', 'en'));
    try {
      const hidden = await page.locator('article').evaluateAll(items => items.flatMap((item, n) =>
        item.getClientRects().length && !item.querySelector('[data-winnow]') ? [] : [n]));
      expect(hidden).toEqual(mode === 'sale' ? [4] : []);
    } finally { await page.close(); }
  });
}

// A checkout can offer saving the current product. An independent action
// in the same spot, or a label that describes the catalogue, must stay.
for (const variant of ['save', 'stock', 'lonely', 'other', 'controls', 'caption', 'format', 'appeal', 'sparse', 'nonProduct'] as const) {
  test('linked checkout evidence — ' + variant, async () => {
    const photo = 'data:image/svg+xml,' + encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="192" height="158"><circle cx="96" cy="85" r="60" fill="olive"/></svg>');
    const items = Array.from({ length: 12 }, (_, i) => {
      const paid = i % 3 === 1;
      const stock = ['stock','sparse','nonProduct'].includes(variant);
      const status = stock ? (variant === 'sparse' && !paid ? 'Coming soon' :
        variant === 'nonProduct' ? 'How we keep products in stock' : 'In stock') : 'Free delivery';
      const badge = paid ? 'Birch | Sponsored' : variant === 'format' ? 'Etching' : 'New';
      const action = variant === 'other' ? 'Check train times' : 'Save for later';
      const extra = stock || (variant === 'lonely' && !paid) ? '' :
        `<button aria-label="${action}" ${variant === 'controls' ? 'aria-controls="map"' : ''}>${variant === 'caption' ? 'Read article' : '♡'}</button>`;
      return `<article><a href="/detail/${i}"><small>${badge}</small><img src="${photo}"><h3>Birch mug ${i}</h3></a>
        <strong>£${i+10}.99</strong><p>${status}</p><button>Add to basket</button>${extra}</article>`;
    }).join('');
    const page = await scan('checkout-' + variant, grid(items, variant === 'appeal' ? 'Sponsor a rescue cat' : 'Stoneware', 'en'));
    try {
      const cards = page.locator('article');
      const states = await cards.evaluateAll(nodes => nodes.map(el => !el.checkVisibility({visibilityProperty:true}) ? 'gone' :
        [...el.querySelectorAll('a, small, img, button, h3, p')].every(e => e.checkVisibility({visibilityProperty:true})) ? 'kept' : 'partial'));
      expect(states).toEqual(Array.from({length:12}, (_,i) =>
        (variant === 'save' || variant === 'stock') && i % 3 === 1 ? 'gone' : 'kept'));
      const button = cards.first().locator('button').last();
      await button.evaluate(b=>b.addEventListener('click', e=>{if(e.isTrusted) b.setAttribute('data-used','yes')}));
      await button.click();
      await expect(button).toHaveAttribute('data-used','yes');
    } finally {await page.close()}
  });
}

for (const mode of ['simple', 'closed', 'story', 'query', 'late']) {
  test('keep a checkout and its product title together — ' + mode, async () => {
    const cards = Array.from({length: 3}, (_, i) => {
      const title = '/browse?item=' + i;
      const help = mode === 'simple' ? '' : `
        <button aria-expanded="false" aria-controls="help${i}">Recycled materials</button>
        <div id="help${i}" hidden><h3>Packaging</h3><a href="/packaging">Learn more</a></div>`;
      return `<article id="p${i}"><a href="${title}">${image}</a><section>
        <div>${i === 1 ? '<small>Sponsored</small><button aria-label="Why this ad?">i</button>' : '<small>New</small>'}
        <h2><a href="${title}">Gull padded case ${i}</a></h2></div>
        <div id="price${i}"><a href="${mode === 'query' ? '/browse?item=9' : title}">£${i + 11}.00</a>
        <p>Free delivery</p>${help}${mode === 'story' ? '<a href="/news">Storm closes bridge</a>' : ''}
        <button>Add to basket</button></div></section></article>`;
    }).join('');
    const page = await scan('options-' + mode + '.html', `<!DOCTYPE html><style>
      body{font:16px sans-serif}article{display:flex;width:900px;margin:12px;gap:10px}
      section{width:660px}section>div{min-height:88px}h2,h3,p{margin:6px}
      button{display:block}small{font-size:12px}</style><h1>Phone cases</h1>
      <main>${cards}</main>`);
    try {
      await expect(page.locator('#p0 h2')).toBeVisible();
      await expect(page.locator('#p2 h2')).toBeVisible();
      if (mode === 'simple') {
        await expect(page.locator('#p1')).toBeHidden();
      } else {
        await expect(page.locator('#p1 h2')).toBeVisible();
        await expect(page.locator('#p1 img')).toBeVisible();
        await expect(page.getByText('Add to basket').nth(1)).toBeVisible();
        if (mode === 'story') await expect(page.locator('#p1 a[href="/news"]')).toBeVisible();
        if (mode === 'late') {
          await page.locator('#price1').evaluate(el => el.insertAdjacentHTML('beforeend', '<button>Restore account</button>'));
          await page.waitForTimeout(900);
          await expect(page.getByText('Restore account')).toBeVisible();
        }
      }
    } finally { await page.close(); }
  });
}

for (const mode of ['emphasis','nested','icon','years','both','span','number','poster first','staff','after','dated','after sale','sale'] as const) {
  test('catalogue field keeps its meaning across markup — ' + mode, async () => {
    const gridItems = Array.from({length:12},(_,i) => {
      const marked = i%3 === 1;
      const title = 'Harbour print ' + i;
      const value = mode.endsWith('sale') ? 'Sponsored' : 'Advertisement';
      const field = mode === 'years' || mode === 'both' ? 'Poster ' + (i%2 ? 1950 : 1965) :
        mode === 'number' ? 'Poster #' + i : mode.endsWith('sale') ? 'New' :
        mode === 'dated' ? '1950' : mode === 'after' ? 'Print 1965' : 'Poster';
      const tag = marked ? mode === 'emphasis' ? 'strong' : 'small' : mode === 'span' ? 'span' : 'small';
      const badge = '<' + tag + '>' + (marked ? value : field) + '</' + tag + '>';
      const prefix = marked && mode === 'icon' ? '<span aria-hidden="true">★</span>' :
        marked && mode === 'staff' ? '<span title="Featured">★</span>' : '';
      const heading = marked && ['nested','both'].includes(mode) ? '<div>' + badge + '</div>' :
        !marked && mode === 'poster first' ? '<div><b>' + field + '</b></div>' : badge;
      const link = `<a href="/prints/${i}">${image}<h3>${title}</h3></a>`;
      const after = ['after','dated','after sale'].includes(mode);
      return `<article id="c${i}">${prefix}${after ? link + heading : heading + link}
        <strong>£${12+i}.99</strong><p>Free delivery</p><button onclick="this.textContent='Added'">Add to basket</button></article>`;
    }).join('');
    const page = await scan('prints-' + mode.replace(' ','-') + '.html', grid(gridItems,'Museum shop','en'));
    try {
      const hidden = await page.locator('article').evaluateAll(cards => cards.flatMap((c,i)=>
        c.checkVisibility() && !c.querySelector('[data-winnow]') ? [] : [i]));
      expect(hidden).toEqual(mode.endsWith('sale') ? [1,4,7,10] : []);
      const button = page.locator(mode.endsWith('sale') ? '#c0 button' : '#c1 button');
      await button.click();
      await expect(button).toHaveText('Added');
    } finally {await page.close()}
  });
}
