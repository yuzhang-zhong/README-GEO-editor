// Settings: who writes suggestions. One quiet panel under the bar, opened from "Ask …".
// It lists what this computer has (through the bridge), what GitHub Actions can run,
// and the demo, and says plainly what is missing and how to add it.
import { BRIDGE, BRIDGE_COMMAND, modelFor } from './engines.js';

const ACTIONS_HELP = 'https://github.com/yuzhang-zhong/README-GEO-editor#run-suggestions-on-github-actions';
const LOCAL_HELP = 'https://github.com/yuzhang-zhong/README-GEO-editor#run-suggestions-on-your-computer';

const h = (tag, props = {}, ...kids) => {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false));
  return el;
};

/**
 * Draw the panel.
 * @param {HTMLElement} panel
 * @param {{ engines, bridge, source, current, onPick(id), onRecheck(address) }} o
 */
export function renderSettings(panel, { engines, bridge, source, current, onPick, onRecheck }) {
  const byId = new Map(engines.map((e) => [e.id, e]));
  const row = (id, label, status, extra) => {
    const usable = byId.has(id);
    const input = h('input', { type: 'radio', name: 'engine', value: id, checked: id === current, disabled: !usable });
    input.addEventListener('change', () => onPick(id));
    return h('label', { className: `opt${usable ? '' : ' off'}` }, input, h('span', { className: 'name', textContent: label }), status && h('span', { className: 'state', textContent: status }), extra);
  };

  // On this computer.
  const local = h('section', { className: 'group' });
  const head = h('h3', {}, 'On this computer', h('span', { className: `dot ${bridge.connected ? 'on' : ''}`, textContent: bridge.connected ? 'Connected' : 'Not connected' }));
  local.append(head);
  if (bridge.connected) {
    const known = bridge.backends.filter((b) => b.id !== 'command' || b.available);
    for (const b of known) {
      const id = `bridge:${b.id}`;
      local.append(row(id, b.label, b.available ? '' : 'not installed', !b.available && b.install ? h('code', { className: 'install', textContent: b.install }) : null));
      if (id === current && b.model) local.append(modelField(id, b.defaultModel));
    }
    if (!bridge.served) local.append(h('p', { className: 'hint' }, `Bridge at ${bridge.base}. Each CLI uses the account it is signed in to.`));
  } else {
    local.append(
      h('p', { className: 'hint' }, 'Use Claude Code, Codex or Copilot installed on your computer. Run this in a terminal and keep it open:'),
      copyable(BRIDGE_COMMAND),
      addressField(bridge.base, onRecheck),
      h('p', { className: 'hint' }, 'Chrome and Edge may ask to allow this site to reach your local network; allow it. ', h('a', { href: LOCAL_HELP, target: '_blank', rel: 'noopener', textContent: 'More' })),
    );
  }

  // On GitHub Actions.
  const actions = engines.filter((e) => e.where === 'GitHub Actions');
  const gh = actions.length ? h('section', { className: 'group' },
    h('h3', {}, 'On GitHub Actions'),
    actions.map((e) => row(e.id, e.label)),
    h('p', { className: 'hint' }, `Runs in ${source.repo}. Needs the token's Actions permission set to read and write, the workflow file, and the CLI's secret. `, h('a', { href: ACTIONS_HELP, target: '_blank', rel: 'noopener', textContent: 'Set it up' })),
  ) : null;

  const demo = h('section', { className: 'group' }, h('h3', {}, 'Without AI'), row('demo', 'Demo', 'removes filler words only'));

  panel.replaceChildren(...[h('h2', { textContent: 'Who writes suggestions' }), local, gh, demo].filter(Boolean));
}

function modelField(id, fallback) {
  const input = h('input', { type: 'text', value: modelFor(id), placeholder: fallback || 'CLI default', spellcheck: false, autocomplete: 'off' });
  input.addEventListener('change', () => {
    const v = input.value.trim();
    if (v) localStorage.setItem(`rge.model.${id}`, v); else localStorage.removeItem(`rge.model.${id}`);
  });
  return h('label', { className: 'field' }, h('span', { textContent: 'Model' }), input);
}

function addressField(base, onRecheck) {
  const input = h('input', { type: 'text', value: base, spellcheck: false, autocomplete: 'off', placeholder: BRIDGE });
  const go = h('button', { type: 'button', className: 'link', textContent: 'Check again' });
  const check = () => {
    const v = input.value.trim().replace(/\/+$/, '') || BRIDGE;
    if (v === BRIDGE) localStorage.removeItem('rge.bridge'); else localStorage.setItem('rge.bridge', v);
    go.textContent = 'Checking…';
    onRecheck();
  };
  go.addEventListener('click', check);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); check(); } });
  return h('label', { className: 'field' }, h('span', { textContent: 'Address' }), input, go);
}

function copyable(text) {
  const btn = h('button', { type: 'button', className: 'link', textContent: 'Copy' });
  btn.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(text); btn.textContent = 'Copied'; } catch { btn.textContent = 'Select and copy'; }
    setTimeout(() => { btn.textContent = 'Copy'; }, 1600);
  });
  return h('div', { className: 'cmd' }, h('code', { textContent: text }), btn);
}
