// A saved corner player can become an application without navigating.
import { test, expect, type Page } from '@playwright/test';
import { configure } from '../harness.mjs';
import { BASE, getState, hideRules, open, pick, reset10, setup10, ui, type App } from './ui10-helpers.ts';

let app: App, port: number, close: () => Promise<void>;
const url = (name: string) => `http://council.test:${port}/${name}`;
const workshop = {
  rating: '<label>Rate this lesson <input type=range min=1 max=5 value=3></label>',
  separate: '<label for=scale>Confidence</label><input id=scale type=range min=1 max=5 value=3>',
  closed: '<section><workshop-form></workshop-form></section>',
  retained: '<workshop-form></workshop-form><button>Close</button>',
  beside: '<workshop-form></workshop-form><button>Play recording</button>',
  slot: '<workshop-form><span>Enter a title</span></workshop-form>',
  split: '<workshop-form></workshop-form>',
  later: '<workshop-form></workshop-form>',
  sliders: '<label>Volume <input type=range></label><input type=range aria-label="Position">' +
    '<input type=range aria-label="Seek bar"><input type=range><div role=slider aria-label="Playback position"></div>',
  playerComponent: '<player-clock></player-clock><button>Next episode</button><button>Skip intro</button>' +
    '<button>Playback speed</button>',
  openControls: '<player-actions></player-actions>',
};
const passive = {
  shuffle: '<button>Shuffle</button><button>Repeat</button>',
  seek: '<input type=range aria-label="Seek to position">',
  lesson: '<button>Play next lesson</button>',
  captions: '<button>Turn on subtitles</button>',
  title: '<button aria-label="Play: December special">▶</button>',
  changingTitle: '<span id=desc>Next track</span><button aria-labelledby="desc">▶</button>',
  privatePlayer: '<player-chrome></player-chrome>',
};
const actions = {
  download: '<a href="/exercise-file">Download exercise</a>',
  file: '<a href="/notes" download>↓</a>',
  question: '<button>Next question</button>',
  previous: '<button title="Previous video">Previous exercise</button>',
  resource: '<a href="/notes"><img alt="Open workbook"></a>',
  labelled: '<p id=desc>Request a workbook</p><button aria-labelledby="desc">✉</button>',
  component: '<span id=verb>Send</span><span id=what>workbook</span><button aria-labelledby="verb what">✉</button>',
  relabel: '<span id=desc>Next track</span><button aria-labelledby="desc">▶</button>',
  relabelLesson: '<span id=desc>Next track</span><button aria-labelledby="desc">▶</button>',
  stopAlerts: '<button>Stop reminders</button>',
  playQuiz: '<button>Play a quiz</button>',
  titledExercise: '<button aria-label="Play: Vocabulary practice">▶</button>',
  shadowLesson: '<button aria-label="Play: Pronunciation practice">▶</button>',
  nextForm: '<button>Next video question</button>',
  inputButton: '<input type=button value="Confirm attendance">',
  disclosure: '<details><summary>Request a printed transcript</summary>Choose an address</details>',
  switch: '<div role=switch tabindex=0 aria-checked=false>Email me updates</div>',
  media: '<button>Play video</button><button>Pause recording</button><button>Mute audio</button>' +
    '<button>Stop playback</button><button>Close player</button><button>Watch live</button>' +
    '<button>Seek forward 10 seconds</button><button>Volume 70%</button><button>Play (k)</button>',
  transport: '<a href="/next">Next episode</a><button>Previous track</button><button>Skip 10 seconds</button>' +
    '<button>Next</button><button title="Skip back 10 seconds">10</button><button>Skip to the next video</button>' +
    '<span id=desc>Pause recording</span><button aria-labelledby="desc">⏸</button><input type=range aria-label="Volume">',
};
const child = `<!doctype html><title>Event centre</title><style>h3 {margin:5px}body{font:15px system-ui}</style>
  <main><h3>Last week's recording</h3><button>Play recording</button></main>
  <script>
  const root = document.querySelector('main');
  const panel = document.createElement('div');
  root.append(panel);
  if (location.search==='?existing') panel.attachShadow({mode:'open'});
  const actions = ${JSON.stringify(actions)};
  const workshop = ${JSON.stringify(workshop)};
  const passive = ${JSON.stringify(passive)};
  // Only the page's own component knows its private tree. The test uses
  // ordinary keyboard input and checks the result outside the component.
  customElements.define('workshop-form', class extends HTMLElement {
    connectedCallback(){
      const tree=this.attachShadow({mode:'closed'});
      tree.innerHTML='<label>My title <input></label><button>Preview</button>';
      tree.querySelector('button').onclick=e=>{
        if(e.isTrusted)root.querySelector('output').textContent+=tree.querySelector('input').value;
      };
    }
  });
  customElements.define('player-actions', class extends HTMLElement {
    connectedCallback(){
      this.attachShadow({mode:'open'}).innerHTML='<button>Pause</button><input type=range aria-label="Volume">';
    }
  });
  customElements.define('player-chrome', class extends HTMLElement {
    connectedCallback(){
      this.attachShadow({mode:'closed'}).innerHTML='<button>Play</button>';
    }
  });
  const render = kind => {
    if (Object.hasOwn(passive,kind)) {
      root.innerHTML=passive[kind]+'<output>Updated</output>';
      if (kind==='changingTitle') setTimeout(()=>root.querySelector('#desc').textContent='Play: Interview',120);
      return;
    }
    if (Object.hasOwn(workshop,kind)) {
      if (kind==='split') root.replaceChildren();
      if (kind==='later') {
        root.replaceChildren();
        setTimeout(()=>render('retained'),400);
        return;
      }
      root.innerHTML='<strong>Current session</strong><br>'+workshop[kind]+'<output></output>';
      const range=root.querySelector('input[type=range]');
      if(range)range.oninput=e=>{if(e.isTrusted)root.querySelector('output').textContent+=range.value};
      return;
    }
    if (Object.hasOwn(actions,kind)) {
      const host=kind==='component'||kind==='shadowLesson' ? panel.attachShadow({mode:'open'}) : root;
      host.innerHTML=actions[kind]+'<output></output>';
      const button=host.querySelector('button,a,input,summary,[role=switch]');
      button.onclick=e=>{
        e.preventDefault();
        if(e.isTrusted)host.querySelector('output').textContent+='Done';
      };
      if (kind==='relabel') setTimeout(()=>host.querySelector('#desc').firstChild.data='Next question',700);
      if (kind==='relabelLesson') setTimeout(()=>host.querySelector('#desc').textContent='Play: Practice session',180);
      return;
    }
    if (['shadow','existing','attach','nested','poll','shadowplay'].includes(kind)) {
      const form = '<label>Ask <input id=q></label><button id=preview>Preview</button><output></output>';
      if (kind==='nested') {
        const sub = document.createElement('iframe');
        sub.srcdoc = form + '<script>preview.onclick=e=>{if(e.isTrusted)document.querySelector("output").textContent=q.value}<\\/script>';
        panel.replaceChildren(sub);
        return;
      }
      if (kind==='poll') {
        panel.innerHTML='<div tabindex=0 role=radio aria-checked=false>School bus</div>';
        panel.firstChild.onclick=e=>{if(e.isTrusted)e.target.setAttribute('aria-checked','true')};
        return;
      }
      const host = kind==='shadow' || kind==='shadowplay' ? document.createElement('question-panel') : panel;
      const shadow = host.shadowRoot || host.attachShadow({mode:'open'});
      if (kind==='shadowplay') shadow.innerHTML='<button>Play</button><input type=range aria-label="Volume">';
      else {
        shadow.innerHTML=form;
        shadow.querySelector('button').onclick=e=>{
          if(e.isTrusted)shadow.querySelector('output').textContent=shadow.querySelector('input').value;
        };
      }
      if (panel!==host) panel.append(host);
      return;
    }
    if (kind === 'rename') {
      const button = root.querySelector('button');
      button.firstChild.data = 'Preview';
      button.onclick = e => { if(e.isTrusted)button.textContent = 'Sent'; };
      return;
    }
    if (kind === 'play') {
      root.innerHTML = '<h3>Now playing</h3><video controls></video><button>Pause</button>' +
        '<input type="range" aria-label="Position"><button aria-label="Mute">🔈</button><button>Full screen</button>';
      return;
    }
    if (kind === 'resume') {
      root.querySelector('button').textContent='Resume playback';
      root.querySelector('input').value = 44;
      return;
    }
    const field = kind === 'choice' ? '<select id=q aria-label="Topic"><option>Bus</option><option>Uniform</option></select>'
      : kind === 'editor' ? '<div id=q role=textbox contenteditable=true tabindex=0 aria-label="Question"></div>'
      : kind === 'button' ? 'Will there be a bus?' : '<label>Question <input id=q></label>';
    root.innerHTML='<h3>Question for the governors</h3>'+field+'<p><button id=preview>Preview</button> <output></output>';
    preview.onclick = e => {
      if(e.isTrusted) document.querySelector('output').textContent=window.q?.value||window.q?.textContent||'Bus question';
    };
  };
  addEventListener('message', e => {
    if (e.source !== parent || typeof e.data !== 'string') return;
    const delayed=Object.hasOwn(actions,e.data)||Object.hasOwn(workshop,e.data);
    setTimeout(()=>render(e.data),e.data === 'late'?1700:delayed?550:0);
  });
  </script>`;
function eventPage(kind: string, same = false, insertLate = false) {
  const src = `http://${same ? 'council' : 'video'}.test:{{PORT}}/recording${kind==='existing'?'?existing':''}`;
  const box = `<aside id="dock"><iframe height=180 width=320 src="${src}" title="Event centre" id="widget"></iframe>
    <button aria-label="Close" id="quit">×</button></aside>`;
  return `<!doctype html><title>School governors</title><style>
    aside{position:fixed;right:16px;bottom:16px;width:320px;background:#254c60}
    iframe{display:block;border:none}#quit{position:absolute;right:2px;top:2px}main{font:18px system-ui}
    </style><main><h1>School governors</h1><p>Watch the recording or ask the governors a question for the next meeting.</p>
    <button id="ask">Ask a question</button><button id="other">Open a different recording</button>
    <button id="follow">Follow meeting</button><iframe id="neighbour" width=320 height=180 src="${src}"></iframe></main>
    <script>
    const add=()=>document.body.insertAdjacentHTML('beforeend',${JSON.stringify(box)});
    ${insertLate ? 'setTimeout(add,700)' : 'add()'};
    ask.onclick=e=>{if(e.isTrusted)widget.contentWindow.postMessage('${kind}','*')};
    other.onclick=e=>{if(e.isTrusted)neighbour.contentWindow.postMessage('field','*')};
    follow.onclick=e=>{if(e.isTrusted)follow.textContent='Following'};
    </script>`;
}

test.beforeAll(async () => {
  const pages: Record<string,string> = {'/recording':child, '/same':eventPage('field',true),
    '/delayed':eventPage('field',false,true)};
  for (const k of [...Object.keys(actions),...Object.keys(workshop)]) pages['/'+k] = eventPage(k);
  for (const k of ['field','choice','editor','button','late','play','rename','shadow','existing','attach','nested','poll','shadowplay']) pages['/'+k] = eventPage(k);
  ({app,port,close}=await setup10('manual', pages));
});
test.afterAll(async () => close?.());
test.beforeEach(async () => reset10(app));

test('a past activation expires and a new field always releases the player', async () => {
  const {page}=await choose('retained');
  try {
    const dock=page.locator('#dock'), frame=page.frameLocator('#widget');
    await page.locator('#follow').click();
    await expect(page.locator('#follow')).toHaveText('Following');
    await page.waitForTimeout(4500);
    const update=(kind:string)=>page.locator('#widget').evaluate((el,kind)=>
      (el as HTMLIFrameElement).contentWindow!.postMessage(kind,'*'),kind);
    await update('privatePlayer');
    await expect(frame.locator('output')).toHaveText('Updated');
    await page.waitForTimeout(800);
    await expect(dock).toBeHidden();
    await update('field');
    await expect(dock).toBeVisible({timeout:4000});
    await expect(frame.locator('#q')).toBeVisible();
  } finally { await page.close(); }
});

for (const kind of Object.keys(passive)) test('passive player update — '+kind, async () => {
  const {page}=await choose('retained');
  try {
    await page.reload();
    const frame=page.frameLocator('#widget'), dock=page.locator('#dock');
    await expect(dock).toHaveAttribute('data-winnow','hide');
    await expect(frame.getByText("Last week's recording")).toBeAttached();
    await page.waitForTimeout(500);
    await page.evaluate(kind=>{
      // A synthetic activation must not make an unsolicited update trusted.
      document.querySelector<HTMLButtonElement>('#ask')!.click();
      document.querySelector<HTMLIFrameElement>('#widget')!.contentWindow!.postMessage(kind,'*');
    },kind);
    await expect(frame.locator('output')).toHaveText('Updated');
    await page.waitForTimeout(1300);
    await expect(dock).toBeHidden();
    if (kind==='changingTitle') {
      await page.locator('#follow').click();
      await expect(page.locator('#follow')).toHaveText('Following');
      await page.waitForTimeout(1400);
      await expect(dock).toBeHidden();
    }
    // A later real request in that same frame must still work.
    await page.locator('#ask').press('Enter');
    await expect(frame.locator('workshop-form')).toBeAttached();
    await expect(dock).toBeVisible({timeout:4000});
  } finally { await page.close(); }
});

for (const kind of Object.keys(workshop)) test('workshop replacement — '+kind, async () => {
  const {page,tabId}=await choose(kind);
  try {
    for (const saved of [false,true]) {
      if (saved) await page.reload();
      const frame=page.frameLocator('#widget'), dock=page.locator('#dock');
      await expect(dock).toHaveAttribute('data-winnow','hide');
      if (saved && ['closed','rating','retained','split'].includes(kind)) await page.waitForTimeout(11000);
      await expect(dock).toBeHidden();
      if (saved) await page.locator('#ask').press('Enter');
      else await page.locator('#ask').click();
      await expect(frame.locator('output')).toBeAttached();
      if (['sliders','playerComponent','openControls'].includes(kind)) {
        await page.waitForTimeout(1400);
        await expect(dock).toBeHidden();
        continue;
      }
      await expect(dock).toBeVisible({timeout:4000});
      await page.frameLocator('#neighbour').getByRole('button').focus();
      await page.keyboard.press('Tab');
      const editor=kind!=='rating' && kind!=='separate';
      if (editor) {
        await page.keyboard.type('Oak');
        await page.keyboard.press('Tab');
        await page.keyboard.press('Enter');
      } else await page.keyboard.press('ArrowRight');
      await expect(frame.locator('output')).toHaveText(editor?'Oak':'4');
      await page.locator('#follow').click();
      await expect(page.locator('#follow')).toHaveText('Following');
      expect((await getState(app,tabId)).judged).toBe(0);
    }
  } finally { await page.close(); }
});

for (const kind of Object.keys(actions)) test('saved player action — '+kind, async () => {
  const {page,tabId}=await choose(kind);
  try {
    await page.reload();
    const frame=page.frameLocator('#widget'), dock=page.locator('#dock');
    await expect(dock).toHaveAttribute('data-winnow','hide');
    if (kind==='component') await page.waitForTimeout(11000);
    await expect(dock).toBeHidden();
    await page.locator('#ask').click();
    await expect(frame.locator('output')).toBeAttached();
    if (kind==='transport' || kind==='media') {
      await page.waitForTimeout(1700);
      await expect(dock).toBeHidden();
      return;
    }
    if (kind==='relabel') {
      await expect(frame.locator('#desc')).toHaveText('Next track');
      await expect(dock).toBeHidden();
      await expect(frame.locator('#desc')).toHaveText('Next question');
    }
    await expect(dock).toBeVisible({timeout:4000});
    if (kind==='switch') await frame.getByRole('switch').click();
    else await frame.locator('button,a,input,summary').last().press('Enter');
    await expect(frame.locator('output')).toHaveText('Done');
    await page.locator('#follow').click();
    await expect(page.locator('#follow')).toHaveText('Following');
    expect((await getState(app,tabId)).judged).toBe(0);
  } finally { await page.close(); }
});

async function choose(kind: string) {
  const tab = await open(app,url(kind),1120,770);
  const {page,tabId,cdp}=tab;
  expect((await pick(app,tabId)).ok).toBe(true);
  await page.mouse.move(940,665);
  await expect.poll(async ()=>(await ui(cdp)).picker?.label).toContain('Floating player');
  await page.mouse.click(940,665);
  await expect(page.locator('#dock')).toBeHidden();
  await expect.poll(()=>hideRules(app)).toMatchObject([{ player:true }]);
  return tab;
}
async function ask(page: Page, kind: string) {
  const dock=page.locator('#dock'), frame=page.frameLocator('#widget');
  await expect(dock).toHaveAttribute('data-winnow','hide');
  await expect(frame.locator('h3')).toHaveText("Last week's recording");
  await page.locator('#ask').click();
  await expect(frame.locator('#preview')).toBeAttached();
  await expect(dock).toBeVisible({timeout:4000});
  await expect(frame.locator('#preview')).toBeVisible();
  if(kind!=='button'){
    if(kind==='choice') {
      // Use the select's keyboard type-ahead, avoiding the OS menu.
      await frame.locator('#q').press('u');
      await expect(frame.locator('#q')).toHaveValue('Uniform');
    } else {
      await frame.locator('#q').click();
      await page.keyboard.type('Where?');
    }
    await page.keyboard.press('Tab');
    await expect(frame.locator('#preview')).toBeFocused();
    await page.keyboard.press('Enter');
  } else await frame.locator('#preview').click();
  await expect(frame.locator('output')).toHaveText(kind==='choice'?'Uniform':kind==='button'?'Bus question':'Where?');
  await page.locator('#follow').click();
  await expect(page.locator('#follow')).toHaveText('Following');
}

for (const kind of ['field','choice','editor','button','late','same']) test('an in-place task releases the player and accepts input — '+kind, async () => {
  const {page,tabId}=await choose(kind);
  try {
    await ask(page,kind);
    await page.reload();
    await ask(page,kind);
    expect((await getState(app,tabId)).judged).toBe(0);
  } finally { await page.close(); }
});

test('the saved hide still releases a question after reporting has stopped', async () => {
  const {page}=await choose('field');
  try {
    await page.goto(url('delayed'));
    await expect(page.locator('#dock')).toHaveAttribute('data-winnow','hide');
    await page.waitForTimeout(11000);
    await ask(page,'field');
  } finally { await page.close(); }
});

test('another frame and playback changes do not undo the pick', async () => {
  const {page}=await choose('play');
  try {
    for(const saved of [false,true]){
      if(saved)await page.reload();
      await expect(page.locator('#dock')).toHaveAttribute('data-winnow','hide');
      await page.locator('#other').click();
      await expect(page.frameLocator('#neighbour').locator('#q')).toBeVisible();
      await page.locator('#ask').click();
      await expect(page.frameLocator('#widget').locator('h3')).toHaveText('Now playing');
      await page.locator('#widget').evaluate(el=>(el as HTMLIFrameElement).contentWindow!.postMessage('resume','*'));
      await expect(page.frameLocator('#widget').locator('button').first()).toHaveText('Resume playback');
      await page.waitForTimeout(900);
      await expect(page.locator('#dock')).toBeHidden();
    }
  } finally { await page.close(); }
});

test('changing only the existing playback button text can expose a task', async () => {
  const {page}=await choose('rename');
  try {
    await page.waitForTimeout(750);
    await page.locator('#ask').click();
    const button=page.frameLocator('#widget').locator('button');
    await expect(button).toHaveText('Preview');
    await expect(button).toBeVisible();
    await button.click();
    await expect(button).toHaveText('Sent');
  } finally { await page.close(); }
});

test('in Auto a saved pick still releases a task after ordinary reports cease', async () => {
  await configure(app.sw, { ...BASE, mode:'auto' }, '');
  try {
    const {page}=await choose('field');
    try {
      await page.reload();
      await expect(page.locator('#dock')).toHaveAttribute('data-winnow','hide');
      await page.waitForTimeout(11000);
      await ask(page,'field');
    } finally { await page.close(); }
  } finally { await configure(app.sw, BASE, ''); }
});

for (const kind of ['shadow','existing','attach','nested','poll','shadowplay']) {
  test('reused player handles embedded controls — ' + kind, async () => {
    const {page}=await choose(kind);
    try {
      for (const saved of [false,true]) {
        if (saved) await page.reload();
        const dock=page.locator('#dock');
        await expect(dock).toHaveAttribute('data-winnow','hide');
        const player=page.frameLocator('#widget');
        await expect(player.locator('h3')).toHaveText("Last week's recording");
        await page.waitForTimeout(500);
        await page.locator('#ask').click();
        if (kind==='shadowplay') {
          await expect(player.locator('question-panel input')).toBeAttached();
          await page.waitForTimeout(1200);
          await expect(dock).toBeHidden();
          continue;
        }
        const frame=kind==='nested' ? player.frameLocator('iframe') : player;
        await expect(frame.locator(kind==='poll' ? '[role=radio]' : '#q')).toBeAttached();
        await expect(dock).toBeVisible({timeout:4000});
        if (kind==='poll') {
          await player.getByRole('radio').click();
          await expect(player.getByRole('radio')).toHaveAttribute('aria-checked','true');
        } else {
          await frame.locator('#q').click();
          await page.keyboard.type('Next stop?');
          await frame.locator('#preview').click();
          await expect(frame.locator('output')).toHaveText('Next stop?');
        }
      }
    } finally { await page.close(); }
  });
}
