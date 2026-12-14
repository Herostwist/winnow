// Independent variants of category navigation and explanations of shop
// badges. Only the page's own listeners can acknowledge a basket action.
import { expect, test, type BrowserContext, type Worker } from '@playwright/test';
import { configure, launchWithExtension } from '../harness.mjs';

let app: { context: BrowserContext; sw: Worker; close: () => Promise<void> };
test.beforeAll(async () => {
  app = await launchWithExtension({ headless: true, mapAll: true });
  await configure(app.sw, { mode: 'auto', backend: { kind: 'builtin', hybrid: false } }, '');
});
test.afterAll(async () => { await app?.close(); });

const art = 'data:image/svg+xml,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="220" height="122"><rect width="220" height="122" fill="#263"/></svg>');
const intro = '<p>Our archive sells reproductions of vintage advertisements.</p>';
const categoryLinks = '<a href="/boats"><img width="84" height="42" src="' + art + '" alt="Boats"></a><a href="/sky">Sky from £14</a>';
const statement = '<p>Paid placements are labelled Sponsored.</p>';
const brand = '<span>Meridian</span> · Sponsored';
const help = '<a href="/policy">More information</a>';

type Example = {
  context: string;
  print?: boolean;
  badge?: string;
  stock?: boolean;
  alternate?: string;
  metadata?: string;
  count?: string;
  hide?: boolean;
};
const single = categoryLinks.split('</a>')[0] + '</a>';
const split = '<span>Meridian</span> · <span>Sponsored</span>';
const cases: Record<string, Example> = {
  'filter search among categories': { print: true, context: intro + '<div>' + categoryLinks + '<label>Find <input type=search></label></div>' },
  'heading introducing menu links': { print: true, context: intro + '<nav><h3>Elsewhere</h3>' + categoryLinks + '<button>More</button></nav>' },
  'single linked category': { print: true, context: intro + '<div aria-label="Browse by subject">' + single + '</div>' },
  'abbreviated subject with format legend': { print: true, context: '<p>Our collection of prints of period ads. The caption gives the original type.</p>' },
  'ads unrelated to archive': { print: true, context: '<p>Our original prices include no ads.</p>', hide: true },
  'separate checkout before the collection': { print: true, context: intro + '<div aria-label="Our pick">' + single + '<button>Add to basket</button></div>', hide: true },
  'paid cart with items': { context: statement, count: 'Basket: 3 items', hide: true },
  'paid results count': { context: statement + '<span>Showing 9 results</span>', hide: true },
  'paid advertisements': { context: '<p>Sponsored results are paid advertisements.</p>', hide: true },
  'paid declaration with help question': { context: statement.replace('</p>', ' <a href="/policy">Why am I seeing these?</a></p>'), hide: true },
  'retail availability online': { context: statement, alternate: 'Online only', hide: true },
  'split paid badge': { context: statement, badge: split, hide: true },
  'hidden disclosure text': { context: statement, badge: split.replace('<span>Sponsored','<span style="opacity:0">Sponsored') },
  'unrelated tagged count': { context: statement, count: 'Showing 9 results from donors' },
  'paid key unrelated to actual prints': { context: intro + statement, badge: split },
  'help qualifying declaration': { context: statement.replace('</p>', ' <a href="/policy">Except these products</a></p>') },
  'absent key on split badge': { context: '', badge: split },
  'picture links and menu button': { print: true, context: intro + '<div>' + categoryLinks + '<button id=toggle>More themes</button></div>' },
  'category with starting price': { print: true, context: intro + '<nav>' + categoryLinks + '</nav>' },
  'unrelated earlier list': { print: true, context: intro + '<article>End of that collection</article>', hide: true },
  'caption in a separate paragraph': { print: true, context: '<p>Discover our mountain collection.</p><p>The caption lists a category, such as Advertisement or Map.</p>' },
  'artwork type without heading evidence': { print: true, context: '<p>Advertisement is one type of artwork in our archive.</p>' },
  'declared separate brand': { context: statement, badge: brand, hide: true },
  'undeclared separate brand': { context: '', badge: brand },
  'hidden separate brand': { context: statement, badge: '<span style="opacity:0">Meridian</span> · Sponsored' },
  'different separate brand': { context: statement, badge: '<span>Horizon</span> · Sponsored' },
  'interactive separate brand': { context: statement, badge: '<span role="switch" tabindex="0">Meridian</span> · Sponsored' },
  'donor separate brand': { context: '<div>Items marked Sponsored have delivery paid by donors.</div>', badge: brand },
  'plain key and count': { context: '<div>Sponsored products are paid listings.</div><span role="status">9 results</span>', count: 'Cart: 2', hide: true },
  'related help outside grid': { context: '<div>Paid results are marked Sponsored. ' + help + '</div>', hide: true },
  'link is a qualifier': { context: '<p>Paid results are marked Sponsored. <a href="/policy">Except here</a></p>' },
  'conflicting status': { context: statement + '<div role="status">Labels in this grid describe donors.</div>' },
  'conflicting basket output': { context: statement, count: 'Cart: 2. These labels describe donors.' },
  'numeric rating': { context: statement, metadata: '<span>4.6 / 5</span>', hide: true },
  'restocked peer': { context: statement, stock: true, hide: true },
  'unrecognised numeric field': { context: statement, metadata: '<span>4.6 / 8</span>' },
  'extra unrelated message': { context: statement, metadata: '<span>4.6 / 5 share your feedback</span>' },
  'all evidence together': { context: '<div>Sponsored items are paid placements. ' + help + '</div><div role="status">9 products</div>',
    count: 'Basket (0)', badge: brand, stock: true, metadata: '<span>4.7 / 5</span>', hide: true },
};

for (const [name, input] of Object.entries(cases)) {
  test('collection and payment evidence — ' + name, async () => {
    const cards = Array.from({ length: 9 }, (_, i) => {
      const target = i % 3 === 1;
      const value = target ? input.badge ?? 'Meridian | Sponsored' : i === 0 && input.alternate ? input.alternate : i === 0 && input.stock ? 'Back in stock' : i % 2 ? 'New' : 'Sale';
      const badge = input.print ? '' : '<small>' + value + '</small>';
      const format = input.print && target ? '<small>Advertisement</small>' : '';
      return `<article data-n="${i}"><a href="/work/${i}">${badge}<img src="${art}" width="220" height="122"
        alt="Meridian Summit ${i}"><h3>Meridian Summit ${i}</h3></a>${format}
        <strong>£${10 + i}</strong>${input.metadata ?? ''}<p>Free delivery</p><button>Add to basket</button></article>`;
    }).join('');
    const body = `<!doctype html><html lang="en"><meta charset="utf-8"><style>
      body{width:850px;margin:1em auto;font:16px/1.4 Georgia}
      main{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
      main article{padding:10px;border:1px solid #bbb}main img,small{display:block}
      small{font:12px Arial}p,h3{margin:5px 0}button{font:16px system-ui}</style>
      <script>new MutationObserver(rs=>{for(const r of rs)
        r.target.closest('[data-n]')?.setAttribute('data-changed','yes')
      }).observe(document,{subtree:true,attributeFilter:['data-winnow','data-winnow-group']})
      document.addEventListener('click',e=>{
        const link=e.target.closest('a');
        if(link)e.preventDefault();
        if(!e.isTrusted)return;
        document.body.dataset.action=link?link.pathname:e.target.closest('article')?.dataset.n||e.target.id
      })</script>
      <h1>Design store</h1><h2>Mountain series</h2>${input.context}<output>${input.count ?? ''}</output>
      <main>${cards}</main>`;
    const page = await app.context.newPage();
    try {
      await page.setViewportSize({ width: 1150, height: 800 });
      await page.route('**/*', route => route.fulfill({ body, contentType: 'text/html' }));
      await page.goto('http://exhibition.test/gallery');
      await page.waitForTimeout(1850);
      const items = page.locator('main article');
      const states = await items.evaluateAll(cards => cards.map(card => {
        const visible = (n: Element) => n.checkVisibility({ visibilityProperty: true, opacityProperty: true });
        if (!visible(card)) return 'gone';
        return card.hasAttribute('data-changed') || [...card.querySelectorAll('a,img,h3,small,strong,button')].some(n => !visible(n))
          ? 'changed' : 'kept';
      }));
      expect(states).toEqual(Array.from({ length: 9 }, (_, i) => input.hide && i % 3 === 1 ? 'gone' : 'kept'));
      await expect(page.locator('main').getByRole('button', { name: 'Add to basket' })).toHaveCount(input.hide ? 6 : 9);
      const actions = [[input.hide ? 0 : 1, 'a'], [input.hide ? 2 : 4, 'button']] as const;
      for (const [index, query] of actions) {
        await items.nth(index).locator(query).click({ timeout: 4000 });
        await expect(page.locator('body')).toHaveAttribute('data-action', query === 'a' ? '/work/' + index : String(index));
      }
      for (const [selector, result] of [['a[href="/policy"]', '/policy'], ['#toggle', 'toggle']] as const) {
        if (await page.locator(selector).count()) {
          await page.locator(selector).click({ timeout: 4000 });
          await expect(page.locator('body')).toHaveAttribute('data-action', result);
        }
      }
    } finally { await page.close(); }
  });
}
