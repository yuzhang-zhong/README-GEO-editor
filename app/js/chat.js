// A side panel for talking about the whole README. Each answer can carry edits;
// each edit shows as a small before/after and is applied only when you say so.
import { diffWords } from './core/diff.js';

const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

/**
 * hooks: doc() -> current text, engine() -> engine, engineName(e), apply({ start, end, expected, replacement, note }),
 *        show(start, end) to scroll the README to a passage and mark it, unshow(), settings() to open Settings.
 */
export function createChat(panel, hooks) {
  const log = panel.querySelector('.chat-log');
  const form = panel.querySelector('.chat-form');
  const input = form.querySelector('textarea');
  const send = form.querySelector('button[type="submit"]');
  const history = [];
  let pending = null;

  const grow = () => { input.style.height = 'auto'; input.style.height = `${Math.min(input.scrollHeight + 2, 200)}px`; };
  input.addEventListener('input', grow);
  input.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); }
  });
  form.addEventListener('submit', (e) => { e.preventDefault(); if (pending) pending.abort(); else ask(); });

  function scroll() { log.scrollTop = log.scrollHeight; }

  async function ask() {
    const message = input.value.trim();
    if (!message) return;
    const engine = hooks.engine();
    log.append(el('div', { className: 'msg me' }, message));
    input.value = ''; grow();
    const wait = el('div', { className: 'msg wait' },
      el('p', { textContent: `${engine.label}${engine.where === 'GitHub Actions' ? ' on GitHub Actions' : ''}…` }),
      el('div', { className: 'progress' }, el('span')));
    log.append(wait); scroll();
    pending = new AbortController();
    send.textContent = 'Stop';
    const request = { mode: 'chat', document: hooks.doc(), original: hooks.original?.(), message, history: history.slice(-8) };
    try {
      const result = await engine.ask(request, { signal: pending.signal });
      wait.remove();
      history.push({ role: 'user', text: message }, { role: 'assistant', text: result.reply || `Proposed ${result.edits?.length || 0} edits.` });
      answer(result, message);
    } catch (err) {
      wait.remove();
      if (err.name === 'AbortError') log.append(el('div', { className: 'msg note' }, 'Stopped.'));
      else {
        const box = el('div', { className: 'msg error' }, err.message);
        if (err.settings) box.append(' ', el('button', { className: 'link', textContent: 'Choose another in Settings', onclick: () => hooks.settings() }), '.');
        log.append(box);
      }
      // Leave the message in the box so it can be sent again.
      if (!input.value) { input.value = message; grow(); }
    } finally {
      pending = null;
      send.textContent = 'Send';
      scroll();
    }
  }

  function answer({ reply, edits = [] }, message) {
    const msg = el('div', { className: 'msg them' });
    if (reply) msg.append(el('p', { className: 'reply', textContent: reply }));
    const cards = edits.map((edit) => card(edit, message));
    msg.append(...cards.map((c) => c.el));
    const usable = cards.filter((c) => c.usable);
    if (usable.length > 1) {
      const all = el('button', { className: 'link all', textContent: `Apply all ${usable.length}` });
      all.addEventListener('click', async () => {
        all.disabled = true;
        for (const c of usable) if (!c.done) { if (!(await c.apply())) break; }
        all.remove();
      });
      msg.append(el('div', { className: 'actions' }, all));
    }
    log.append(msg);
    // A long before/after (a whole section put back) folds to a few lines until asked for.
    requestAnimationFrame(() => {
      for (const p of msg.querySelectorAll('.edit .preview')) {
        if (p.scrollHeight < 200) continue;
        p.classList.add('clamp');
        const more = el('button', { className: 'link more', type: 'button', textContent: 'Show all' });
        more.addEventListener('click', () => { const open = p.classList.toggle('clamp'); more.textContent = open ? 'Show all' : 'Show less'; });
        p.after(more);
      }
      scroll();
    });
  }

  /** Where an edit's passage is in the README now, or why it cannot be applied. */
  function locate(find) {
    const text = hooks.doc();
    const at = text.indexOf(find);
    if (at < 0) return { problem: 'This passage is no longer in the README.' };
    if (text.indexOf(find, at + 1) >= 0) return { problem: 'This passage appears more than once, so it is not clear which one to change.' };
    return { start: at, end: at + find.length };
  }

  function card({ find, replace }, message) {
    const preview = el('p', { className: 'preview' });
    for (const seg of diffWords(find, replace).inline) {
      preview.append(el(seg.mark === 'del' ? 'del' : seg.mark === 'ins' ? 'ins' : 'span', { textContent: seg.text }));
    }
    const box = el('div', { className: 'edit' }, preview);
    const first = locate(find);
    const c = { el: box, usable: !first.problem, done: false };
    if (first.problem) { box.append(el('p', { className: 'problem', textContent: first.problem })); box.classList.add('stale'); return c; }

    const applyBtn = el('button', { className: 'primary', textContent: 'Apply' });
    const showBtn = el('button', { className: 'link', textContent: 'Show in README' });
    const skipBtn = el('button', { className: 'link', textContent: 'Skip' });
    const actions = el('div', { className: 'actions' }, applyBtn, showBtn, skipBtn);
    box.append(actions);

    const mark = () => { const at = locate(find); if (!at.problem) hooks.show(at.start, at.end, false); };
    box.addEventListener('mouseenter', mark);
    box.addEventListener('mouseleave', () => hooks.unshow());
    showBtn.addEventListener('click', () => { const at = locate(find); if (!at.problem) hooks.show(at.start, at.end, true); });
    skipBtn.addEventListener('click', () => { c.done = true; c.usable = false; finish('Skipped'); });

    function finish(label, failed = false) {
      actions.replaceChildren(el('span', { className: failed ? 'problem' : 'state', textContent: label }));
      box.classList.toggle('done', !failed);
      hooks.unshow();
    }

    c.apply = async () => {
      const at = locate(find);
      if (at.problem) { finish(at.problem, true); c.usable = false; return false; }
      applyBtn.disabled = true; applyBtn.textContent = 'Applying…';
      try {
        await hooks.apply({ start: at.start, end: at.end, expected: find, replacement: replace, note: `Chat: ${message}` });
        c.done = true;
        finish('Applied');
        return true;
      } catch (err) {
        applyBtn.disabled = false; applyBtn.textContent = 'Apply';
        box.querySelector('.problem')?.remove();
        box.insertBefore(el('p', { className: 'problem', textContent: err.message }), actions);
        return false;
      }
    };
    applyBtn.addEventListener('click', () => c.apply());
    return c;
  }

  return {
    setEngine() {},
    focus() { input.focus({ preventScroll: true }); },
  };
}
