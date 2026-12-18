// A workspace is a list of existing tabs, not a second session store. Opening
// one cannot transfer credentials between profiles or navigate to a saved URL.
import type { CopyKey } from './i18n';

export type Workspace = { ids: string[]; ratio: number };
const prefix = 'wut.workspace.v1.';
const validName = (s:string) => s.length > 0 && s.length <= 60 && !/[\p{Cc}\p{Cf}]/u.test(s);
const validId = (id:unknown) => typeof id === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id);

function saved(profile:string) {
  const key = prefix + profile + '.';
  const entries = new Map<string,Workspace>();
  for (const item of Object.keys(localStorage)) {
    if (!item.startsWith(key)) continue;
    const name = item.slice(key.length);
    if (!validName(name)) continue;
    try {
      const {ids,ratio} = JSON.parse(localStorage.getItem(item)!);
      if (Array.isArray(ids) && ids.length && ids.every(validId) && new Set(ids).size === ids.length &&
          Number.isInteger(ratio) && ratio >= 28 && ratio <= 72) entries.set(name,{ids,ratio});
    } catch { /* Leave unrecognized values untouched. */ }
  }
  return entries;
}

export function removeFromWorkspaces(profile:string, id:string) {
  try {
    for (const [name, space] of saved(profile)) {
      if (!space.ids.includes(id)) continue;
      space.ids = space.ids.filter(tab => tab !== id);
      const key = prefix + profile + '.' + name;
      if (space.ids.length) localStorage.setItem(key, JSON.stringify(space));
      else localStorage.removeItem(key);
    }
  } catch { /* Storage may be disabled. Only live panes can ever be opened. */ }
}

type Options = {
  profile:string; panes:Map<string,HTMLElement>; current:Workspace;
  t:(key:CopyKey)=>string; open:(space:Workspace)=>void;
  confirm:(title:string, message:string, action:()=>void)=>void;
};

export function workspacePanel({profile, panes, current, t, open, confirm}:Options) {
  const panel = document.createElement('div');
  panel.id = 'workspaces';
  const key = prefix + profile + '.';
  const name = document.createElement('input');
  name.maxLength = 60;
  name.autocomplete = 'off';
  name.id = 'workspace-name';
  const label = document.createElement('label');
  label.htmlFor = name.id;
  label.textContent = t('workspaceName');
  const save = document.createElement('button');
  save.id = 'save-workspace';
  const list = document.createElement('div');
  const error = document.createElement('p');
  error.setAttribute('role','alert');
  const describe = (space:Workspace) => {
    const lines = space.ids.map(id => panes.get(id)).filter(p => p !== undefined)
      .map(p => p.dataset.sessionNumber + ' · ' + p.querySelector('strong')!.textContent);
    return lines.join('\n');
  };
  const title = document.createElement('strong');
  title.textContent = t('currentLayout');
  const details = document.createElement('p');
  details.textContent = describe(current) || t('openBeforeSave');
  panel.append(title,details,label,name,save,error,list);

  function change(action:()=>void) {
    try {
      action();
      name.value = '';
      error.textContent = '';
      draw();
    } catch { error.textContent = t('storageProblem'); }
  }
  function draw() {
    const entries = saved(profile);
    list.replaceChildren();
    const update = () => {
      save.textContent = t(entries.has(name.value.trim()) ? 'replaceLayout' : 'saveWorkspace');
      save.disabled = !current.ids.length || !validName(name.value.trim());
    };
    name.oninput = update;
    update();
    save.onclick = () => {
      const value = name.value.trim();
      if (!validName(value) || !current.ids.length) return;
      const write = () => change(() => localStorage.setItem(key + value, JSON.stringify(current)));
      if (localStorage.getItem(key + value) !== null) confirm(t('replaceLayout'), value, write);
      else write();
    };
    if (entries.size) {
      const heading = document.createElement('strong');
      heading.textContent = t('savedWorkspaces');
      list.append(heading);
    }
    for (const [value,space] of entries) {
      const row = document.createElement('article');
      const title = document.createElement('strong'), desc = document.createElement('p');
      title.textContent = value;
      desc.textContent = describe(space) || t('tabUnavailable');
      const launch = document.createElement('button'), remove = document.createElement('button');
      launch.textContent = t('openTab');
      launch.disabled = !space.ids.some(id => panes.has(id));
      launch.onclick = () => open(space);
      remove.textContent = t('removeWorkspace');
      remove.onclick = () => confirm(t('removeWorkspace'), value, () => change(() => localStorage.removeItem(key + value)));
      row.append(title,desc,launch,remove);
      list.append(row);
    }
  }
  try { draw(); } catch { save.disabled = true; error.textContent = t('storageProblem'); }
  return panel;
}
