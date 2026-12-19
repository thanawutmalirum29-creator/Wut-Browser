'use strict';
const sessions = document.getElementById('sessions');
const status = document.getElementById('status');
let busy = false;

function say(text, error = false) {
  status.textContent = text;
  status.dataset.error = String(error);
}
async function request(message) {
  const response = await browser.runtime.sendMessage(message);
  if (!response?.ok) throw new Error(response?.error || 'Firefox did not complete this action.');
  return response.value;
}
function element(tag, text, className) {
  const result = document.createElement(tag);
  if (text !== undefined) result.textContent = text;
  if (className) result.className = className;
  return result;
}
function actionButton(label, action, row, extra = () => ({})) {
  const button = element('button', label, 'secondary');
  button.type = 'button';
  button.dataset.action = action;
  button.disabled = !row.available;
  button.addEventListener('click', () => run(async () => {
    await request({action, recordId: row.recordId, ...extra()});
    await render();
    say(action === 'close' ? 'Tabs closed. The container and its website data are retained.' : 'Session updated.');
  }));
  return button;
}
async function render() {
  const state = await request({action: 'snapshot'});
  const count = state.sessions.filter(row => row.available).length;
  document.getElementById('boundary').textContent = 'Firefox Containers · ' + count + ' profiles / โปรไฟล์';
  sessions.replaceChildren();
  if (!state.sessions.length) sessions.append(element('p', 'Your new sessions will appear here.'));
  for (const row of state.sessions) {
    const card = element('article', undefined, 'session');
    card.dataset.recordId = row.recordId;
    card.dataset.cookieStoreId = row.cookieStoreId;
    card.append(element('h3', row.name), element('p', row.url, 'session-address'),
      element('p', row.available ? `${row.openTabs} open tab${row.openTabs === 1 ? '' : 's'} · Container retained` :
        'Container unavailable. Check Firefox Containers settings; this record is retained.', 'session-state'));
    const actions = element('div', undefined, 'actions');
    actions.append(actionButton('Reopen', 'reopen', row), actionButton('Open shared tab', 'openShared', row),
      actionButton('Close tabs', 'close', row));
    const rename = element('label', 'Session name', 'rename');
    const input = element('input');
    input.value = row.name;
    input.maxLength = 80;
    input.setAttribute('aria-label', `Rename ${row.name}`);
    input.disabled = !row.available;
    rename.append(input);
    actions.append(rename, actionButton('Rename', 'rename', row, () => ({name: input.value})));
    card.append(actions);
    sessions.append(card);
  }
  document.documentElement.dataset.ready = 'true';
  return state;
}
async function run(operation) {
  if (busy) return;
  busy = true;
  document.documentElement.dataset.busy = 'true';
  try { await operation(); }
  catch (error) { say(error.message || String(error), true); }
  finally { busy = false; document.documentElement.dataset.busy = 'false'; }
}
document.getElementById('create-form').addEventListener('submit', event => {
  event.preventDefault();
  run(async () => {
    await request({action: 'create', name: document.getElementById('session-name').value,
      url: document.getElementById('session-url').value});
    await render();
    say('Opened an independent Firefox container.');
  });
});
const last = document.getElementById('boundary-result');
const checkKey = 'wut-container-binding-check-v1';
try { last.textContent = localStorage.getItem(checkKey) || 'Not Verified'; } catch (_) {}
document.getElementById('check-boundary').addEventListener('click', () => run(async () => {
  let result = 'Not Verified';
  try {
    const state = await render();
    const live = state.sessions.filter(row => row.available && row.openTabs > 0);
    if (live.length >= 2 && state.sessions.every(row => row.available)) {
      result = new Set(live.map(row => row.cookieStoreId)).size === live.length ? 'Isolated' : 'Shared';
    }
  } finally {
    last.textContent = new Date().toLocaleString() + ' · ' + result;
    try { localStorage.setItem(checkKey, last.textContent); } catch (_) {}
  }
}));
document.getElementById('refresh').addEventListener('click', () => run(async () => {await render(); say('Sessions refreshed.');}));
run(async () => {await render(); say('Ready. Each new session uses its own Firefox container.');});
