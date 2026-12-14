import type { PlayerWatchMessage } from '../shared/types.ts';

// A hidden frame has no layout, so client rectangles and visibility tests on
// its fields cannot tell us whether the player has become an application.
const FIELDS = 'input:not([type=hidden],[type=range],[type=button],[type=reset]),textarea,select,' +
  '[contenteditable=""],[contenteditable=true],[contenteditable=plaintext-only],[role=textbox],[role=combobox],[role=listbox],' +
  '[role~=radio i],[role~=checkbox i],[role~=searchbox i],[role~=spinbutton i]';
const ACTIONS = 'button,input[type=button],summary,[role~=button i],a[href],area[href],[role~=link i],' +
  '[role~=switch i],[role~=menuitem i],[role~=tab i]';
const SLIDERS = 'input[type=range],[role~=slider i]';
// A player can be reused as a task panel. "Stop reminders" and "Next
// video question" both start like playback controls. Require the whole
// name to describe playback before leaving a requested action hidden.
const SETTING = /^(?:(?:volume|sound|captions?|subtitles?|autoplay)(?: (?:on|off|\d{1,3}%))?|settings|playback (?:speed|rate)|quality|speed|(?:enter |exit )?full ?screen|picture[ -]in[ -]picture|loading|buffering)$/i;
const QUALITY = /^(?:(?:video|playback) )?(?:quality|resolution)(?:: ?| )(?:auto(?:matic)?(?: \(\d{3,4}p\))?|u?hd|sd|(?:\d{3,4}p(?:\d{2,3})?|[248]k)(?: (?:hd|uhd|hdr))?)$/i;
const TRANSPORT = /^(?:play|pause|replay|stop|mute|unmute|seek|rewind|fast forward|watch|listen|close|dismiss|previous|next|skip|forward|resume)\b/i;
const MEDIA_TARGET = /^(?:to )?(?:the )?(?:next |previous )?(?:episode|video|track|song|clip|chapter|recording|playback|playing|watching|listening|audio|intro|credits|ad|trailer|scene|segment|player|live|live stream|highlights)(?: \d+)?$/i;
function playback(name: string): boolean {
  const command = name.replace(/ \([a-z0-9]\)$/i, '');
  if (SETTING.test(command) || QUALITY.test(command) || /^(?:shuffle|repeat)(?: all| one| on| off)?$/i.test(command) ||
      /^turn (?:on|off) (?:subtitles|captions)$/i.test(command)) return true;
  // Playback readouts include a current setting or a composite duration.
  // Keep these anchored so additional task instructions remain actionable.
  if (/^(?:playback )?(?:rate|speed):? (?:normal|\d+(?:[.,]\d+)?\s*[x×])$/i.test(command) ||
      /^skip (?:the )?(?:recap|opening(?: credits| sequence)?)$/i.test(command)) return true;
  if (!TRANSPORT.test(command)) return false;
  const target = command.replace(TRANSPORT, '').replace(/^[\s:–-]+/, '');
  return !target || MEDIA_TARGET.test(target) ||
    /^(?:(?:to|forward|back|backward) )?(?:\d+\s*(?:h|hr|hours?|m|min|minutes?|s|sec|seconds?)\s*){1,3}$/i.test(target);
}

export function controlName(el: Element, action: boolean): string {
  // Resolve references only in this control's tree, including references
  // to hidden label text. Never look up field values or destinations.
  const ids = el.getAttribute('aria-labelledby')?.trim();
  if (ids) {
    const tree = el.getRootNode();
    if (tree instanceof Document || tree instanceof ShadowRoot) {
      const labels = ids.split(/\s+/).map(id => {
        const label = tree.getElementById(id);
        return label?.getAttribute('aria-label') || label?.textContent || '';
      }).join(' ').trim();
      if (labels) return labels;
    }
  }
  const label = el.getAttribute('aria-label')?.trim();
  if (label) return label;
  if (el instanceof HTMLInputElement && el.type === 'range' && el.labels?.length) {
    const caption = Array.from(el.labels, l => l.textContent).join(' ').trim();
    if (caption) return caption;
  }
  if (action) {
    const text = el.textContent?.trim();
    if (text && /\p{L}/u.test(text)) return text;
    const alt = el.getAttribute('alt') || el.querySelector('img[alt]')?.getAttribute('alt');
    return alt || el.getAttribute('title') || text || '';
  }
  return el.getAttribute('title') || '';
}

const CONTROLS = FIELDS + ',' + ACTIONS + ',' + SLIDERS;
const MEDIA_SLIDER = /^(?:(?:audio|video|media|playback|player) )?(?:position|volume|progress|seek|seek to (?:position|time)|time|timeline|scrub|scrubber|speed|playback rate)(?: bar| slider| control)?(?:[: ]+[\d.:/% -]+)?$/i;
type Candidate = (control: Element) => void;

// A single command or a Previous/Next pair can advance an activity.
// A scrubber, media element or other transport buttons in the same
// group give us stronger evidence that this is still playback.
function ambiguousCommand(el: Element, name: string): boolean {
  if (!/^(?:play|resume|next|previous|replay|skip)$/i.test(name)) return false;
  const group = el.closest('[role~=toolbar i]') ?? el.parentNode;
  if (!group || group.querySelector('video,audio,' + SLIDERS)) return false;
  const actions = group.querySelectorAll(ACTIONS);
  if (actions.length === 1) return true;
  if (actions.length !== 2 || !/^(?:next|previous)$/i.test(name)) return false;
  const other = actions[0] === el ? actions[1]! : actions[0]!;
  const opposite = name.toLowerCase() === 'next' ? 'previous' : 'next';
  return controlName(other, true).trim().toLowerCase() === opposite;
}

// A bare multiplier or bookmark is ambiguous outside a player. Require
// a neighbouring transport button and actual media in this control group
// or directly beside it. Never exempt links, form actions or disclosures.
function mediaAccessory(el: Element, name: string): boolean {
  if (!(el instanceof HTMLButtonElement) || el.form ||
      !/^(?:\d+(?:[.,]\d+)?\s*[x×]|(?:add |remove )?bookmark(?: (?:track|episode|recording|position))?)$/i.test(name) ||
      el.matches('[role],[form],[aria-controls],[aria-haspopup],[aria-expanded],[popovertarget],[commandfor]') ||
      el.closest('form,article,nav,[contenteditable]')) return false;
  const group = el.parentElement;
  if (!group) return false;
  const media = ':scope > :is(audio,video)';
  if (!group.querySelector(media) &&
      !(group.matches('div,[role~=toolbar i]') && group.parentElement?.querySelector(media))) return false;
  for (const button of group.querySelectorAll(':scope > button:enabled')) {
    if (button !== el && !button.closest('[hidden],[inert],[aria-hidden=true]') &&
        /^(?:play|pause|resume)(?: (?:audio|video|track|episode|recording|playback))?$/i.test(controlName(button, true).trim())) return true;
  }
  return false;
}

function isTask(el: Element, candidate?: Candidate): boolean {
  if (!el.matches(CONTROLS) || el.matches(':disabled') || el.closest('[hidden],[inert],[aria-hidden=true]')) return false;
  // A scrubber and a rating may have identical numbers. Use only the
  // associated name, leaving unnamed and media sliders alone.
  if (el.matches(SLIDERS) && !el.matches(FIELDS)) {
    const name = controlName(el, false).trim().replace(/\s+/g, ' ');
    return !!name && !MEDIA_SLIDER.test(name) && !playback(name);
  }
  // Never read the value of a field. Only select menus and actions can
  // be exempted by their playback labels, never free-text fields.
  const action = el.matches(ACTIONS);
  if (!action && !el.matches('select,[role=listbox],[role=combobox]')) return true;
  if (el.matches('a[download],area[download]')) return true;
  const name = controlName(el, action).trim().replace(/\s+/g, ' ');
  // A button input commonly gets its visible caption from its value.
  // Keep the field private and release the panel when no label is known.
  if (!name && el.matches('input[type=button]')) return true;
  // A titled Play command may start a recording or an exercise. Only
  // the embedding page knows whether a reader just requested a change.
  if (el.matches('button,[role~=button i]') &&
      (/^play(?:: .+| (?:next|previous) lesson)$/i.test(name) ||
       /^(?:subtitles?|captions?): [\p{L}][\p{L}\p{M} .()-]{0,48}$/iu.test(name) ||
       ambiguousCommand(el, name) || mediaAccessory(el, name))) {
    candidate?.(el);
    return false;
  }
  return !playback(name) && (!action || /[\p{L}\p{N}]/u.test(name));
}
function hasTask(root: Element | ShadowRoot, candidate?: Candidate): boolean {
  if (root instanceof Element && isTask(root, candidate)) return true;
  for (const el of root.querySelectorAll(CONTROLS)) if (isTask(el, candidate)) return true;
  return false;
}

// A new component can own a private application even when it has
// slotted text or sits beside a remaining Play or Close button. Only
// consider mounted custom elements, never inspect their private trees.
function opaqueComponent(el: Element): boolean {
  return el instanceof HTMLElement && el.localName.includes('-') && el.matches(':defined') &&
    !el.shadowRoot && !el.closest('[hidden],[inert],[aria-hidden=true]') &&
    !el.matches(CONTROLS) && !el.querySelector('audio,video,' + CONTROLS);
}

function changedTask(r: MutationRecord, candidate: Candidate): boolean {
  if (!r.target.isConnected) return false;
  const target = r.target instanceof ShadowRoot ? r.target.host :
    r.target instanceof Element ? r.target : r.target.parentElement;
  if (!target) return r.target === document && !!document.body && hasTask(document.body, candidate);
  if (r.type === 'attributes') {
    return ['hidden','inert','aria-hidden','disabled'].includes(r.attributeName!) ? hasTask(target, candidate) : isTask(target, candidate);
  }
  // A label may have changed in place. Avoid a document scan for each
  // timecode or progress update.
  const button = target.closest(ACTIONS);
  if (button && isTask(button, candidate)) return true;
  for (const node of r.addedNodes) {
    if (!(node instanceof Element) || !node.isConnected) continue;
    // A new browsing context can be a separate application. Do not
    // open its document or assume that the user picked it too.
    if (node.matches('iframe') || node.querySelector('iframe') || hasTask(node, candidate)) return true;
    if (opaqueComponent(node)) candidate(node);
    for (const child of node.querySelectorAll('*')) if (opaqueComponent(child)) candidate(child);
  }
  return false;
}

const WATCH: MutationObserverInit = {
  childList:true, subtree:true, characterData:true, attributes:true,
  attributeFilter:['role','type','contenteditable','title','aria-label','aria-labelledby','href','download','aria-hidden','disabled','hidden','inert'],
};

// Attaching a shadow root to an existing element produces no mutation.
// Only while an explicitly picked frame is hidden, walk a bounded slice
// of its elements per turn. Do not patch attachShadow or inspect closed
// trees. The mutation observer handles edits within roots already found.
function watchOpenTrees(observer: MutationObserver, release: () => void,
  reported: WeakSet<Element>, notify: () => void): () => void {
  const seen = new WeakSet<ShadowRoot>();
  const pending: TreeWalker[] = [];
  const visit = () => {
    if (!pending.length) pending.push(document.createTreeWalker(document, NodeFilter.SHOW_ELEMENT));
    for (let budget = 128; budget > 0 && pending.length; budget--) {
      const walker = pending[pending.length - 1]!;
      const el = walker.currentNode.isConnected ? walker.nextNode() as Element | null : null;
      if (!el) {
        pending.pop();
        continue;
      }
      // An external label can be replaced without touching its control.
      // Recheck references during this bounded walk, not on every clock tick.
      // An ambiguous button can also lose its neighbouring media or transport.
      if (el.hasAttribute('aria-labelledby') || (el instanceof HTMLInputElement && el.type === 'range') ||
          (el instanceof HTMLButtonElement && reported.has(el))) {
        // Changing a separate label can turn a playback button into a
        // possible exercise. Report the transition once. Repeating it
        // on every sweep could tie an old title to an unrelated click.
        let ambiguous = false;
        if (isTask(el, () => { ambiguous = true; })) return release();
        if (!ambiguous) reported.delete(el);
        else if (!reported.has(el)) {
          reported.add(el);
          notify();
        }
      }
      const root = el.shadowRoot;
      if (!root) continue;
      if (!seen.has(root)) {
        seen.add(root);
        observer.observe(root, WATCH);
        let ambiguous = false;
        if (hasTask(root, control => { reported.add(control); ambiguous = true; }) ||
            root.querySelector('iframe')) return release();
        if (ambiguous) notify();
      }
      pending.push(document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT));
    }
  };
  const timer = setInterval(visit, 1000);
  const first = setTimeout(visit, 0);
  return () => { clearTimeout(first); clearInterval(timer); };
}

/** A visibility safeguard, independent of the frame's normal reporting
 * period. Listen on the extension channel, never page messages. Only
 * the selected direct child observes changes, and only until release. */
export function listenForPlayer(send: (m: PlayerWatchMessage) => Promise<unknown>): void {
  if (window.parent !== window.top || typeof chrome === 'undefined') return;
  let current: string | undefined;
  let observer: MutationObserver | undefined;
  let stopTrees: (() => void) | undefined;
  const stop = () => {
    current = undefined;
    stopTrees?.();
    stopTrees = undefined;
    observer?.disconnect();
    observer = undefined;
  };
  chrome.runtime.onMessage.addListener((m: PlayerWatchMessage) => {
    if (m.type !== 'playerWatch') return;
    const { id, index } = m;
    if (index === null) {
      if (current === id) stop();
      return;
    }
    if (window.parent.frames[index] !== window || current === id) return;
    stop();
    current = id;
    // Confirm that the same iframe still occupies this position before
    // looking for controls. The parent may have added a sibling meanwhile.
    void send({ type: 'playerSignal', id, changed: false }).then(ok => {
      if (current !== id) return;
      if (ok !== true) return stop();
      const release = () => {
        if (current !== id) return;
        stop();
        void send({ type: 'playerSignal', id, changed: true });
      };
      if (window.parent.frames[index] !== window) return release();
      const reported = new WeakSet<Element>();
      const notify = () => {
        if (current === id) void send({ type: 'playerSignal', id, changed: 'candidate' });
      };
      observer = new MutationObserver(records => {
        let ambiguous = false;
        const candidate = (el: Element) => { reported.add(el); ambiguous = true; };
        if (records.some(record => changedTask(record, candidate))) return release();
        // Remain armed when the change was passive. Only a definite
        // task or a parent-directed teardown ends the watch.
        if (ambiguous) notify();
      });
      observer.observe(document, WATCH);
      if (document.body && hasTask(document.body, el => reported.add(el))) return release();
      stopTrees = watchOpenTrees(observer, release, reported, notify);
    });
  });
}
