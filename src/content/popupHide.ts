/**
 * Takes a pop-up away as one unit and shows that the page works without it (round 10). After
 * the hide the page is checked (usable.ts); what keeps it from working is put right the way the
 * site's own Close button would have (an `inert` or `aria-hidden` page, blur, dimmer, dead
 * clicks, a scroll lock, a page pinned in place), each change recorded; then it is checked
 * again. If it still cannot be shown to work, `undo` puts everything back and the caller refuses.
 */
import { composedContains, composedParent } from './composed.ts';
import { isPureLayer, type PopupUnit } from './popupUnit.ts';
import { inOwnUi } from './dom.ts';
import { Fixes } from './repair.ts';
import { blockedAction, checkPage, proveScroll, skippedField, textField, twoFrames, windowSized, type PageCheck, type Problem } from './usable.ts';

const STATE_ATTR = 'data-winnow';

/** When the page is looked at again: the site may put its lock back (p18, v15). */
export const LATER_MS = [500, 2000];

const loading = (): boolean => document.readyState !== 'complete';
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** A tab in the background draws nothing and runs no animation: wait until it is looked at. */
function inView(): Promise<void> {
  if (document.visibilityState !== 'hidden') return Promise.resolve();
  return new Promise((r) => document.addEventListener('visibilitychange', () => r(), { once: true }));
}

/** When the reader last pressed something: what opens just after that is what they asked for. */
let touchedAt = -1e9;
let listening = false;
function listen(): void {
  if (listening) return;
  listening = true;
  for (const t of ['pointerdown', 'keydown'] as const) addEventListener(t, (e) => {
    if (e.isTrusted) touchedAt = performance.now();
  }, { capture: true, passive: true });
}

export type PopupInteraction = 'activation' | 'edit';

const participles = new Map([
  ['send', 'sent'], ['pay', 'paid'], ['make', 'made'], ['buy', 'bought'],
  ['write', 'written'], ['choose', 'chosen'], ['hold', 'held'], ['take', 'taken'],
]);

const negativeResult = /\b(?:not|never|but|except|error|failed|rejected|cancelled|canceled|pending|unsuccessful)\b/;

function actionLabel(control: Element) {
  if (!(control instanceof HTMLButtonElement) || control.isContentEditable ||
      control.querySelector('input, textarea, select, [contenteditable]')) return null;
  return control.innerText.trim().replace(/\s+/g, ' ').toLowerCase().match(/^([a-z]+) (.{1,48})$/);
}

function pastTense(verb: string): string {
  return participles.get(verb) ?? (/[^aeiou]y$/.test(verb)
    ? verb.slice(0, -1) + 'ied' : verb + (verb.endsWith('e') ? 'd' : 'ed'));
}

// Use a short, visible acknowledgement only to avoid an unnecessary
// warning. Never treat it as proof of a transaction or replay an action.
// Other output, such as a remaining capacity, is ambiguous.
function acknowledgement(status: Element | null | undefined, control: Element, requireAction = false): boolean {
  if (!(status instanceof HTMLElement)) return false;
  const group = status.closest('form, fieldset, article, section, [role=form], [role=group]');
  if (group && !group.contains(control)) return false;
  // A receipt can append a short identifier to a complete sentence.
  // Strip only a number-bearing token, never arbitrary trailing prose.
  const message = outputText(status).replace(/\s+/g, ' ').replace(/[.!]$/, '').toLowerCase();
  if (negativeResult.test(message)) return false;
  const result = message
    .replace(/ \(#?(?=[\w-]*\d)[\w-]{1,32}\)$/, '')
    .replace(/(?:[.,;] (?:ref(?:erence)?\.?|id|no\.?|number):?| [·•|–—-]) #?(?=[\w-]*\d)[\w-]{1,32}$/, '');
  if (!requireAction && /^(?:saved|booked|added|confirmed|sent|submitted|updated|reserved|completed|queued)(?:\s+\d+)?$/.test(result)) return true;
  // "Reserve seat" → "Seat reserved". Require the complete object and
  // verb, not just a word that might be part of "Seat not reserved".
  const label = actionLabel(control);
  if (!label) return false;
  const verb = label[1]!;
  const past = pastTense(verb);
  // Keep the whole button object even in a passive sentence such as
  // "Your tickets have been booked". Only strip a determiner if needed.
  const prefix = label[2] + ' ';
  const sentence = result.startsWith(prefix) ? result : result.replace(/^(?:your|the) /, '');
  if (!sentence.startsWith(prefix)) return false;
  const predicate = sentence.slice(prefix.length).replace(/^(?:(?:has|have) been|was|were) /, '');
  const [action, ...detail] = predicate.split(' ');
  if (action !== past && !(/[^aeiou][aeiou][^aeiouwxy]$/.test(verb) && action === verb + verb.at(-1) + 'ed')) return false;
  if (!detail.length) return true;
  const suffix = detail.join(' ');
  return /^(?:to|at|on|for|by|via) [\p{L}\p{N}][\p{L}\p{N} .:'’-]{0,64}$/u.test(suffix) &&
    !/\bno\b/.test(suffix);
}

const resultGroup = 'form, fieldset, article, section, aside, main, [role=form], [role=group], [role=main]';
const resultSelector = 'output, [role=status], [aria-live=polite], [aria-live=assertive]';

// Only compare short visible output, never form values or editable text.
// A window capture listener can finish the action before our click listener.
function outputText(node: HTMLElement): string {
  if (node.isContentEditable || node.querySelector('input, textarea, select, [contenteditable]') ||
      node.closest('[hidden],[inert],[aria-hidden=true]') ||
      !node.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return '';
  return node.innerText.trim().slice(0, 256);
}

// A checkout summary may be outside the controls' fieldset. Follow
// declared relationships only within the same tree.
function linkedResult(button: Element, controls: string[] | undefined): HTMLElement | null {
  const root = button.getRootNode();
  if (!(root instanceof Document || root instanceof ShadowRoot)) return null;
  const id = button.id;
  const ownsId = id && id.length <= 256 && root.getElementById(id) === button;
  for (const ref of controls?.slice(0, 8) ?? []) {
    if (!ref) continue;
    const target = root.getElementById(ref);
    if (!(target instanceof HTMLElement) || !target.matches(resultSelector)) continue;
    if (target instanceof HTMLOutputElement && target.htmlFor.length &&
        !(ownsId && target.htmlFor.contains(id))) continue;
    return target;
  }
  if (!ownsId || /\s/.test(id)) return null;
  return root.querySelector<HTMLOutputElement>(`output[for~="${CSS.escape(id)}"]`);
}

// Some pages put the receipt in plain text next to a button or its
// toolbar. Share the same small neighbourhood with notice placement.
// Keep the whole message if the site replaces inline emphasis in place.
export function adjacentResult(button: Element): HTMLElement | undefined {
  let branch = button;
  let single = true;
  for (let up = 0; up < 3 && branch.parentElement; up++) {
    const sibling = branch.nextElementSibling;
    if (sibling instanceof HTMLElement && !sibling.isContentEditable) {
      let node: Element = sibling;
      for (let depth = 0; depth < 3; depth++) {
        if (!node.matches('div, p, span, strong, b, em, i, small, mark') ||
            node.matches('[role], [aria-live], [contenteditable], [tabindex]')) break;
        if (!node.childElementCount) return sibling;
        if (node.childElementCount !== 1) break;
        node = node.firstElementChild!;
      }
    }
    // A section or named group can be just the wrapper of a single
    // button. Check its immediate neighbour once, never another group.
    if (branch !== button && branch.matches(resultGroup)) break;
    branch = branch.parentElement;
    single &&= branch.childElementCount === 1 && !branch.matches('[contenteditable], [tabindex]');
    if (branch.matches(resultGroup + ', body') &&
        !(single && branch.matches('section:not([role]), :is(div, section, span)[role=group]'))) break;
  }
}

// Text beyond the controls is weaker evidence. For a delivered click
// require feedback about that action, not just a changing sibling. A
// quantity and price can change together without a confirmation sentence.
function groupReceipt(control: Element, before: string, text: string): boolean {
  const label = actionLabel(control);
  if (!label || text.length > 160) return false;
  const message = text.toLowerCase().replace(/\s+/g, ' ').replace(/[.!]$/, '');
  if (negativeResult.test(message) || /\b(?:no|unable|declined|waiting|processing|unsent)\b/.test(message)) return false;
  const verb = label[1]!;
  const object = label[2]!.replace(/^(?:your|the|a|an|this) /, '');
  if (/^(?:add|remove|increase|decrease)$/.test(verb)) {
    const amount = /^(\d+)\s+([\p{L} -]{1,48}?)\s*(?:[·•|–—:-]\s*)?(\p{Sc})\s*([\d.,]+)$/u;
    const old = before.toLowerCase().match(amount), next = message.match(amount);
    const units = [object, object + 's', object + 'es', object.replace(/y$/, 'ies')];
    if (old && next && units.includes(old[2]!) && units.includes(next[2]!) &&
        old[3] === next[3] && old[4] !== next[4]) {
      const delta = Number(next[1]) - Number(old[1]);
      return verb === 'add' || verb === 'increase' ? delta > 0 : delta < 0;
    }
  }
  // The subject may include an assigned number. Keep any reference or
  // schedule separate from the completed clause.
  const clause = message.replace(/ [·•|–—-] (?=.*\d)[\p{L}\p{N} :.#-]{1,48}$/u, '');
  if (clause === pastTense(verb)) return true;
  const split = clause.lastIndexOf(' ');
  if (split < 1) return false;
  const state = clause.slice(split + 1);
  const subject = clause.slice(0, split).replace(/^(?:your|the) /, '').replace(/ #?\d+$/, '');
  if (verb === 'choose' || verb === 'select') {
    // A choice can name the actual time instead of repeating the
    // generic object. A changing count of selected items is ambiguous.
    return (state === 'selected' || state === 'chosen') &&
      (subject === object || (label[2]!.startsWith('this ') && /\b\d{1,2}:\d{2}\b/.test(subject)));
  }
  return subject === object && (state === pastTense(verb) || (verb === 'send' && state === 'received'));
}

// An output's for list often names the fields used in a calculation.
// Only follow field IDs in this task group. No field values are needed.
function usesLocalField(owners: DOMTokenList, button: Element, parent: Element): boolean {
  const root = button.getRootNode();
  if (!(root instanceof Document || root instanceof ShadowRoot)) return false;
  const group = button.closest(resultGroup);
  for (let i = 0; i < Math.min(8, owners.length); i++) {
    const field = root.getElementById(owners[i]!);
    if (field?.matches('input:not([type=submit],[type=button],[type=hidden]), select, textarea') &&
        (group ?? parent).contains(field) && field.closest(resultGroup) === group) return true;
  }
  return false;
}

// Prefer the button's declared relationship, then a local calculation,
// then an adjacent receipt over a generic status such as stock.
function pendingOutput(el: Element) {
  const button = el.closest('button, [role=button], input:is([type=button],[type=submit])');
  if (!button) return null;
  const controls = button.getAttribute('aria-controls')?.split(/\s+/);
  let branch = button;
  let budget = 96;
  let calculation: HTMLOutputElement | undefined;
  let output: HTMLOutputElement | undefined;
  let status: HTMLElement | undefined;
  for (let up = 0; up < 3 && branch.parentElement && budget; up++) {
    const parent = branch.parentElement;
    let level = [parent];
    for (let depth = 0; depth < 3 && level.length && budget; depth++) {
      const next: HTMLElement[] = [];
      for (const group of level) {
        for (const child of group.children) {
          if (!budget) break;
          budget--;
          if (child === branch || !(child instanceof HTMLElement)) continue;
          if (child.matches(resultSelector)) {
            if (child instanceof HTMLOutputElement && child.htmlFor.length && !child.htmlFor.contains(button.id)) {
              if (usesLocalField(child.htmlFor, button, parent)) calculation ??= child;
              continue;
            }
            if ((child instanceof HTMLOutputElement && child.htmlFor.length) || (child.id && controls?.includes(child.id))) {
              return { button, output: child, before: outputText(child), associated: true };
            }
            if (child instanceof HTMLOutputElement) output ??= child;
            else status ??= child;
          } else if (child.childElementCount && !child.matches(resultGroup) && !child.matches('button, [role=button], [contenteditable]')) {
            next.push(child);
          }
        }
      }
      level = next;
    }
    // A nearer status can be stock or delivery information. An output
    // explicitly linked to the button still wins across wrapper levels.
    if (calculation && !button.id && !controls) break;
    if (parent.matches(resultGroup + ', body')) break;
    branch = parent;
  }
  const linked = linkedResult(button, controls);
  if (linked) return { button, output: linked, before: outputText(linked), associated: true };
  const adjacent = !calculation && !output ? adjacentResult(button) : undefined;
  const nearby = calculation ?? output ?? adjacent ?? status;
  if (!nearby) return null;
  // Plain text could be an instruction. A second status must explicitly
  // acknowledge the requested action to disambiguate it from other updates.
  const alternate = nearby === adjacent && status ? { node: status, before: outputText(status) } : null;
  const outside = nearby === adjacent && nearby.closest(resultGroup) !== button.closest(resultGroup);
  return { button, output: nearby, before: outputText(nearby), associated: false, alternate, outside };
}

// Redraws may insert siblings before the original row. Match a unique
// new path by types and IDs under the nearest surviving parent. Never
// mistake a pre-existing neighbour for the replacement of a removed row.
function activationSlot(control: Element) {
  const steps: { parent: Element; tag: string; id: string }[] = [];
  const old = new Set<Element>();
  let node = control;
  while (steps.length < 5 && node.parentElement && node.parentElement.childElementCount <= 64) {
    const parent = node.parentElement;
    for (const child of parent.children) old.add(child);
    steps.push({ parent, tag: node.tagName, id: node.id });
    node = parent;
    if (node.matches('main, [role=main], body')) break;
  }
  return () => {
    let index = steps.findIndex(step => step.parent.isConnected);
    if (index < 0) return null;
    let level = [steps[index]!.parent];
    let budget = 320;
    for (; index >= 0; index--) {
      const step = steps[index]!;
      const next = new Set<Element>();
      for (const parent of level) {
        if (parent.childElementCount > 64) return null;
        for (const child of parent.children) {
          // A redraw can wrap a row in one or two new layout elements.
          // A group may label its contents. Skip interactive wrappers and
          // pre-existing neighbours, even if moved inside a new group.
          let node = child;
          for (let depth = 0; depth < 3; depth++) {
            if (old.has(node)) break;
            if (--budget < 0) return null;
            if (node.tagName === step.tag && node.id === step.id) next.add(node);
            if (!node.matches('div, span, section') || node.matches('[role]:not([role=group]), [contenteditable], [tabindex]') ||
                node.childElementCount !== 1) break;
            node = node.firstElementChild!;
          }
        }
      }
      level = Array.from(next);
    }
    return level.length === 1 ? level[0] : null;
  };
}

/** The event may be handled entirely in capture. Allow a delegated action
 * to update its controls or show a result. An unrelated clock elsewhere on
 * the page, or one continually ticking beside the button, is not a result. */
function watchActivation(e: Event, el: Element, signal: AbortSignal, blocked: () => void, uncertain: () => void,
  press: ReturnType<typeof pendingOutput>): void {
  const control = el.closest('button, a[href], input, [role=button], summary');
  if (!control) return;
  if (control instanceof HTMLElement && control.matches('details > summary')) {
    const details = control.parentElement as HTMLDetailsElement;
    const open = details.open;
    setTimeout(() => {
      if (e.defaultPrevented && details.open === open && control.isConnected && control.getClientRects().length) blocked();
    }, 300);
    return;
  }
  // Cancelled Enter in an ordinary form field can suppress the implicit
  // submit entirely. Observe the same result pane without submitting.
  const implicit = e.type === 'keydown';
  const button = implicit || control.matches('button, [role=button], input:is([type=button],[type=submit])');
  const link = !button && control.matches('a[href]');
  // A spinner or "Please wait" can disappear without the action ever
  // completing. Compare the final button to its initial state. Never
  // inspect form values, and keep this snapshot local to the click.
  const buttonState = (node: Element) => [
    node.textContent, node.getAttribute('aria-label'), node.getAttribute('aria-expanded'),
    node.getAttribute('aria-pressed'), node.getAttribute('aria-checked'),
  ];
  const before = button && !control.closest('[contenteditable]') &&
    !control.querySelector('textarea, [contenteditable]') ? buttonState(control) : null;
  const replacement = before ? activationSlot(control) : null;
  const result = press?.button === control ? press : null;
  const replacementOutput = result ? activationSlot(result.output) : null;
  const pressedAt = touchedAt;
  // A window capture handler may already have marked the button busy
  // before our listener runs. Neither busy nor returning to idle proves
  // that an action worked. Remember both capture orders.
  const busy = () => control.matches('[aria-busy=true], :disabled');
  const initiallyBusy = busy();
  let attempted = initiallyBusy;
  const changed = new Map<Element, number>();
  const feedback = button || link ? new MutationObserver(records => {
    // An inserted suggestion list can be hidden even when its parent form
    // is visible. Remember what changed, then check visibility once at the
    // deadline so that a result can be filled before it is shown.
    const batch = new Set<Element>();
    for (const r of records) {
      if (r.target === control && (r.attributeName === 'aria-busy' || r.attributeName === 'disabled')) attempted = true;
      if (r.addedNodes.length) {
        for (const child of r.addedNodes) {
          if (child instanceof Element) batch.add(child);
          else if (child instanceof Text && child.parentElement && !child.parentElement.isContentEditable &&
              !child.parentElement.matches('textarea, input') && child.data.trim()) batch.add(child.parentElement);
        }
      } else if (r.type !== 'childList') {
        const el = r.target instanceof Element ? r.target : r.target.parentElement;
        if (el) batch.add(el);
      }
    }
    for (const el of batch) changed.set(el, (changed.get(el) ?? 0) + 1);
  }) : null;
  // A delegated action can update a result pane outside its own section.
  // Outside the local controls and their adjacent receipt, look for
  // explicit output or live regions only.
  const scope = control.closest('main, [role=main]') ??
    control.closest('form, fieldset, section, article, [role=form], [role=group]');
  feedback?.observe(scope ?? control.parentElement ?? control, {
    subtree: true, childList: true, characterData: true, attributes: true,
    attributeFilter: ['aria-expanded', 'aria-pressed', 'aria-checked', 'aria-busy', 'disabled', 'open', 'hidden'],
  });
  const stop = () => {
    clearTimeout(timer);
    control.removeEventListener('click', arrive, true);
    feedback?.disconnect();
    signal.removeEventListener('abort', stop);
  };
  // Reaching a button is not proof its handler accepted the action.
  // A site can silently ignore it while its own modal state is active.
  // Give direct handlers time to show a result. Never replay the click.
  // An empty fragment also serves as a scripted button. If the click
  // reaches it uncancelled, its own handler can intentionally suppress
  // navigation, e.g. to copy a link. Keep real destinations distinct.
  const placeholder = link && control.getAttribute('href')?.trim() === '#';
  let reachedAction = implicit;
  const arrive = (event: Event) => {
    if (event !== e) return;
    if (button || (placeholder && !event.defaultPrevented)) reachedAction = true;
    else if (!link) stop();
  };
  if (!implicit && (!link || placeholder)) control.addEventListener('click', arrive, { capture: true, passive: true });
  signal.addEventListener('abort', stop, { once: true });
  if (link || implicit) setTimeout(() => { if (!e.defaultPrevented) stop(); }, 0);
  const timer = setTimeout(() => {
    stop();
    if (!button && !e.defaultPrevented) return;
    // A framework may redraw the identical button in the same place.
    // Compare that replacement, without assuming any removal was a failure.
    const current = control.isConnected ? control : replacement?.();
    if (!current?.isConnected || !current.getClientRects().length) return;
    const redrawn = current !== control;
    if (redrawn && (current.closest('[contenteditable]') || current.querySelector('textarea, [contenteditable]'))) return;
    // A lasting button change can be the whole response, e.g. a toggle.
    // A spinner that disappeared or a transient busy state cannot.
    if (before && !initiallyBusy && !busy() && buttonState(current).some((value, i) => value !== before[i])) return;
    // A sibling update cannot establish a response when the button's
    // own output is still blank or still shows the previous total. Also
    // compare a result delivered synchronously or in a replacement row.
    const slot = result?.output.isConnected ? result.output : replacementOutput?.();
    const text = slot instanceof HTMLElement ? outputText(slot) : '';
    const updated = !!text && text !== result?.before;
    if (slot && updated && !changed.has(slot)) changed.set(slot, 1);
    const other = result?.alternate;
    if (other && !updated && other.node.isConnected && outputText(other.node) !== other.before &&
        acknowledgement(other.node, current, true)) return;
    let response = false;
    for (const [target, count] of changed) {
      if (current.contains(target) || (redrawn && target.contains(current))) continue;
      // Ignore ongoing clocks, hidden updates and changes to headings.
      if (count > 2 || inOwnUi(target) || target.closest('time, [role=timer], h1, h2, h3, h4, h5, h6, [role=heading]') ||
          !target.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
      const relevant = !slot || (updated && slot.contains(target));
      if (result?.outside && relevant) {
        if (slot && target === slot && adjacentResult(current) === slot &&
            (acknowledgement(slot, current, true) || (reachedAction && groupReceipt(current, result.before, text)))) return;
        if (reachedAction) continue;
      } else if (relevant && acknowledgement(target.closest('output, [role=status], [aria-live]') ?? slot, current)) return;
      if (!relevant && reachedAction) continue;
      if (slot?.contains(target) || current.parentElement?.contains(target) ||
          target.closest('output, [role=status], [role=alert], [aria-live]')) response = true;
    }
    if (reachedAction) {
      // A handler may move focus into a menu. A later Tab, a temporary
      // disable or a redraw can also move focus without doing the task.
      // A page can redirect focus while its modal is still active.
      // That does not answer a request with an unchanged linked result.
      const unanswered = result?.associated && !updated;
      if (!response && document.hasFocus() && (unanswered || current.matches(':focus-within') || document.activeElement === document.body ||
          attempted || redrawn || touchedAt !== pressedAt)) uncertain();
    } else if (response || attempted || busy()) {
      // The site may still be working. Keep any result visible and let
      // the reader decide whether to bring back the site's dismissal.
      uncertain();
    } else blocked();
  }, button ? 2050 : link ? 1400 : 0);
}

// Key bindings that adjust a declared widget. A site may implement the
// whole interaction in keydown, cancelling the browser's default behavior.
function adjustsWidget(e: KeyboardEvent, el: Element): boolean {
  if (e.key === ' ' || e.key === 'Enter') {
    return el.matches('[role=switch], [role=checkbox], [role=radio], [role=tab]') ||
      (e.key === ' ' && el.matches('input:is([type=checkbox], [type=radio])'));
  }
  const arrow = e.key.startsWith('Arrow');
  const edge = e.key === 'Home' || e.key === 'End';
  if (!arrow && !edge && e.key !== 'PageUp' && e.key !== 'PageDown') return false;
  return el.matches('input[type=range], [role=slider], [role=spinbutton], [role=scrollbar]') ||
    ((arrow || edge) && el.matches('[role=tab], [role=radio]')) ||
    (arrow && el.matches('input:is([type=radio], [type=number])'));
}

/** Watch adjustments on a real widget, and preserve the stronger existing
 * reversal for trapped select and gallery navigation. */
function watchControlKey(e: KeyboardEvent, el: Element, widget: boolean, blocked: () => void, uncertain: () => void): void {
  const select = el instanceof HTMLSelectElement;
  if (!widget && !select && !el.matches('[tabindex]:not(input,textarea,button,a,[role=slider])')) return;
  let reached = false, changed = false;
  const arrive = (event: Event) => { if (event === e) reached = true; };
  const updated = () => { changed = true; };
  const observer = new MutationObserver(updated);
  if (widget) {
    // A nearby clock or counter is unrelated. Look for the widget's own
    // state, native input/change events or a focus change in the group.
    observer.observe(el, { attributes: true, attributeFilter: [
      'aria-activedescendant', 'aria-selected', 'aria-current', 'aria-checked',
      'aria-valuenow', 'aria-valuetext', 'aria-pressed', 'aria-expanded',
    ] });
  } else {
    observer.observe(el.parentElement ?? el, { subtree: true, childList: true, characterData: true,
      attributes: true, attributeFilter: ['class', 'style', 'aria-activedescendant', 'aria-selected', 'aria-current', 'hidden'] });
  }
  el.addEventListener('keydown', arrive, { capture: true, passive: true });
  el.addEventListener('change', updated, { passive: true });
  el.addEventListener('input', updated, { passive: true });
  setTimeout(() => {
    observer.disconnect();
    el.removeEventListener('keydown', arrive, true);
    el.removeEventListener('change', updated);
    el.removeEventListener('input', updated);
    if (!e.defaultPrevented || changed || !el.matches(':focus')) return;
    if (widget) uncertain();
    else if (select || !reached) blocked();
  }, 300);
}

function editing(e: Event): boolean {
  if (e instanceof InputEvent) return e.type === 'beforeinput' && !e.isComposing &&
    (e.inputType === 'insertText' || e.inputType.startsWith('delete') || e.inputType === 'insertFromPaste' ||
      e.inputType === 'insertLineBreak' || e.inputType === 'insertParagraph');
  return e instanceof KeyboardEvent && !e.ctrlKey && !e.altKey && !e.metaKey &&
    !e.repeat && !e.isComposing && (e.key.length === 1 || e.key === 'Backspace' || e.key === 'Delete');
}

/** Continue through reading columns to the local widget, if any. A region
 * name or keyboard stop does not make the entire column a widget. */
function localWidget(path: EventTarget[]): EventTarget | null {
  let edge = path.findIndex(n => n instanceof Element && n.matches('article, main, [role=main], [role=article], body'));
  while (edge > 0) {
    const child = path[--edge]!;
    if (!(child instanceof Element) ||
        child.matches('[aria-roledescription], [role]:not([role=region],[role=document],[role=group],[role=feed])') ||
        child.getBoundingClientRect().height < innerHeight * .6 || !child.querySelector('p + p')) return child;
    // A nested scroller can consume the gesture without moving the page.
    if (child.scrollHeight > child.clientHeight && /auto|scroll/.test(getComputedStyle(child).overflowY)) return child;
  }
  return null;
}

export class HiddenUnit {
  readonly extra: { el: Element }[] = [];
  readonly popup = true;
  private readonly fixes = new Fixes();
  private readonly dialogs: HTMLDialogElement[] = [];
  private readonly main: Element;
  private readonly display?: string;
  private readonly replacement: boolean;
  private readonly geometry = new Fixes();
  private readonly events = new AbortController();
  private revealed = false;

  get preservesSize(): boolean {
    return !!this.display && !this.revealed && !this.undone;
  }

  /** A fixed box takes no space in the flow. Keeping its dimensions prevents
   * sites that monitor its size from redrawing it or replacing the whole page.
   * Inert also covers descendants that explicitly opt back into visibility. */
  reveal(on: boolean): void {
    this.revealed = on;
    if (!this.preservesSize) {
      this.geometry.undo();
      return;
    }
    this.geometry.concealFixed(this.main, this.display!);
  }

  /** It passed the first layout and scroll check. */
  proven = false;
  undone = false;
  /** When the later checks are over: from then on the page is the reader's and the site's. */
  settled = false;
  private readonly born = performance.now();

  constructor(unit: PopupUnit) {
    this.main = unit.main;
    this.replacement = !!unit.replacement;
    if (this.main instanceof HTMLElement && this.main.style.display !== 'none') this.display = unit.display;
    this.reveal(false);
    listen();
    for (const x of unit.extra) this.hide(x);
    for (const d of unit.dialogs) {
      try {
        d.close();
        this.dialogs.push(d);
      } catch {
        /* already closed */
      }
    }
  }

  private hide(x: Element): boolean {
    if (x === this.main || composedContains(this.main, x) || x.hasAttribute(STATE_ATTR)) return false;
    this.extra.push({ el: x });
    x.setAttribute(STATE_ATTR, 'hide');
    // Winnow's style sheet does not reach into shadow roots, and a site's own rule may win.
    if (getComputedStyle(x).display !== 'none') this.fixes.prop(x, 'display', 'none');
    return true;
  }

  /** Check, put right, check again. Call after the pop-up itself is hidden. */
  free(scroll = true): PageCheck {
    if (this.replacement) return { ok: false, box: null, problems: [{ kind: 'replacement' }] };
    let c = checkPage({ scroll });
    for (let round = 0; round < 6 && !c.ok; round++) {
      let changed = false;
      if (!c.problems.some((p) => p.kind === 'other-popup')) for (const p of c.problems) changed = this.repair(p, c) || changed;
      if (!changed) break;
      c = checkPage({ scroll });
    }
    return c;
  }

  private repair(p: Problem, c: PageCheck): boolean {
    const f = this.fixes;
    const el = p.el;
    switch (p.kind) {
      case 'layer':
        // Never take an unoutlined layer that was not part of the unit.
        return false;
      case 'shadow': {
        const a = f.prop(el!, 'box-shadow', 'none');
        return f.prop(el!, 'outline-width', '0px') || a;
      }
      case 'inert':
        return this.release(el!, 'inert');
      case 'aria':
        return this.release(el!, 'aria-hidden');
      case 'pointer':
        if (getComputedStyle(el!).userSelect === 'none') f.prop(el!, 'user-select', 'auto');
        return f.prop(el!, 'pointer-events', 'auto');
      case 'blur':
        // An arbitrary SVG filter chain may be an intentional page design.
        return !getComputedStyle(el!).filter.includes('url(') && !p.early && f.prop(el!, 'filter', 'none');
      case 'faded':
        return !p.early && f.prop(el!, 'opacity', '1');
      case 'touch':
        return f.prop(el!, 'touch-action', 'auto');
      case 'viewport-lock':
        return this.unlockWindow();
      case 'box-lock':
        return this.unlockBox(el as HTMLElement);
      case 'fixed-wrap':
        return this.unpin(el as HTMLElement);
      case 'offset':
        return this.lift(el as HTMLElement, c.box);
      default:
        return false;
    }
  }

  /** The site marks the page, and often its header and footer too: they come back together. */
  private release(el: Element, attr: string): boolean {
    const all = [el];
    for (const s of el.parentNode?.children ?? []) {
      if (s === el || !s.hasAttribute(attr) || s === this.main || s.hasAttribute(STATE_ATTR)) continue;
      const r = s.getBoundingClientRect();
      const cs = getComputedStyle(s);
      // A closed menu or panel is meant to be out of reach.
      if (r.width * r.height < 1 || r.right <= 0 || r.left >= innerWidth || cs.visibility !== 'visible' || Number(cs.opacity) < 0.1 || /fixed|absolute/.test(cs.position)) continue;
      all.push(s);
    }
    return all.map((e) => this.fixes.attr(e, attr, null)).some(Boolean);
  }

  private unlockWindow(): boolean {
    const locked = (e: HTMLElement) => /hidden|clip/.test(getComputedStyle(e).overflowY);
    const html = document.documentElement;
    const body = document.body;
    let did = false;
    for (const e of [body, html]) if (locked(e)) did = this.fixes.prop(e, 'overflow-y', e === html ? 'auto' : 'visible') || did;
    // A lock that also pins both to the window's height leaves <body> a box of its own, which
    // the keyboard does not scroll: they grow with the page again.
    if (did) for (const e of [html, body]) if (e.clientHeight <= innerHeight + 2 && body.scrollHeight > innerHeight + 2 && getComputedStyle(body).overflowY !== 'visible') this.fixes.prop(e, 'height', 'auto');
    return did;
  }

  /** The wrapper that scrolls the page, or that was made a window-high box to stop it scrolling. */
  private unlockBox(el: HTMLElement): boolean {
    const f = this.fixes;
    const grows = () => (document.scrollingElement ?? document.documentElement).scrollHeight > innerHeight + 2;
    // Locked by the element's own inline style: take that away, as the site's Close would.
    if (/hidden|clip/.test(el.style.overflowY || el.style.overflow)) {
      for (const p of ['overflow-x', 'overflow-y', 'height', 'max-height']) f.prop(el, p, null);
      if (!/hidden|clip/.test(getComputedStyle(el).overflowY)) {
        if (!grows() && el.scrollHeight > el.clientHeight + 2) this.focusable(el);
        return true;
      }
    }
    const did = f.prop(el, 'overflow-y', 'auto');
    this.focusable(el);
    return did;
  }

  /** The keys scroll the box that has the focus; with nothing focused they would do nothing. */
  private focusable(el: HTMLElement): void {
    const a = document.activeElement;
    if (a && a !== document.body && a !== document.documentElement) return;
    if (!el.hasAttribute('tabindex')) this.fixes.attr(el, 'tabindex', '-1');
    this.fixes.prop(el, 'outline', 'none');
    el.focus({ preventScroll: true });
  }

  /** A page pinned in place (`position: fixed; top: -<scroll>px`): back in the flow, at its place. */
  private unpin(el: HTMLElement): boolean {
    const f = this.fixes;
    const top = parseFloat(getComputedStyle(el).top);
    let did = false;
    if (el.style.position === 'fixed') for (const p of ['position', 'top', 'right', 'bottom', 'left']) did = f.prop(el, p, null) || did;
    if (getComputedStyle(el).position === 'fixed') {
      did = f.prop(el, 'position', el === document.body ? 'static' : 'relative') || did;
      for (const p of ['top', 'right', 'bottom', 'left']) f.prop(el, p, 'auto');
    }
    this.unlockWindow();
    if (Number.isFinite(top) && top < 0) scrollTo({ top: -top, left: scrollX, behavior: 'instant' as ScrollBehavior });
    return did;
  }

  /** The same with a negative offset or margin instead of `fixed`. */
  private lift(el: HTMLElement, box: HTMLElement | null): boolean {
    const cs = getComputedStyle(el);
    const top = cs.position !== 'static' ? parseFloat(cs.top) || 0 : 0;
    const margin = parseFloat(cs.marginTop) || 0;
    let by = 0;
    if (top < -20 && this.fixes.prop(el, 'top', 'auto')) by -= top;
    if (margin < -20 && this.fixes.prop(el, 'margin-top', '0px')) by -= margin;
    if (by) (box ?? window).scrollBy({ top: by, behavior: 'instant' as ScrollBehavior });
    return by > 0;
  }

  /** Where the page was when it was last looked at: moved since, the reader scrolled it. */
  private at: { box: HTMLElement | null; y: number } | null = null;
  private readerScrolledAt = -Infinity;

  /** Check the layout, repair it, then look for a script that resets the scroll. */
  async prove(): Promise<PageCheck> {
    let c: PageCheck = { ok: true, problems: [], box: null };
    // Twice at most: a site that puts its lock back straight after it was lifted wins (F19).
    for (let round = 0; round < 2; round++) {
      await twoFrames();
      if (this.undone) return c;
      const y = (box: HTMLElement | null) => (box ? box.scrollTop : scrollY);
      // The reader may have scrolled away and back between checks. A
      // two-pixel probe while the page is settling can look like snap-back.
      const moved = !!this.at && (Math.abs(y(this.at.box) - this.at.y) >= 2 ||
        performance.now() - this.readerScrolledAt < 1000);
      c = this.free(!moved);
      if (!c.ok) return c;
      if (!moved) {
        const p = await proveScroll(c.box, !this.proven);
        if (this.undone) return c;
        if (p) return { ...c, ok: false, problems: [p] };
      }
      this.at = { box: c.box, y: y(c.box) };
      const after = checkPage({ scroll: false });
      if (after.ok) {
        this.proven = true;
        return c;
      }
      c = after;
    }
    return c;
  }

  /**
   * The page is looked at after two frames, after half a second and after two seconds, and, if it
   * was still loading, once more when it has loaded. `proven` is called at the first pass, `failed`
   * when it cannot be shown to work; nothing is called once the hide is undone.
   */
  async watch(on: { proven: () => void; failed: (reason?: PopupInteraction) => void; uncertain?: (reason: PopupInteraction) => void }): Promise<void> {
    this.watchInput(on.failed, on.uncertain);
    let told = false;
    const stages = [0, ...LATER_MS];
    const t0 = performance.now();
    for (let i = 0; i < stages.length; i++) {
      await sleep(Math.max(0, stages[i]! - (performance.now() - t0)));
      await inView();
      if (this.undone) return;
      let c = await this.prove();
      if (this.undone) return;
      const last = i === stages.length - 1;
      if (!c.ok && this.proven && touchedAt >= this.born && anotherOpened(c)) break;
      if (!c.ok && last && onlyEarly(c) && loading()) {
        for (let t = 0; t < 100 && !this.undone && loading(); t++) await sleep(100);
        await sleep(300);
        if (this.undone) return;
        c = await this.prove();
        if (this.undone) return;
      }
      if (!c.ok) {
        if (!last && onlyEarly(c)) continue;
        on.failed();
        return;
      }
      if (!told) {
        told = true;
        on.proven();
        if (!last) this.watchLateCover(on.failed);
      }
    }
    this.settled = true;
  }

  /** A delayed root style can put a second veil over the whole page during
   * the gap between proofs. Do not leave a success notice up until the next
   * scroll test. Once settled, the normal page guard owns these changes. */
  private watchLateCover(failed: () => void): void {
    const { signal } = this.events;
    if (signal.aborted) return;
    let frame = 0;
    const watch = new MutationObserver(() => {
      if (frame || this.settled) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (signal.aborted || this.revealed || this.settled || touchedAt >= this.born ||
            !this.main.isConnected || document.hidden) return;
        const c = checkPage({ scroll: false });
        if (c.problems.some(p => p.kind === 'pseudo' && !p.early) && !anotherOpened(c)) failed();
      });
    });
    for (const el of [document.body, document.documentElement]) {
      if (el) watch.observe(el, { attributes: true, attributeFilter: ['class', 'style'] });
    }
    const stop = () => {
      watch.disconnect();
      cancelAnimationFrame(frame);
      signal.removeEventListener('abort', stop);
    };
    signal.addEventListener('abort', stop, { once: true });
    setTimeout(stop, LATER_MS.at(-1));
  }

  /**
   * The page changed later. A lock or layer put back is taken away again; a pop-up or a menu the
   * site opens now, or something the reader just did, is left alone. False: it no longer works.
   */
  recheck(): boolean {
    if (this.undone || !this.settled) return true;
    if (performance.now() - touchedAt < 3000) return true;
    let c = checkPage({ scroll: false });
    if (c.ok || anotherOpened(c)) return true;
    c = this.free(false);
    return c.ok || performance.now() - this.born > 10_000;
  }

  /** Only a real interaction can show that a page script intercepts navigation.
   * Observe the result without cancelling anything or sending test input. */
  watchInput(failed: (reason?: PopupInteraction) => void, uncertain?: (reason: PopupInteraction) => void): void {
    const signal = this.events.signal;
    const active = () => !signal.aborted && !this.revealed && this.main.isConnected && this.main.getAttribute(STATE_ATTR) === 'hide';
    const pending = new Map<string, number>();
    let focusChange = 0;
    let focused: { el: Element; input: number; at: number } | undefined;
    let lostField: Element | undefined;
    // No field values or characters. Count consecutive blocked editing
    // attempts in the same field, reset on actual input or focus.
    let edits = 0;
    let blockedAt = -Infinity;
    let pressed: Element | null = null;
    let press: ReturnType<typeof pendingOutput> = null;
    let forward: Element[] = [], lastDirection = false;
    const observe = (e: Event) => {
      if (!e.isTrusted || !active() || !(e.target instanceof Element)) return;
      const host = e.target;
      const own = inOwnUi(host);
      // After a keyboard pick, the first Tab starts on Winnow's Undo. A
      // document-level trap can prevent even that step into the page.
      if (own && !(e instanceof KeyboardEvent && e.key === 'Tab' && host.hasAttribute('data-winnow-toast'))) return;
      // Open components retarget an event to the host, even while the field
      // inside has focus. Keep Winnow's own shadow UI out of these checks.
      const path = e.composedPath();
      const el = path[0] instanceof Element && !own ? path[0] : host;
      // Undo itself is rendered in a manual popover. Exempt only the
      // site's widgets, or the first Tab check above is unreachable.
      if (!own && path.some(n => n instanceof Element && n.matches('dialog[open], [role=dialog], [aria-modal=true], [popover]'))) return;
      const editor = el instanceof HTMLElement && el.isContentEditable;
      const sensitive = el instanceof HTMLInputElement && el.type === 'password';
      if (sensitive && e instanceof KeyboardEvent) return;
      const widget = e instanceof KeyboardEvent && !e.isComposing && adjustsWidget(e, el);
      // Application widgets own their shortcuts. Monitor ordinary text
      // edits inside them while leaving navigation and focus to the app.
      if (!own && path.some(n => n instanceof Element && n.matches('[role=application]'))) {
        if (e.type === 'focusin') {
          edits++;
          blockedAt = -Infinity;
        }
        const action = el.closest('button, [role=button], input:is([type=button],[type=submit]), a[href], summary');
        const clicking = action && (e.type === 'click' || e.type === 'pointerdown' ||
          (e instanceof KeyboardEvent && (e.key === 'Enter' || e.key === ' ')));
        const adjusting = widget || (e instanceof KeyboardEvent && e.key.startsWith('Arrow') && el instanceof HTMLSelectElement);
        if (!clicking && !adjusting && !((textField(el) || editor || sensitive) &&
            (e.type === 'input' || editing(e) || (e instanceof KeyboardEvent && e.key === 'Enter')))) return;
      }
      if (lostField && e instanceof KeyboardEvent && !e.repeat && e.key !== 'Shift') {
        const lost = lostField;
        lostField = undefined;
        if (el === document.body && editing(e) && lost.isConnected && lost.getClientRects().length) {
          failed('edit');
          return;
        }
      }
      if (e instanceof KeyboardEvent && !e.repeat) {
        press = e.key === 'Enter' || e.key === ' ' ? pendingOutput(el) : null;
      }
      if (e instanceof PointerEvent && (e.type === 'pointerdown' || e.type === 'pointerup')) {
        if (!e.isPrimary || e.button !== 0) return;
        // Disabled controls can still receive pointer events, but no click.
        const action = blockedAction(el);
        if (e.type === 'pointerdown') {
          pressed = action;
          press = pendingOutput(el);
        } else {
          if (action && pressed === action) setTimeout(() => {
            if (active() && action.isConnected && action.matches(':disabled') && action.getClientRects().length) failed();
          }, 0);
          pressed = null;
        }
        return;
      }
      if (e.type === 'input') {
        edits++;
        blockedAt = -Infinity;
        return;
      }
      // An expanded chooser can legitimately consume Enter. A collapsed
      // search field inside a form still has implicit submission.
      const submit = e instanceof KeyboardEvent && e.key === 'Enter' && !e.isComposing && !e.repeat &&
        !e.altKey && !e.metaKey && !e.ctrlKey && el instanceof HTMLInputElement && textField(el) && el.form &&
        !el.matches('[aria-expanded=true], [role=combobox]:not([aria-expanded=false])');
      if (e.type === 'click' || submit) {
        watchActivation(e, el, signal, () => { if (active()) failed('activation'); },
          () => { if (active()) uncertain?.('activation'); }, press);
        press = null;
        return;
      }
      if (e.type === 'focusout') {
        // A timer can blur the field after an initially successful focus.
        // A new click, key or ordinary transfer of focus cancels this check.
        if (focused?.el !== el || focused.input !== touchedAt) return;
        const next = (e as FocusEvent).relatedTarget;
        if (performance.now() - focused.at > 1000) {
          // An idle blur can be legitimate. Confirm the loss if typing
          // subsequently goes to the body without another user action.
          if (!next && (textField(el) || editor) && document.hasFocus()) lostField = el;
          return;
        }
        if (next) {
          if (textField(el) && next instanceof Element && next.matches('a[href], button, [role=button]') &&
              !next.closest('dialog, [role=dialog], [popover], [role=listbox], [role=menu], [role=option]')) {
            setTimeout(() => {
              // More letters may have arrived at the new control. Check
              // where focus landed, even if the user is still typing.
              if (active() && document.hasFocus() && document.activeElement === next &&
                  el.isConnected && el.getClientRects().length) failed();
            }, 0);
          }
          return;
        }
        const turn = focused;
        setTimeout(() => {
          if (focused === turn && active() && document.hasFocus() &&
              document.activeElement === document.body && el.isConnected && el.getClientRects().length) failed();
        }, 0);
        return;
      }
      if (e.type === 'focusin') {
        lostField = undefined;
        edits++;
        blockedAt = -Infinity;
        // A site can let one navigation link take focus but immediately blur
        // every other control, sometimes on a short timer.
        const turn = ++focusChange;
        const touched = touchedAt;
        focused = { el, input: touched, at: performance.now() };
        if (!el.matches('a[href], input, button, select, textarea') || performance.now() - touched > 150) return;
        setTimeout(() => {
          if (turn !== focusChange || touched !== touchedAt || !active() || !el.isConnected || !document.hasFocus()) return;
          if (document.activeElement === document.body && el.getClientRects().length) failed();
        }, 70);
        return;
      }
      // In password fields observe only cancellation of the edit itself,
      // without examining the key or the contents of the field or event.
      const lineBreak = (el instanceof HTMLTextAreaElement || editor) && e instanceof KeyboardEvent &&
        e.key === 'Enter' && !e.repeat && !e.isComposing && !e.ctrlKey && !e.altKey && !e.metaKey;
      if (lineBreak || ((textField(el) || editor || (sensitive && e.type === 'beforeinput')) && editing(e))) {
        // Typing in the same field is not a request to move focus. A timer
        // can blur it between edits. A site can cancel either the key or the
        // subsequent edit, while a successful input always clears the check.
        const at = performance.now(), turn = edits;
        // An expanded chooser may consume typing to navigate suggestions.
        // Observe the active option, without reading the edit or option text.
        const option = el.getAttribute('aria-activedescendant');
        // A field can replace the insertion itself, with no input event.
        // Check whether the caret moved without looking at any text.
        const caret = textField(el) ? el.selectionStart : null;
        // Custom editors can apply a change themselves after cancelling
        // beforeinput. Count the DOM change, never the text.
        const changes = editor ? new MutationObserver(() => { edits++; blockedAt = -Infinity; }) : null;
        changes?.observe(el, { subtree: true, childList: true, characterData: true });
        if (focused?.el === el) {
          focused.input = touchedAt;
          focused.at = at;
        }
        setTimeout(() => {
          changes?.disconnect();
          if (edits !== turn || !active() || !el.matches(':focus') ||
              (!e.defaultPrevented && !(textField(el) && el.readOnly))) return;
          if ((caret !== null && textField(el) && el.selectionStart !== caret) ||
              el.getAttribute('aria-activedescendant') !== option) {
            blockedAt = -Infinity;
            return;
          }
          if (at - blockedAt < 1400) {
            failed('edit');
            return;
          }
          // Some forms need only one character. Offer recovery after the
          // first missed edit, without moving focus or replaying the edit.
          blockedAt = at;
          setTimeout(() => {
            if (active() && turn === edits && blockedAt === at && el.matches(':focus') &&
                (caret === null || (textField(el) && el.selectionStart === caret))) uncertain?.('edit');
          }, 450);
        }, 0);
        return;
      }
      if (e.type === 'beforeinput' || editor) return;
      const before = document.activeElement;
      if (e instanceof KeyboardEvent) {
        if (e.ctrlKey || e.altKey || e.metaKey || e.repeat) return;
        if (widget || e.key.startsWith('Arrow')) watchControlKey(e, el, widget, () => { if (active()) failed('activation'); },
          () => { if (active()) uncertain?.('activation'); });
        if (e.key === 'Tab') {
          // Check every step. Focus can return to exactly the same link even
          // when the site did not cancel Tab, leaving every other link unreachable.
          if (lastDirection !== e.shiftKey) forward = [];
          lastDirection = e.shiftKey;
          const turn = focusChange;
          const keyAt = touchedAt;
          setTimeout(() => {
            if (!active() || !document.hasFocus() || touchedAt !== keyAt) return;
            const after = document.activeElement;
            if (after && after !== document.body && !inOwnUi(after)) {
              // A site trap may wrap through several working links before
              // redirecting away from the main content on every circuit.
              const redirect = focusChange > turn + 1 || e.defaultPrevented;
              if (!redirect && before && skippedField(before, after, e.shiftKey)) {
                failed();
                return;
              }
              if (redirect && forward.includes(after) && after !== before &&
                  !after.closest('[role=tablist], [role=menu], [role=grid]')) {
                failed();
                return;
              }
              forward = [...forward.slice(-11), after];
            } else forward = [];
            if (after !== before) return;
            if (e.defaultPrevented || (turn !== focusChange && el.matches('a[href], input, button, select, textarea'))) failed();
          }, 0);
          return;
        }
        if (!['PageDown', 'PageUp', 'ArrowDown', 'ArrowUp', 'Home', 'End', ' '].includes(e.key)) return;
        if (el !== document.body && el !== document.documentElement && !el.matches('a[href]')) return;
      } else if (e instanceof WheelEvent && (e.ctrlKey || !e.deltaY)) return;
      if (el.closest('canvas, iframe, video, [role=slider]')) return;
      const direction = e instanceof WheelEvent ? Math.sign(e.deltaY) :
        e instanceof KeyboardEvent ? (['PageUp', 'ArrowUp', 'Home'].includes(e.key) ||
          (e.key === ' ' && e.shiftKey) ? -1 : 1) : 0;
      this.readerScrolledAt = performance.now();
      if (pending.has(e.type)) {
        // A deliberate reversal can also take us straight back to the
        // starting point. Neither event alone establishes a blocked page.
        if (pending.get(e.type) !== direction) pending.set(e.type, 0);
        return;
      }
      const box = this.at?.box;
      const y = () => box ? box.scrollTop : scrollY;
      const start = y();
      // A local widget such as a map may consume its own wheel events. See
      // whether cancellation happens inside the article or on the page shell.
      const content = localWidget(path);
      const surface = box ?? document;
      let scrolled = false;
      const moved = () => { scrolled = true; };
      surface.addEventListener('scroll', moved, { passive: true });
      let cancelledBefore = false;
      let local = false;
      const entering = (event: Event) => { if (event === e) cancelledBefore = event.defaultPrevented; };
      const leaving = (event: Event) => { if (event === e) local = !cancelledBefore && event.defaultPrevented; };
      content?.addEventListener(e.type, entering, { capture: true, passive: true });
      content?.addEventListener(e.type, leaving, { passive: true });
      pending.set(e.type, direction);
      setTimeout(() => {
        content?.removeEventListener(e.type, entering, true);
        content?.removeEventListener(e.type, leaving);
        const reversed = pending.get(e.type) !== direction;
        pending.delete(e.type);
        surface.removeEventListener('scroll', moved);
        if (!active() || reversed || local || document.activeElement !== before || Math.abs(y() - start) > 3) return;
        // A delayed handler may reset the scroll without cancelling any
        // event. Require actual movement and room in the requested direction.
        if (!e.defaultPrevented) {
          if (!scrolled || !direction || (e instanceof WheelEvent && Math.abs(e.deltaY) < 20)) return;
          const root = box ?? document.scrollingElement ?? document.documentElement;
          if (direction > 0 ? root.scrollHeight - (box?.clientHeight ?? innerHeight) - start < 20 : start < 20) return;
        }
        if ((box ?? document.scrollingElement ?? document.documentElement).scrollHeight > (box?.clientHeight ?? innerHeight) + 2) failed();
      }, e instanceof KeyboardEvent ? 330 : 200);
    };
    addEventListener('pointerdown', () => { forward = []; lostField = undefined; }, { capture: true, passive: true, signal });
    for (const type of ['pointerdown', 'pointerup', 'click', 'keydown', 'beforeinput', 'input', 'focusin', 'focusout', 'wheel', 'touchmove']) addEventListener(type, observe, { capture: true, passive: true, signal });
  }

  stopInputCheck(): void {
    this.events.abort();
  }

  undo(): void {
    if (this.undone) return;
    this.undone = true;
    this.stopInputCheck();
    this.geometry.undo();
    for (const { el } of this.extra) el.removeAttribute(STATE_ATTR);
    this.fixes.undo();
    for (const d of this.dialogs) {
      try {
        if (!d.open && d.isConnected) d.showModal();
      } catch {
        /* the page removed or changed it */
      }
    }
  }
}

/** Every problem is one that may pass by itself: the page is still arriving or fading in. */
export const onlyEarly = (c: PageCheck): boolean => !c.ok && c.problems.every((p) => p.early || ((p.kind === 'covered' || p.kind === 'no-content') && document.readyState !== 'complete'));

/** What stands in the way now is another pop-up of the site's, or a menu or viewer it opened. */
export function anotherOpened(c: PageCheck): boolean {
  if (c.problems.some((p) => p.kind === 'other-popup' || p.kind === 'modal')) return true;
  // A side menu over its own dimmer: something floating with words on it, not over the middle.
  const layers = c.problems.filter((p) => p.kind === 'layer').map((p) => p.el!);
  return layers.some((l) => {
    if (!isPureLayer(l)) return true;
    for (let a: Element | null = l; a; a = composedParent(a)) {
      for (const s of a.parentNode?.children ?? []) {
        if (s === a || windowSized(s) || !/fixed|absolute/.test(getComputedStyle(s).position) || s.tagName === 'WINNOW-OVERLAY') continue;
        const r = s.getBoundingClientRect();
        const x = Math.max(0, Math.min(innerWidth, r.right)) - Math.max(0, r.left);
        const y = Math.max(0, Math.min(innerHeight, r.bottom)) - Math.max(0, r.top);
        if (x > 60 && y > innerHeight * 0.4 && (s.textContent ?? '').trim().length > 8) return true;
      }
    }
    return false;
  });
}
