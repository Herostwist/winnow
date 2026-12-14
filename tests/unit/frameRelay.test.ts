// Round 7: the child-frame side of frame self-reports (src/content/frameSelf.ts FrameRelay)
// stays cheap and inert: it asks once whether Winnow runs on the page, reports a few times,
// and then removes its message listener and timers; where Winnow doesn't run it sends nothing
// but that one empty check and keeps no listener. Run with stand-ins for the frame's globals.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';

type Listener = (e: unknown) => void;
const g = globalThis as Record<string, unknown>;

function fakeFrame() {
  const added: Listener[] = [];
  const removed: Listener[] = [];
  const posted: unknown[] = [];
  const top = {};
  g.window = { top, parent: { postMessage: (m: unknown) => posted.push(m) } };
  g.addEventListener = (type: string, fn: Listener) => type === 'message' && added.push(fn);
  g.removeEventListener = (type: string, fn: Listener) => type === 'message' && removed.push(fn);
  // A rendered body with nothing in it (describeSelf runs on the stand-in document).
  const body = { matches: () => false, getClientRects: () => [{}], getBoundingClientRect: () => ({ left: 0, top: 0, right: 300, bottom: 250, width: 300, height: 250 }), innerText: '', textContent: '', querySelectorAll: () => [], querySelector: () => null };
  g.document = { body, images: [], links: [], scripts: [], getElementsByTagName: () => [], querySelectorAll: () => [] };
  g.innerWidth = 300;
  g.innerHeight = 250;
  g.location = { protocol: 'https:', hostname: 'ads.example.net', href: 'https://ads.example.net/slot', origin: 'https://ads.example.net', ancestorOrigins: ['https://news.example.com'] };
  g.getComputedStyle = () => ({ visibility: 'visible', display: 'block', opacity: '1', backgroundImage: 'none', overflowY: 'visible' });
  return { added, removed, posted };
}

const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

test('a child frame on a page Winnow runs on: one check, a few small reports, then no listener and no timers', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const f = fakeFrame();
    const { FrameRelay } = await import('../../src/content/frameSelf.ts');
    const sent: { type: string; size: number }[] = [];
    const relay = new FrameRelay(async (m) => {
      sent.push({ type: m.type, size: JSON.stringify(m).length });
      return m.type === 'frameCheck' ? { ok: true } : { ok: true };
    });
    relay.start();
    await flush();
    assert.equal(f.added.length, 1, 'one message listener while reporting');
    for (let t = 0; t <= 10_500; t += 250) {
      mock.timers.tick(250);
      await flush();
    }
    assert.deepEqual(sent.filter((m) => m.type !== 'frameSelf').map((m) => m.type), ['frameCheck']);
    const reports = sent.filter((m) => m.type === 'frameSelf');
    assert.equal(reports.length, 4, 'reports at 0, 1.2, 3.5 and 8 s');
    for (const r of reports) assert.ok(r.size < 1000, `report of ${r.size} bytes`);
    assert.deepEqual(f.removed, f.added, 'the listener is removed after the last report');
    const before = sent.length;
    mock.timers.tick(60_000);
    await flush();
    assert.equal(sent.length, before, 'nothing more is sent');
  } finally {
    mock.timers.reset();
  }
});

test('a child frame on a "Never run on" page: one empty check, no report, no listener', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const f = fakeFrame();
    const { FrameRelay } = await import('../../src/content/frameSelf.ts');
    const sent: unknown[] = [];
    const relay = new FrameRelay(async (m) => {
      sent.push(m);
      return m.type === 'frameCheck' ? { ok: false } : undefined;
    });
    relay.start();
    await flush();
    mock.timers.tick(20_000);
    await flush();
    assert.deepEqual(sent, [{ type: 'frameCheck' }]);
    assert.deepEqual(f.removed, f.added);
    assert.deepEqual(f.posted, [], 'nothing posted to the parent page');
  } finally {
    mock.timers.reset();
  }
});

test('a large child frame that runs Winnow keeps its listener (for its own frames), but its reports still stop', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const f = fakeFrame();
    const { FrameRelay } = await import('../../src/content/frameSelf.ts');
    let n = 0;
    const relay = new FrameRelay(async (m) => {
      if (m.type === 'frameSelf') n++;
      return { ok: true };
    });
    relay.start();
    relay.persistent = true;
    await flush();
    for (let t = 0; t <= 30_000; t += 500) {
      mock.timers.tick(500);
      await flush();
    }
    assert.equal(n, 4);
    assert.deepEqual(f.removed, []);
  } finally {
    mock.timers.reset();
  }
});

test('a replacement document without layout may send a publisher veto, never a zero-sized offer', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const f = fakeFrame();
    const { FrameRelay } = await import('../../src/content/frameSelf.ts');
    const doc = g.document as {body:{getClientRects:()=>unknown[]};links:{href:string}[]};
    doc.body.getClientRects = () => [];
    const page = 'https://news.example.com/section/unknown?extra=private-destination';
    doc.links = [{ href: 'https://other-merchant.test/sale' }];
    const messages: unknown[] = [];
    new FrameRelay(async m => {
      if (m.type === 'frameSelf') messages.push(m);
      return {ok:true};
    }).start();
    await flush();
    mock.timers.tick(500);
    await flush();
    assert.deepEqual(messages, []);
    doc.links = [{ href: page }];
    for (let i=0; i<25; i++) {
      mock.timers.tick(500);
      await flush();
    }
    assert.equal(messages.length, 1);
    const msg = messages[0] as {self:{linksSite:number; linksThird:number; staticOffer?:boolean}};
    assert.equal(msg.self.linksSite, 1);
    assert.equal(msg.self.linksThird, 0);
    assert.equal(msg.self.staticOffer, undefined);
    assert.doesNotMatch(JSON.stringify([messages,f.posted]), /private-destination|example\.com|merchant\.test/);
    assert.deepEqual(f.removed,f.added);
  } finally {
    mock.timers.reset();
  }
});

test('a new form in a collapsed slot can veto a hide without reading its fields', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const f = fakeFrame();
    const { FrameRelay } = await import('../../src/content/frameSelf.ts');
    const body = (g.document as Document).body;
    body.getClientRects = () => [] as unknown as DOMRectList;
    let read = 0;
    const field = { get value() { read++; return 'unshared input'; } };
    body.querySelector = ((selector: string) => selector.startsWith('input') ? field : null) as typeof body.querySelector;
    const sent: unknown[] = [];
    new FrameRelay(async m => {
      sent.push(m);
      return {ok:true};
    }).start();
    await flush();
    for (let i = 0; i < 25; i++) { mock.timers.tick(500); await flush(); }
    assert.equal(read, 0);
    assert.equal(sent.length, 2);
    assert.equal((sent[1] as {self:{inputs:number}}).self.inputs, 1);
    assert.doesNotMatch(JSON.stringify([sent, f.posted]), /unshared input/);
    assert.deepEqual(f.removed, f.added);
  } finally { mock.timers.reset(); }
});

for (const picture of [true, false]) test('quiet checks for ' + (picture ? 'a lone linked image' : 'an ordinary loaded frame'), async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const clock = g.performance;
  try {
    fakeFrame();
    let at = 0;
    g.performance = { now: () => at, getEntriesByType: () => [] };
    Object.assign(g.document as Document, { readyState: 'complete', images: picture ? [{}] : [], links: picture ? [{}] : [] });
    const { FrameRelay } = await import('../../src/content/frameSelf.ts');
    const quietAt: number[] = [];
    new FrameRelay(async m => {
      if (m.type === 'frameSelf' && m.self.quiet) quietAt.push(at);
      return { ok: true };
    }).start();
    await flush();
    for (at = 0; at <= 800; at += 200) {
      mock.timers.tick(at ? 200 : 0);
      await flush();
    }
    assert.deepEqual(quietAt, [picture ? 600 : 200]);
  } finally {
    g.performance = clock;
    mock.timers.reset();
  }
});
