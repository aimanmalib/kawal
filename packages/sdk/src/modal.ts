// Built-in preview dialog for wrapProvider. It lives in a shadow root so the dApp's CSS cannot
// change it and it cannot change the dApp. Every value is set as text (never HTML): token symbols and
// revert reasons come from contracts anyone can deploy. Colours are CSS variables the host page may
// override (`--kawal-bg`, `--kawal-accent`…). No blur, no animation.
import { translator } from './i18n/index.js';
import { summarize } from './summary.js';
import type { Preview } from './types.js';

const ICON = { info: 'i', caution: '!', danger: '×' } as const;

const STYLE = `
:host { all: initial; }
.backdrop { position: fixed; inset: 0; z-index: 2147483646; display: grid; place-items: end center; padding: 12px;
  background: rgb(0 0 0 / 0.6); font: 15px/1.45 system-ui, sans-serif; }
@media (min-width: 560px) { .backdrop { place-items: center; } }
.box { box-sizing: border-box; width: 100%; max-width: 440px; max-height: calc(100dvh - 24px); overflow: auto;
  overflow-wrap: anywhere; background: var(--kawal-bg, #161a19); color: var(--kawal-text, #e8ecea);
  border: 1px solid var(--kawal-line, #3b4442); border-radius: 12px; padding: 18px; }
h2 { margin: 0 0 6px; font-size: 18px; }
h3 { margin: 14px 0 6px; font-size: 13px; color: var(--kawal-text-2, #a9b2ae); font-weight: 600; }
p { margin: 0; }
ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
.fail { color: var(--kawal-danger, #ff7d6e); }
.muted { color: var(--kawal-text-2, #a9b2ae); font-size: 13px; }
.amount { font-family: ui-monospace, monospace; }
.in { color: var(--kawal-ok, #7fdca4); } .out { color: var(--kawal-text, #e8ecea); }
.warn { border-left: 3px solid currentColor; padding: 4px 0 4px 10px; }
.info { color: var(--kawal-info, #8ec9ff); } .caution { color: var(--kawal-caution, #f5c453); } .danger { color: var(--kawal-danger, #ff7d6e); }
.warn .detail { color: var(--kawal-text-2, #a9b2ae); font-size: 13px; }
.icon { display: inline-grid; place-items: center; width: 1.2em; height: 1.2em; margin-right: 6px; border-radius: 50%;
  border: 1.5px solid currentColor; font-size: 0.8em; font-weight: 700; }
.actions { display: flex; flex-wrap: wrap; gap: 8px; justify-content: flex-end; margin-top: 18px; }
button { flex: 1 1 10em; font: inherit; min-height: 44px; padding: 0 16px; border-radius: 8px; cursor: pointer;
  border: 1px solid var(--kawal-line, #3b4442); background: transparent; color: var(--kawal-text, #e8ecea); }
button.primary { background: var(--kawal-accent, #c4ef6a); color: var(--kawal-accent-ink, #15200a); border-color: transparent; font-weight: 600; }
button:focus-visible { outline: 2px solid var(--kawal-accent, #c4ef6a); outline-offset: 2px; }
.notice { position: fixed; z-index: 2147483646; left: 12px; right: 12px; bottom: 12px; max-width: 440px; margin: 0 auto;
  box-sizing: border-box; padding: 12px 14px; border-radius: 10px; font: 14px/1.4 system-ui, sans-serif;
  background: var(--kawal-bg, #161a19); color: var(--kawal-caution, #f5c453); border: 1px solid currentColor; }
`;

function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** True when the document can give a shadow root a constructed stylesheet (Chrome 73+, Safari 16.4+, Firefox 101+). */
function canAdopt(doc: Document, root: ShadowRoot): boolean {
  const Sheet = doc.defaultView?.CSSStyleSheet;
  return 'adoptedStyleSheets' in root && typeof Sheet === 'function' && typeof Sheet.prototype.replaceSync === 'function';
}

function mount(doc: Document): { host: HTMLElement; root: ShadowRoot } {
  const host = doc.createElement('kawal-preview');
  const root = host.attachShadow({ mode: 'open' });
  // A constructed stylesheet is not an inline <style>, so a page whose Content-Security-Policy has no 'unsafe-inline'
  // for styles (Kawal's own site, many dApps) still styles the dialog. Older engines get the <style> element.
  if (canAdopt(doc, root)) {
    const sheet = new doc.defaultView!.CSSStyleSheet();
    sheet.replaceSync(STYLE);
    root.adoptedStyleSheets = [sheet];
  } else {
    root.append(el(doc, 'style', undefined, STYLE));
  }
  doc.body.append(host);
  return { host, root };
}

/** Shows the preview and resolves true for "Continue", false for "Cancel" or Escape. */
export function showPreviewModal(preview: Preview, lang?: string, doc: Document = document): Promise<boolean> {
  const t = translator(lang);
  const s = summarize(preview, t);
  const { host, root } = mount(doc);
  const backdrop = el(doc, 'div', 'backdrop');
  const box = el(doc, 'div', 'box');
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-labelledby', 'kawal-title');
  const title = el(doc, 'h2', undefined, t('title'));
  title.id = 'kawal-title';
  box.append(title, el(doc, 'p', s.failed ? 'fail' : undefined, s.headline));
  if (s.limited) box.append(el(doc, 'p', 'muted', t('limited')));

  box.append(el(doc, 'h3', undefined, t('changes')));
  const changes = el(doc, 'ul');
  for (const c of s.changes) changes.append(el(doc, 'li', c.amount ? `amount ${c.tone}` : c.tone, c.text));
  box.append(s.changes.length ? changes : el(doc, 'p', 'muted', t('noChanges')));

  if (s.warnings.length) {
    box.append(el(doc, 'h3', undefined, t('warnings')));
    const list = el(doc, 'ul');
    for (const w of s.warnings) {
      const li = el(doc, 'li', `warn ${w.level}`);
      const head = el(doc, 'p');
      const icon = el(doc, 'span', 'icon', ICON[w.level]);
      icon.setAttribute('aria-hidden', 'true');
      head.append(icon, el(doc, 'strong', undefined, `${w.label}: `), doc.createTextNode(w.title));
      li.append(head, el(doc, 'p', 'detail', w.detail));
      list.append(li);
    }
    box.append(list);
  }

  const cancel = el(doc, 'button', undefined, t('cancel'));
  const proceed = el(doc, 'button', 'primary', t('continue'));
  cancel.type = proceed.type = 'button';
  const actions = el(doc, 'div', 'actions');
  actions.append(cancel, proceed);
  box.append(actions, el(doc, 'p', 'muted', t('poweredBy')));
  backdrop.append(box);
  root.append(backdrop);
  // A failing or dangerous transaction starts on Cancel so Enter does not sign it by habit.
  (s.failed || s.warnings.some((w) => w.level === 'danger') ? cancel : proceed).focus();

  return new Promise((resolve) => {
    const done = (ok: boolean) => {
      host.remove();
      resolve(ok);
    };
    cancel.addEventListener('click', () => done(false));
    proceed.addEventListener('click', () => done(true));
    backdrop.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') done(false);
    });
  });
}

/** Non-blocking notice ("preview unavailable") that removes itself after `ms`. */
export function showNotice(text: string, ms = 6000, doc: Document = document): void {
  const { host, root } = mount(doc);
  const box = el(doc, 'div', 'notice', text);
  box.setAttribute('role', 'status');
  root.append(box);
  setTimeout(() => host.remove(), ms);
}
