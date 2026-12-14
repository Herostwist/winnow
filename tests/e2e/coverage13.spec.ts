import { test, expect } from '@playwright/test';
import { getState, setup10, sleep, type App } from './ui10-helpers.ts';

let app: App;
let port: number;
let close: () => Promise<void>;
const img = '<img width="600" height="200" alt="" src="data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'600\' height=\'200\'/%3E">';
const intro = '<!doctype html><meta charset="utf-8"><style>body{font:16px/1.5 Georgia;margin:24px}span{display:block;font:11px Arial;color:#666}.slot{padding:8px;max-width:720px;margin:16px 0;border:1px solid #eee}iframe{border:0}</style><h1>Town news</h1>';
const tail = '<p style="height:1500px">Read the news</p>';
const feed = '<!doctype html><body style="margin:0;display:flex">' + [1,2,3].map(i =>
  `<a style="display:block;width:92px;height:230px" href="http://paper.test:{{PORT}}/article/${i}">More news about local schools ${i}</a>`).join('');
const lead = '<!doctype html><body style="margin:0"><a href="http://paper.test:{{PORT}}/local" style="display:block;height:140px">' +
  img.replace('600', '300').replace('200"', '110"') + 'Local flood defences</a>' +
  [1, 2].map(i => `<a href="http://paper.test:{{PORT}}/story/${i}" style="display:block;height:55px">Residents make plans for the river ${i}</a>`).join('');
const frame = (id: string, path: string) => `<div class="slot" id="${id}"><span>Advertisement</span><iframe width="300" height="250" src="http://provider.test:{{PORT}}/${path}"></iframe></div>`;
const item = 'Wool walking socks for country hikes';
const mixed = (id: string, title: string, extra: string) => `<div style="display:flex;width:810px" id="${id}"><div><a href="/clip"><video width="320" height="180" aria-label="Sponsored video. ${title}"></video></a>${extra}</div><div style="width:410px"><span>Sponsored</span><a href="/product"><img width="240" height="140" alt="${item}">${item}</a> £15</div></div>`;

function delayed(start:string, final:string) {
  return '<!doctype html><body style="margin:0">' + start + '<script>setTimeout(() => document.body.innerHTML=' +
    JSON.stringify(final.slice(final.indexOf('<a'))) + ',2250)</script>';
}

const coupon = '<!doctype html><body style="margin:0"><div style="box-sizing:border-box;width:300px;height:250px;padding:16px"><strong>Quay Outfitters</strong><h1>Winter sale</h1>25% off all hiking equipment. Visit our station store by 18 February. Use code SAVE25.</div>';

test.beforeAll(async () => {
  ({app,port,close} = await setup10('auto',{
    '/coupons': intro + frame('keepPolicy','policy') + frame('keepSettings','settings') + frame('keepArticle','article-link') +
      frame('keepProfile','profile') + frame('coupon','coupon') + frame('scriptCoupon','script-coupon') + tail,
    '/quiet-service': intro + frame('keepImage','choices-photo') + frame('keepConsent','manage') + frame('commercial','offer') + tail,
    '/choices-photo': delayed(img.replace('600', '300').replace('200"', '130"') + '<a href="http://options.test/privacy">Privacy choices</a>',lead),
    '/manage': delayed('Local news <a href="http://options.test/privacy">Manage preferences</a>',lead),
    '/service': intro + frame('keepChoices','choices') + frame('keepPreferences','preferences') + frame('commercial','offer') + tail,
    '/choices': delayed('<div style="width:300px;height:130px;background:#ccc"></div>Loading stories… <a href="http://options.test/privacy">Privacy choices</a>',lead),
    '/preferences': delayed('Loading stories… <a href="http://choices.test/privacy">Manage preferences</a>',lead),
    '/settings': delayed('<div style="width:300px;height:130px;background:#ccc"></div>Loading stories… <a href="http://preferences.test/privacy">Privacy settings</a>',lead),
    '/policy': delayed('Preparing headlines… <a href="http://legal.test/privacy">Privacy Policy</a>',lead),
    '/article-link': '<!doctype html><body><div role="link" tabindex="0" onclick="window.clicked=true">The council plans a sale of public buildings. Residents will meet on Tuesday to discuss next steps.</div>',
    '/profile': '<!doctype html><body><h1>School stationery</h1>Sales fell by 40% last month. <a href="http://paper.test:{{PORT}}/news">Read the story</a>',
    '/coupon': coupon,
    '/script-coupon': '<!doctype html><body style="margin:0"><div role="link" tabindex="0" onclick="window.clicked=true">' + coupon.slice(coupon.indexOf('<div')) + '</div>',
    '/frames': intro + frame('keepFeed','feed') + frame('commercial','offer') + tail,
    '/support': intro + '<section style="width:650px;text-align:center">Story continues below. ' +
      '<a id="keepSubscribe" href="/join" onclick="event.preventDefault();this.textContent=\'Membership\'">Subscribe to see fewer ads</a>' +
      '<iframe title="3rd party ad content" src="http://provider.test:{{PORT}}/offer" width="300" height="250"></iframe></section>' + tail,
    '/choices-native': '<!doctype html><body>Which trip are you planning?' +
      '<label><input name="trip" type="radio">Harbour</label><label><input name="trip" type="radio">City</label>' +
      '<a href="http://data.test/results">Full results</a>',
    '/choices-radio': '<!doctype html><body>Which trip are you planning?<div role="radiogroup" aria-label="Trip">' +
      '<div role="radio" tabindex="0" aria-checked="false" onclick="this.setAttribute(\'aria-checked\',\'true\')">Harbour</div>' +
      '<div role="radio" tabindex="-1" aria-checked="false">City</div></div>' +
      '<a href="http://data.test/results">Full results</a>',
    ...Object.fromEntries(['native','radio'].map(kind => ['/survey-'+kind, intro +
      '<div class="ad-slot" id="keepSurvey" style="width:300px"><h3>Reader poll</h3>' +
      `<iframe width="300" height="250" title="3rd party ad content" src="http://provider.test:{{PORT}}/choices-${kind}"></iframe></div>` +
      frame('commercial','offer') + tail])),
    '/nested-reuse': intro + frame('change','holder') + frame('commercial','offer') + tail,
    '/holder': '<!doctype html><body style="margin:0"><iframe style="border:none" width="300" height="250" src="http://syndication.test:{{PORT}}/reused-offer"></iframe>',
    '/reused': intro + frame('change','reused-offer') + frame('commercial','offer') + tail,
    '/reused-offer': '<!doctype html><body style="margin:0"><a style="display:block;width:300px;height:250px" href="http://merchant.test:{{PORT}}/sale">Sale on walking shoes</a>',
    '/loading-feed': intro + frame('keepLoading','pending-headlines') + frame('commercial','offer') + tail,
    '/pending-headlines': delayed('<section aria-busy="true">Loading headlines… <a href="http://provider-info.test/about">About this service</a></section>',lead),
    '/lead': lead,
    '/single': lead.slice(0, lead.indexOf('</a>') + 4),
    '/wait': '<!doctype html><body>Loading…<script>setTimeout(() => document.body.innerHTML=' + JSON.stringify(lead.slice(lead.indexOf('<a'))) + ',2250)</script>',
    '/photo': delayed(img.replace('600','300').replace('200"','130"') + 'Loading stories…',lead),
    '/poster': delayed(img.replace('600','300').replace('200"','250"'),lead),
    '/privacy': delayed('Loading…<a href="/privacy">Privacy</a>',lead),
    '/framed': intro + '<div id="surround" style="background:orange;width:300px"><div class="ad-slot">' +
      '<iframe width="300" height="250" style="display:block" title="3rd party ad content" src="http://provider.test:{{PORT}}/later-sale"></iframe>' +
      '</div><div></div><div style="height:6px"></div></div>' + tail,
    '/read-early': intro + frame('lateOffer','offer') + tail,
    '/read-low': intro + '<main style="max-width:770px"><p style="height:397px">Town council report</p>' +
      frame('lateOffer','offer') + tail + '</main>',
    '/read-nested': intro + '<main style="max-width:770px"><p style="height:397px">Town council report</p>' +
      '<section><div><div>' + frame('lateOffer','offer') + '</div></div></section>' + tail + '</main>',
    '/read-late': intro + frame('lateOffer','later-sale') + tail,
    '/later-sale': delayed('Loading…','<a style="display:block;width:300px;height:250px" href="http://merchant.test:{{PORT}}/sale">Sale on walking shoes</a>'),
    '/extra-link': lead + '<a href="/privacy">Privacy</a>',
    '/short': intro + frame('keepThin','single').replace('300" height="250','728" height="90') +
      frame('keepNarrow','privacy').replace('300" height="250','195" height="145') +
      frame('smallOffer','offer').replace('300" height="250','728" height="90') + tail,
    '/loading': intro + frame('keepPhoto','photo') + frame('keepPoster','poster') + frame('keepPrivacy','privacy') +
      frame('keepExtra','extra-link') + frame('laterSale','later-sale') + tail,
    '/blank': '<!doctype html><body><script>setTimeout(() => document.body.innerHTML=' + JSON.stringify(lead.slice(lead.indexOf('<a'))) + ',3650)</script>',
    '/late': intro + frame('keepBlank', 'blank') + '<iframe title="Advertisement" id="keepTitled" width="300" height="250" src="http://provider.test:{{PORT}}/blank"></iframe>' + frame('commercial', 'offer') + tail,
    '/stories': intro + frame('keepSingle', 'single') + frame('keepWait', 'wait') + frame('commercial', 'offer') + tail,
    '/picture-feed': intro + frame('keepLead', 'lead') + tail,
    '/feed': feed, '/offer': '<!doctype html><body style="margin:0"><a style="display:block;width:300px;height:250px" href="http://merchant.test:{{PORT}}/sale">Sale on walking shoes</a>',
    '/letters': intro + '<div dir="rtl" lang="ar"><div class="slot" id="banner"><span>إعلان</span><a href="http://store.test/offer">'+img+'</a></div><div id="keepNotice"><span>إعلان</span><a href="/college">فتح باب التسجيل للدراسة</a></div></div>' +
      '<div class="slot" id="paid"><span>Ad</span><a href="http://shoe-shop.test/sale?msclkid=535194"><h3>Running shoes sale</h3></a><p>Free delivery this weekend.</p></div>' +
      '<article id="keepEntry"><a href="http://dict.test/ad?gclid=abc"><h3>Ad</h3></a><p>A public announcement.</p></article>'+tail,
    '/videos': intro + mixed('keepOther','Other brand wireless headphones','') + mixed('keepButton',item,'<button aria-label="Reply"></button>') + tail,
  }));
});
test.afterAll(async () => close?.());

async function checked(path: string) {
  const page=await app.context.newPage();
  await page.addInitScript(()=>{
    const marks = new Set<string>();
    new MutationObserver(records => {
      for(const r of records){
        const el=r.target as Element;
        if(!r.oldValue && !el.getAttribute(r.attributeName!))continue;
        for(const keep of document.querySelectorAll('[id^=keep]')){
          if(el.contains(keep) || (keep.contains(el) && (el.querySelector('video,button,iframe') || el.matches('video,button,iframe'))))marks.add(keep.id);
        }
      }
      document.documentElement.dataset.unexpected=[...marks].join(' ');
    }).observe(document,{subtree:true,attributeOldValue:true,attributeFilter:['data-winnow','data-winnow-group']});
  });
  await page.goto(`http://paper.test:${port}/${path}`);
  const tabId=await app.sw.evaluate(async (url)=>(await chrome.tabs.query({})).find(t=>t.url===url)!.id!,page.url());
  await expect.poll(async ()=>(await getState(app,tabId)).phase).toBe('done');
  await sleep(600);
  expect(await page.evaluate(()=>document.documentElement.dataset.unexpected ?? '')).toBe('');
  return page;
}

test('the publisher subscription link stays usable above an ad frame', async () => {
  const page = await checked('support');
  try {
    await expect(page.frameLocator('iframe').locator('a')).toHaveText('Sale on walking shoes');
    await expect(page.locator('iframe')).toBeHidden();
    await page.getByRole('link',{name:'Subscribe to see fewer ads'}).click();
    await expect(page.locator('#keepSubscribe')).toHaveText('Membership');
  } finally { await page.close(); }
});

for (const kind of ['native','radio']) test('a reader poll in a third-party ad slot remains interactive — '+kind, async () => {
  const page = await checked('survey-'+kind);
  try {
    const choice = page.frameLocator('#keepSurvey iframe').getByRole('radio',{name:'Harbour'});
    await choice.click();
    await expect(choice).toBeChecked();
    await expect(page.locator('#commercial iframe')).toBeHidden();
  } finally { await page.close(); }
});

test('a custom poll can replace a hidden offer after the scheduled frame reports end', async () => {
  const page = await checked('reused');
  try {
    const slot = page.locator('#change iframe');
    await expect(slot).toBeHidden();
    const child = page.frames().find(f => f.url().endsWith('/reused-offer'))!;
    await child.waitForFunction(() => performance.now() > 11000, undefined, {polling:200});
    await child.evaluate(() => {
      document.body.innerHTML = '<div role="checkbox" tabindex="0" aria-checked="false">Keep the ferry service</div>';
      const box = document.querySelector('div')!;
      box.onclick = e => box.setAttribute('aria-checked', String(e.isTrusted));
    });
    await expect(slot).toBeVisible();
    const checkbox = child.getByRole('checkbox',{name:'Keep the ferry service'});
    await checkbox.click();
    await expect(checkbox).toBeChecked();
    await expect(page.locator('#commercial iframe')).toBeHidden();
  } finally { await page.close(); }
});

test('a standard-sized third-party frame carrying publisher stories never loses its place',async()=>{
  const page=await checked('frames');
  await expect(page.locator('#keepFeed iframe')).toBeVisible();
  await expect(page.locator('#commercial iframe')).toBeHidden();
  await page.close();
});

for (const busy of [true, false]) test('service links on other hosts do not turn story placeholders into merchants, loading message ' + busy, async () => {
  const page = await checked(busy ? 'service' : 'quiet-service');
  try {
    for (const id of busy ? ['keepChoices', 'keepPreferences'] : ['keepImage', 'keepConsent']) {
      await expect(page.frameLocator('#' + id + ' iframe').locator('a')).toHaveCount(3);
      await expect(page.locator('#' + id + ' iframe')).toBeVisible();
    }
    await expect(page.locator('#commercial iframe')).toBeHidden();
  } finally { await page.close(); }
});

test('pending publisher feed with an external service link never disappears', async () => {
  const page = await checked('loading-feed');
  try {
    await expect(page.frameLocator('#keepLoading iframe').locator('a')).toHaveCount(3);
    await expect(page.locator('#keepLoading iframe')).toBeVisible();
    await expect(page.locator('#commercial iframe')).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.dataset.unexpected ?? '')).toBe('');
  } finally { await page.close(); }
});

for (const late of [false, true]) test('reused frame restores publisher links ' + (late ? 'after scheduled reports finish' : 'after the commercial document lost its layout'), async () => {
  const page = await checked('reused');
  try {
    const slot = page.locator('#change iframe');
    await expect(slot).toBeHidden();
    const child = page.frames().find(f => f.url().endsWith('/reused-offer'))!;
    if (late) {
      await sleep(11000);
      await child.evaluate(() => {
        document.body.innerHTML = '<a style="display:block;width:300px;height:250px" href="https://other-merchant.test/sale">Another offer</a>';
      });
      await sleep(1100);
      await expect(slot).toBeHidden();
    }
    await child.evaluate(() => {
      const a = document.querySelector('a')!;
      a.href = 'http://paper.test/news';
      a.textContent = 'Local transport update';
      a.addEventListener('click', e => { e.preventDefault(); a.dataset.used = String(e.isTrusted); });
    });
    await expect(slot).toBeVisible({timeout: 8500});
    const link = child.getByText('Local transport update');
    await link.click();
    await expect(link).toHaveAttribute('data-used', 'true');
    await expect(page.locator('#commercial iframe')).toBeHidden();
  } finally { await page.close(); }
});
test('a paid search result and an Arabic banner are distinct from a dictionary entry and a notice',async()=>{
  const page=await checked('letters');
  for (const id of ['paid','banner']) await expect(page.locator('#'+id)).toBeHidden({timeout:1500});
  for (const id of ['keepEntry','keepNotice']) await expect(page.locator('#'+id)).toBeVisible();
  await page.close();
});
test('a paid label never takes a different video or a neighbouring reply control',async()=>{
  const page=await checked('videos');
  await expect(page.locator('#keepOther video')).toBeVisible();
  await expect(page.locator('#keepButton button')).toBeVisible();
  await page.close();
});

test('a clickable lead picture never turns a publisher feed into an ad', async () => {
  const page = await checked('picture-feed');
  await expect(page.frameLocator('#keepLead iframe').getByText('Local flood defences')).toBeVisible();
  await page.close();
});

test('a publisher story and loading message stay while the merchant link disappears', async () => {
  const page = await checked('stories');
  await expect(page.frameLocator('#keepSingle iframe').getByText('Local flood defences')).toBeVisible();
  await expect(page.frameLocator('#keepWait iframe').getByText('Residents make plans for the river 2')).toBeVisible();
  await sleep(1900); // include the frame's next scheduled report
  expect(await page.evaluate(() => document.documentElement.dataset.unexpected ?? '')).toBe('');
  await expect(page.locator('#commercial iframe')).toBeHidden();
  await page.close();
});

test('a blank frame can fill with stories even after the scan timeout', async () => {
  const page = await checked('late');
  for (const selector of ['#keepBlank iframe', '#keepTitled']) {
    await expect(page.frameLocator(selector).getByText('Local flood defences')).toBeVisible();
  }
  await sleep(1000);
  expect(await page.evaluate(() => document.documentElement.dataset.unexpected ?? '')).toBe('');
  await expect(page.locator('#commercial iframe')).toBeHidden();
  await page.close();
});

test('an initial picture or service link cannot hide a loading feed, but a later merchant offer goes', async () => {
  const page = await checked('loading');
  for (const id of ['keepPhoto','keepPoster','keepPrivacy','keepExtra']) {
    await expect(page.frameLocator('#' + id + ' iframe').getByText('Local flood defences')).toBeVisible();
  }
  await expect(page.locator('#laterSale iframe')).toBeHidden({timeout:9500});
  expect(await page.evaluate(()=>document.documentElement.dataset.unexpected ?? '')).toBe('');
  await page.close();
});

test('small sponsored frames still need a report before they can be hidden', async () => {
  const page = await checked('short');
  for (const id of ['keepThin', 'keepNarrow']) {
    await expect(page.frameLocator('#' + id + ' iframe').getByText('Local flood defences')).toBeVisible();
  }
  await expect(page.locator('#smallOffer iframe')).toBeHidden();
  expect(await page.evaluate(()=>document.documentElement.dataset.unexpected ?? '')).toBe('');
  await page.close();
});

test('a service link cannot qualify a pending frame, a single discounted offer with a redemption code can', async () => {
  const page = await checked('coupons');
  try {
    await expect(page.frameLocator('#keepPolicy iframe').getByText('Local flood defences')).toBeVisible({timeout: 7000});
    await expect(page.frameLocator('#keepSettings iframe').getByText('Local flood defences')).toBeVisible({timeout: 7000});
    for (const id of ['keepArticle','keepProfile']) await expect(page.locator('#' + id + ' iframe')).toBeVisible();
    for (const id of ['coupon','scriptCoupon']) await expect(page.locator('#' + id + ' iframe')).toBeHidden({timeout: 6500});
    expect(await page.evaluate(()=>document.documentElement.dataset.unexpected ?? '')).toBe('');
  } finally {
    await page.close();
  }
});

for (const variant of ['replacement document', 'new child source', 'nested offer', 'late nested offer'] as const) {
  test('publisher takeover of a collapsed frame — ' + variant, async () => {
    const page = await checked(variant.endsWith('nested offer') ? 'nested-reuse' : 'reused');
    try {
      const frame = page.locator('#change iframe');
      await expect(frame).toBeHidden();
      const child = page.frames().find(f => f.url().endsWith('/reused-offer'))!;
      expect(child).toBeTruthy();
      if (variant.endsWith('nested offer')) {
        if (variant === 'late nested offer') await sleep(11000);
        await child.evaluate(() => {
          document.body.innerHTML = '<a href="http://paper.test/section">Local river report</a>';
        });
      } else if (variant === 'new child source') {
        await frame.evaluate(el => {
          const slot = el as HTMLIFrameElement;
          slot.src = new URL('/single', slot.src).href;
        });
      } else {
        await child.evaluate(() => location.replace('/single'));
      }
      const link = child.getByRole('link', {name:/Local river report|Local flood defences/i});
      await expect(frame).toBeVisible({timeout: 6000});
      await link.evaluate(a => a.addEventListener('click', e => {
        e.preventDefault();
        a.setAttribute('data-used', String(e.isTrusted));
      }));
      await link.click({timeout:3000});
      await expect(link).toHaveAttribute('data-used','true');
      await expect(page.locator('#commercial iframe')).toBeHidden();
    } finally { await page.close(); }
  });
}

for (const variant of ['form', 'nested form', 'player', 'hidden field'] as const) {
  test('a previously commercial frame changes to a ' + variant, async () => {
    const page = await checked(variant === 'nested form' ? 'nested-reuse' : 'reused');
    try {
      const slot = page.locator('#change iframe');
      await expect(slot).toBeHidden();
      const child = page.frames().find(f => f.url().endsWith('/reused-offer'))!;
      await child.evaluate(kind => {
        document.body.innerHTML = kind === 'player' ? '<audio controls></audio>' :
          kind === 'hidden field' ? '<input type="hidden"><a href="http://merchant.test/offer">Sale continues</a>' :
          '<form><label>Look up a train <input type="search"></label></form>';
      }, variant);
      if (variant === 'hidden field') {
        await sleep(3600);
        await expect(slot).toBeHidden();
      } else {
        await expect(slot).toBeVisible({timeout:6000});
        if (variant === 'player') await expect(child.locator('audio')).toBeVisible();
        else {
          const input = child.getByLabel('Look up a train');
          await input.pressSequentially('coast',{timeout:3000});
          await expect(input).toHaveValue('coast');
        }
      }
      await expect(page.locator('#commercial iframe')).toBeHidden();
    } finally {await page.close();}
  });
}


for (const phase of ['early','late','low','nested']) test(phase + ' offer leaves a stationary reader on the same line until the slot scrolls away', async () => {
  const page = await app.context.newPage();
  try {
    if (phase === 'low' || phase === 'nested') await page.setViewportSize({width:1360, height:900});
    if (phase !== 'late') await page.route('**/offer', async route => {
      if (phase === 'low' || phase === 'nested') await page.waitForFunction(() => performance.getEntriesByName('first-contentful-paint','paint').length > 0);
      await sleep(180);
      await route.continue();
    });
    await page.goto(`http://paper.test:${port}/read-${phase}`, {waitUntil:'domcontentloaded'});
    const slot = page.locator('#lateOffer');
    const line = page.getByText('Read the news');
    await expect(slot.locator('iframe')).toBeVisible();
    const initial = await line.evaluate(e => e.getBoundingClientRect().top);
    if (phase === 'low' || phase === 'nested') {
      expect(initial).toBeGreaterThan(720);
      expect(initial).toBeLessThan(900);
    }
    await expect(slot.locator('iframe')).toBeHidden({timeout:10000});
    await sleep(700);
    expect(await line.evaluate(e => e.getBoundingClientRect().top)).toBeCloseTo(initial,0);
    await page.mouse.wheel(0,(phase === 'low' || phase === 'nested') ? 960 : 730);
    await expect.poll(() => slot.evaluate(e => e.getBoundingClientRect().height), {timeout:5000}).toBe(0);
  } finally {
    await page.close();
  }
});


test('a short banner above a share control does not move either the button or the following paragraph', async () => {
  const page = await app.context.newPage();
  try {
    await page.setViewportSize({width:1280,height:900});
    const url = `http://paper.test:${port}/reading-tools`;
    const body = intro + '<main style="width:760px"><p>The early ferry leaves on the hour.</p>' +
      '<div><div class="ad-slot"><iframe title="Advertisement" width="728" height="90" ' +
      `src="http://provider.test:${port}/short-offer"></iframe></div>` +
      '<button onclick="this.textContent=\'Copied\'">Copy link</button></div>' + tail + '</main>';
    await page.route(url, route => route.fulfill({contentType:'text/html',body}));
    let release!: () => void;
    const ready = new Promise<void>(resolve => { release = resolve; });
    await page.route('**/short-offer', async route => {
      await ready;
      await route.fulfill({contentType:'text/html', body: '<!doctype html><body style="margin:0">' +
        '<a style="display:block;height:90px" href="http://merchant.test/shop">Walking shoes on sale</a>'});
    });
    await page.goto(url, {waitUntil:'domcontentloaded'});
    const line = page.getByText('Read the news');
    const copy = page.getByRole('button',{name:'Copy link'});
    const position = () => Promise.all([copy,line].map(l=>l.evaluate(e=>e.getBoundingClientRect().top)));
    const initial = await position();
    try {
      await page.waitForFunction(() => performance.getEntriesByName('first-contentful-paint','paint').length > 0);
    } finally { release(); }
    await expect(page.locator('iframe')).toBeHidden({timeout:10000});
    await sleep(700);
    expect(await position()).toEqual(initial);
    await copy.click();
    await expect(page.getByRole('button',{name:'Copied'})).toBeVisible();
    await page.mouse.wheel(0,650);
    await expect.poll(() => page.locator('.ad-slot').evaluate(e=>e.getBoundingClientRect().height)).toBe(0);
  } finally { await page.close(); }
});

test('a held frame keeps the line still without leaving its painted surround or swallowing new controls', async () => {
  const page = await app.context.newPage();
  try {
    await page.goto(`http://paper.test:${port}/framed`);
    const shell = page.locator('#surround');
    const story = page.getByText('Read the news');
    const y = await story.evaluate(e=>e.getBoundingClientRect().y);
    await expect(shell.locator('iframe')).toBeHidden({timeout:10000});
    await expect(shell).toBeHidden({timeout:2000});
    expect(await story.evaluate(e=>e.getBoundingClientRect().y)).toBeCloseTo(y,0);
    const repurposed = await shell.evaluate(async el=>{
      const spacer = el.children[1]!;
      spacer.setAttribute('role','switch');
      spacer.setAttribute('aria-label','Read aloud');
      spacer.setAttribute('tabindex','0');
      await new Promise(requestAnimationFrame);
      return spacer.checkVisibility({visibilityProperty:true});
    });
    expect(repurposed).toBe(true);
    await shell.evaluate(el=>el.children[1]!.replaceWith(document.createElement('div')));
    await expect(shell).toBeHidden();
    const first = await shell.evaluate(async el=>{
      el.lastElementChild!.innerHTML = '<button>Check platform</button>';
      await new Promise(requestAnimationFrame);
      return el.querySelector('button')!.checkVisibility({visibilityProperty:true});
    });
    expect(first).toBe(true);
    await page.getByRole('button',{name:'Check platform'}).click();
    await shell.evaluate(el=>{
      const style = document.createElement('style');
      style.textContent = '#surround::after { content: "Platform 4" }';
      style.id = 'station';
      document.head.append(style);
      el.lastElementChild!.replaceChildren();
    });
    await sleep(600);
    await expect(shell).toBeVisible();
    await shell.evaluate(el=>{
      document.getElementById('station')!.remove();
      el.children[1]!.replaceWith(document.createElement('div'));
    });
    await expect(shell).toBeHidden();
    await shell.evaluate(el=>{
      const root = el.children[1]!.attachShadow({mode:'open'});
      root.innerHTML = '<button>Local weather</button>';
    });
    await page.getByRole('button',{name:'Local weather'}).click({timeout:1500});
    await expect(shell.locator('iframe')).toBeHidden();
  } finally {await page.close()}
});

for (const change of ['content','disclosure']) test('a late ' + change + ' change above an article keeps the first line still', async () => {
  const page = await app.context.newPage();
  try {
    await page.setViewportSize({width:1120,height:800});
    const url = `http://paper.test:${port}/article-${change}`;
    const banner = '<small>Advertisement</small><a href="http://outfit.test/store">' + img + '</a>';
    const initial = change === 'content' ? '<div style="height:216px"></div>' : banner.replace('Advertisement','Recommended');
    const body = intro + '<style>section{width:620px}small{display:block;font:12px/16px Arial}img{display:block}</style>' +
      '<section>' + initial + '</section><article><h2>On the cliff path</h2>' +
      '<p>At the footbridge, follow the signs to the station.</p>'.repeat(50) + '</article>';
    await page.route(url, route => route.fulfill({contentType:'text/html',body}));
    await page.goto(url);
    const slot = page.locator('section');
    const line = page.locator('article h2');
    await expect(slot).toBeVisible();
    const top = await line.evaluate(e => e.getBoundingClientRect().top);
    await sleep(1800);
    if (change === 'content') await slot.evaluate((e, html) => { e.innerHTML = html },banner);
    else await slot.locator('small').evaluate(e => { e.textContent = 'Advertisement' });
    await expect(slot.locator('img')).toBeHidden({timeout:5000});
    await sleep(550);
    expect(await line.evaluate(e => e.getBoundingClientRect().top)).toBeCloseTo(top,0);
    await page.mouse.wheel(0,730);
    await expect.poll(() => slot.evaluate(e => e.getBoundingClientRect().height)).toBe(0);
  } finally { await page.close(); }
});

for (const position of ['beside', 'offscreen']) {
  test('late banner closes at once when the story is ' + position, async () => {
    const page = await app.context.newPage();
    try {
      await page.setViewportSize({width:1120,height:800});
      const url = `http://paper.test:${port}/unaffected-${position}`;
      const style = position === 'beside' ? 'main{display:grid;grid-template-columns:620px 1fr;align-items:start}article{grid-column:2}' :
        'article{margin-top:950px}';
      const body = intro + '<style>' + style + 'small,img{display:block}</style>' +
        '<main><div id="slot"><small>Recommended</small><a href="http://outfit.test/store">' +
        img + '</a></div><article><h2>Next departures</h2>' +
        '<p>Check the timetable before travelling.</p>'.repeat(36) + '</article></main>';
      await page.route(url, route => route.fulfill({contentType:'text/html',body}));
      await page.goto(url);
      await sleep(1700);
      const line = page.locator('h2');
      const before = await line.boundingBox();
      const slot = page.locator('#slot');
      await expect(slot.locator('img')).toBeVisible();
      await slot.locator('small').evaluate(el => { el.textContent = 'Advertisement'; });
      await expect.poll(() => slot.evaluate(e => e.getBoundingClientRect().height)).toBe(0);
      const after = await line.boundingBox();
      expect(after).not.toBeNull();
      if (position === 'beside') expect(after).toEqual(before);
      else expect(after!.y).toBeGreaterThan(800);
    } finally { await page.close(); }
  });
}

for (const layout of ['heading', 'sponsor-gap', 'story-section', 'path', 'timestamp', 'nested', 'inline-story',
  'component', 'flex', 'rail', 'tool', 'leading-hidden',
  'left index', 'left nav', 'inline media', 'wrapped story', 'story list',
  'unboxed story', 'quoted story', 'untagged story', 'tabular story',
  'split metadata', 'split metadata after scroll', 'long metadata', 'long metadata after scroll']) {
  test('late banner preserves visible reading text across ' + layout, async () => {
    const page = await app.context.newPage();
    try {
      await page.setViewportSize({width:1120,height:800});
      const url = `http://paper.test:${port}/reading-${layout}`;
      const copy = '<h2>Next departures</h2>' +
        '<p>Allow extra time to cross the harbour. The east bridge is closed.</p>'.repeat(36);
      const after = layout === 'heading' ? copy :
        layout === 'unboxed story' ? '<section style="display:contents">' + copy + '</section>' :
        layout === 'quoted story' ? '<blockquote>' + copy + '</blockquote>' :
        layout === 'untagged story' ? '<div><strong>Next departures</strong>' +
          '<div>Allow extra time to cross the harbour. The east bridge is closed.</div>'.repeat(60) + '</div>' :
        layout === 'tabular story' ? '<table><tbody><tr><td>' + copy + '</td></tr></tbody></table>' :
        layout.includes('metadata') ? '<div>Coastal walks</div><div>Weekend</div><time>Monday</time>' +
          (layout.startsWith('long') ? '<div><span>Updated</span></div>'.repeat(5) : '') +
          '<button>Check closures</button><article>' + copy + '</article>' :
        layout === 'sponsor-gap' ? '<div hidden></div><hr><article>' + copy + '</article>' :
        layout === 'path' ? '<div><a href="/boats">Boats</a> / Harbour</div><article>' + copy + '</article>' :
        layout === 'timestamp' ? '<time>Updated at noon</time><section>' + copy + '</section>' :
        layout === 'nested' ? '<section><div><div><div>' + copy + '</div></div></div></section>' :
        layout === 'component' ? '<journey-guide style="display:block"><article>' + copy + '</article></journey-guide>' :
        layout === 'flex' ? '<div style="display:flex"><article style="width:100%">' + copy + '</article></div>' :
        layout === 'rail' ? '<div style="display:grid;grid-template-columns:520px 150px"><article>' +
          copy + '</article><aside>More crossings</aside></div>' :
        layout === 'tool' ? '<button>Check disruptions</button><article>' + copy + '</article>' :
        layout === 'leading-hidden' ? '<div><span hidden>Skip</span><article>' + copy + '</article></div>' :
        layout === 'left index' ? '<div style="display:grid;grid-template-columns:140px 1fr">' +
          '<aside>Contents</aside><article>' + copy + '</article></div>' :
        layout === 'left nav' ? '<div style="display:flex"><nav style="flex:0 0 120px">Routes</nav>' +
          '<div style="flex:1">' + copy + '</div></div>' :
        layout === 'inline media' ? '<div><figure style="margin:0;height:88px">Harbour webcam</figure>' + copy + '</div>' :
        layout === 'wrapped story' ? '<div><div style="height:90px">Harbour conditions</div>' +
          '<section>' + copy + '</section></div>' :
        layout === 'story list' ? '<ol><li>' + copy + '</li></ol>' :
        layout === 'inline-story' ? '<div><b>Passenger notice</b>' + copy + '</div>' :
        '<section>' + copy + '</section>';
      const body = intro + '<style>main{width:680px}small{display:block;font:12px/16px Arial}img{display:block}</style>' +
        '<main><div id="slot"><small>Recommended</small><a href="http://outfit.test/store">' +
        img + '</a></div>' + after + '</main>';
      await page.route(url, route => route.fulfill({contentType:'text/html',body}));
      await page.goto(url);
      const line = layout === 'untagged story' ? page.locator('strong') : page.getByRole('heading',{name:'Next departures'});
      if (layout.endsWith('after scroll')) {
        await page.mouse.wheel(0,55);
        await page.waitForFunction(() => scrollY > 0);
      }
      const before = await line.evaluate(e => e.getBoundingClientRect().top);
      expect(before).toBeGreaterThan(200);
      expect(before).toBeLessThan(700);
      await sleep(1700);
      const trace = await page.evaluateHandle(() => {
        const line = document.querySelector('h2, strong')!;
        const picture = document.querySelector('#slot img')!;
        const top = line.getBoundingClientRect().top;
        const result = {frames: 0, hiddenFrames: 0, maxTravel: 0, returned: false};
        let frame = 0;
        function sample() {
          result.frames++;
          result.maxTravel = Math.max(result.maxTravel, Math.abs(line.getBoundingClientRect().top - top));
          if (!picture.checkVisibility({visibilityProperty:true, opacityProperty:true})) result.hiddenFrames++;
          else if (result.hiddenFrames) result.returned = true;
          frame = requestAnimationFrame(sample);
        }
        sample();
        document.querySelector('small')!.textContent = 'Advertisement';
        return () => { cancelAnimationFrame(frame); return result };
      });
      await expect(page.locator('#slot img')).toBeHidden({timeout:5000});
      await sleep(450);
      const movement = await trace.evaluate(stop => stop());
      expect(movement.hiddenFrames).toBeGreaterThan(0);
      expect(movement.returned).toBe(false);
      expect(movement.maxTravel).toBeLessThan(.5);
      expect(await line.evaluate(e => e.getBoundingClientRect().top)).toBeCloseTo(before,0);
      await page.mouse.wheel(0,740);
      await expect.poll(() => page.locator('#slot').evaluate(e => e.getBoundingClientRect().height)).toBe(0);
    } finally { await page.close(); }
  });
}

for (const kind of ['replace', 'edit', 'editorial', 'site control']) {
  test('a single late caption update — ' + kind, async () => {
    const page = await app.context.newPage();
    try {
      await page.setViewportSize({width:1120,height:800});
      const url = `http://paper.test:${port}/caption-update`;
      const extra = kind === 'site control' ? '<button aria-label="Listen to article">♫</button>' : '';
      const body = intro + '<style>section{width:620px}small,img{display:block}</style>' +
        '<section><small>Recommended</small><a href="http://outfit.test/store">' + img + '</a>' + extra +
        '</section><article><h2>Harbour footpath</h2>' + tail + '</article>';
      await page.route(url, route => route.fulfill({contentType:'text/html',body}));
      await page.goto(url);
      await sleep(1700);
      await expect(page.locator('img')).toBeVisible();
      const frames = await page.evaluate(async kind => {
        const label = document.querySelector('small')!;
        const pic = document.querySelector('img')!;
        const control = document.querySelector('button');
        const visible = (el: Element) => el.checkVisibility({visibilityProperty:true,opacityProperty:true});
        if (kind === 'edit') label.firstChild!.nodeValue = 'Advertisement';
        else label.textContent = kind === 'editorial' ? 'Sponsored expeditions' : 'Advertisement';
        const samples = [];
        const until = performance.now() + 1100;
        do {
          await new Promise(resolve => requestAnimationFrame(resolve));
          samples.push({visible:visible(pic), lost:control !== null && !visible(control)});
        } while (performance.now() < until);
        return samples;
      }, kind);
      expect(frames.some(f => f.lost)).toBe(false);
      if (kind === 'editorial') expect(frames.every(f => f.visible)).toBe(true);
      else {
        await expect(page.locator('img')).toBeHidden();
        if (kind !== 'site control') {
          expect(frames.length).toBeGreaterThan(1);
          expect(frames.slice(1).some(f => f.visible)).toBe(false);
        }
      }
    } finally { await page.close(); }
  });
}

for (const [screen, width, height] of [[1120,300,250], [1120,728,90], [390,320,100]]) {
  test('a late picture inside a wider column preserves reading position at ' + screen + ' / ' + width, async () => {
    const page = await app.context.newPage();
    try {
      await page.setViewportSize({width:screen,height:800});
      const url = `http://paper.test:${port}/late-picture`;
      const offer = '<small>Advertisement</small><a href="http://outfit.test/clearance">' +
        img.replace('width="600"', 'width="' + width + '"').replace('height="200"', 'height="' + height + '"') + '</a>';
      const body = intro + '<style>main{max-width:760px;margin:auto}#slot{margin:auto;width:' + width +
        'px}small{display:block;font:12px/16px Arial}img{display:block}</style>' +
        '<main><div id="slot"><div style="height:' + (height + 16) + 'px"></div></div>' +
        '<article><h2>Walking to the pier</h2>' + '<p>The coastal path follows the cliff around the harbour to the east pier.</p>'.repeat(48) +
        '</article></main>';
      await page.route(url, route => route.fulfill({contentType:'text/html',body}));
      await page.goto(url);
      await page.waitForFunction(() => performance.getEntriesByName('first-contentful-paint').length > 0);
      await sleep(1750);
      const slot = page.locator('#slot');
      const top = await page.locator('h2').evaluate(el => el.getBoundingClientRect().top);
      await slot.evaluate((el, html) => {el.innerHTML = html;}, offer);
      await expect(slot.locator('img')).toBeHidden({timeout:5000});
      await sleep(500);
      expect(await page.locator('h2').evaluate(el => el.getBoundingClientRect().top)).toBeCloseTo(top,0);
      await page.mouse.wheel(0,730);
      await expect.poll(() => slot.evaluate(el => el.getBoundingClientRect().height)).toBe(0);
    } finally {await page.close()}
  });
}

for (const [screen, length, block, column, delay] of [
  [1120, 2, 'p', 630, 1800], [1920, 30, 'p', 630, 1800], [1120, 4, 'div', 630, 1800],
  [1120, 3, 'p', 630, 300], [1120, 8, 'p', 345, 1800], [1120, 3, 'div', 345, 500],
] as const) {
  test('a late picture above a readable column keeps Save in place at ' + screen + ' / ' + block + ' / ' + column + ' / ' + delay, async () => {
    const page = await app.context.newPage();
    try {
      await page.setViewportSize({width:screen,height:800});
      const url = 'http://paper.test:' + port + '/short-notice';
      const title = block === 'p' ? 'h2' : 'div';
      const body = intro + '<style>main{width:630px;margin:auto}#copy{width:' + column + 'px;margin:auto}small{display:block;font:12px/16px Arial}img{display:block}</style>' +
        '<main><section id="slot"><div style="height:216px"></div></section><div id="copy"><'+title+'>Harbour update</'+title+'>' +
        '<button onclick="if(event.isTrusted)this.textContent=\'Saved\'">Save story</button>' +
        ('<'+block+'>The night ferry will leave the harbour an hour earlier this evening.</'+block+'>').repeat(length) +
        '</div></main>';
      await page.route(url, route => route.fulfill({contentType:'text/html',body}));
      await page.goto(url);
      await page.waitForFunction(() => performance.getEntriesByName('first-contentful-paint').length > 0);
      await sleep(delay);
      const save = page.getByRole('button',{name:'Save story'});
      const y = (await save.boundingBox())!.y;
      if (column === 630) expect(await page.evaluate(()=>document.documentElement.scrollHeight > innerHeight)).toBe(length > 4);
      await page.locator('#slot').evaluate((el, html) => {el.innerHTML = html;},
        '<small>Advertisement</small><a href="http://outfit.test/clearance">'+img+'</a>');
      await expect(page.locator('#slot img')).toBeHidden();
      await sleep(450);
      expect((await save.boundingBox())!.y).toBeCloseTo(y,0);
      await save.click();
      await expect(page.getByRole('button',{name:'Saved'})).toBeVisible();
    } finally {await page.close()}
  });
}

for (const outer of ['div','aside']) test('a display inside a single '+outer+' wrapper stays hidden across frames', async()=>{
  const page = await app.context.newPage();
  try {
    await page.setViewportSize({width:1120,height:800});
    const url = 'http://paper.test:'+port+'/display';
    const body = intro + '<style>body{margin:auto;width:850px}section{width:622px;padding:10px 0}small{display:block;font:12px/14px Arial}a,img{display:block;width:600px}</style>'+
      '<'+outer+'><section id="slot"><div style="height:214px"></div></section></'+outer+'>'+
      '<article><h2>On the river</h2>'+tail+'</article>';
    await page.route(url,route=>route.fulfill({contentType:'text/html',body}));
    await page.goto(url);
    await sleep(1800);
    const slot=page.locator('#slot');
    const held = await slot.evaluate(async (el,html) => {
      el.innerHTML = html;
      // Allow the mutation observer and the scheduled discovery frame.
      // This checks the DOM. Actual paint is checked by the screencast.
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      return el.getAttribute('data-winnow');
    }, '<small>Advertisement</small><a href="http://outfit.test/summer">'+img+'</a>');
    expect(held).toBe('hold');
    await sleep(700);
    await expect(slot.locator('img')).toBeHidden();
    await expect(page.getByRole('heading',{name:'On the river'})).toBeVisible();
  } finally { await page.close(); }
});
