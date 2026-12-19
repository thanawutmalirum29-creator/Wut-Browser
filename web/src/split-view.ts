// Change only grid tracks and CSS order. Moving an iframe in the DOM reloads
// its document in Safari, disconnecting input and live game state.
import type { Workspace } from './workspaces';

type Panes = Map<string, HTMLElement>;
type Layout = { count: number; order: string[]; ratio: number };
const layouts = new WeakMap<Panes, Layout>();
function layout(panes: Panes) {
  let state = layouts.get(panes);
  if (!state) {
    state = { count: 0, order: [], ratio: 50 };
    layouts.set(panes, state);
  }
  state.order = state.order.filter(id => panes.has(id));
  const existing = new Set(state.order);
  for (const id of panes.keys()) if (!existing.has(id)) state.order.push(id);
  return state;
}

export function arrange(grid: HTMLElement, panes: Panes, focus: string) {
  const { order, count, ratio } = layout(panes);
  const visible = focus ? [focus] : order.slice(0, count || order.length);
  const n = visible.length;
  grid.classList.toggle('single', n === 1);
  const wide = grid.clientWidth > 1.25 * grid.clientHeight;
  const columns = n < 2 ? 1 : n === 2 ? (wide ? 2 : 1)
    : Math.min(n, Math.max(2, wide ? Math.ceil(n / Math.max(2, Math.round(Math.sqrt(n / 2)))) : Math.ceil(Math.sqrt(n / 2))));
  const rows = Math.max(1, Math.ceil(n / columns));
  const tracks = (size: number, resizable: boolean) => size < 2 ? 'minmax(0,1fr)' :
    resizable ? 'minmax(0,' + ratio + 'fr) repeat(' + (size - 1) + ', minmax(0,' + (100 - ratio) + 'fr))'
      : 'repeat(' + size + ', minmax(0,1fr))';
  grid.style.gridTemplateColumns = tracks(columns, true);
  const scroll = !focus && visible.some(id=>panes.get(id)?.dataset.kind==='native' || panes.get(id)?.dataset.copy==='true') && grid.clientHeight/rows<190;
  grid.classList.toggle('native-grid',scroll);
  grid.style.gridTemplateRows = scroll ? 'repeat('+rows+',minmax(190px,1fr))' : tracks(rows, columns === 1);
  const positions = new Map(visible.map((key, index) => [key, index]));
  for (const [id, pane] of panes) {
    pane.hidden = !positions.has(id);
    pane.style.order = String(positions.get(id) ?? 0);
  }
}

export function splitControls(current: () => Panes, focus: (id: string) => void) {
  const panel = document.querySelector<HTMLDialogElement>('#split-sheet')!;
  const first = panel.querySelector<HTMLSelectElement>('#swap-a')!;
  const second = panel.querySelector<HTMLSelectElement>('#swap-b')!;
  const size = panel.querySelector<HTMLInputElement>('#pane-size')!;
  const buttons = panel.querySelectorAll<HTMLButtonElement>('[data-count]');
  const swap = panel.querySelector<HTMLButtonElement>('#swap')!;
  function show() {
    const panes = current();
    const state = layout(panes);
    for (const button of buttons) {
      const count = Number(button.dataset.count);
      button.disabled = count > panes.size;
      button.setAttribute('aria-pressed', String(count === state.count));
    }
    size.value = String(state.ratio);
    swap.disabled = size.disabled = panes.size < 2;
    for (const select of [first, second]) {
      select.replaceChildren(...state.order.map((id, i) =>
        new Option((i + 1) + ' · ' + panes.get(id)!.querySelector('strong')!.textContent, id)));
    }
    if (panes.size > 1) second.selectedIndex = 1;
    const choices = panel.querySelector<HTMLElement>('#screen-selector')!;
    choices.replaceChildren();
    for (const [i,id] of state.order.entries()) {
      const pane = panes.get(id)!;
      const entry = document.createElement('button');
      const slot = document.createElement('b'), title = document.createElement('span');
      slot.textContent = String(pane.dataset.sessionNumber || i + 1).padStart(2,'0');
      title.textContent = pane.dataset.alias || pane.dataset.caption || pane.querySelector('strong')!.textContent;
      entry.setAttribute('aria-pressed',String(!pane.hidden));
      entry.append(slot,title);
      entry.onclick = () => {
        if (current() !== panes || !panes.has(id)) return show();
        panel.close();
        focus(id);
      };
      choices.append(entry);
    }
    if (!panel.open) panel.showModal();
  }
  for (const button of buttons) button.onclick = () => {
    const panes = current();
    const state = layout(panes);
    state.count = Number(button.dataset.count);
    focus(state.count === 1 ? first.value : '');
    panel.close();
  };
  swap.onclick = () => {
    const state = layout(current());
    const a = state.order.indexOf(first.value), b = state.order.indexOf(second.value);
    if (a < 0 || b < 0 || a === b) return;
    [state.order[a], state.order[b]] = [state.order[b], state.order[a]];
    if (state.count === 1) state.count = 0;
    focus('');
    panel.close();
  };
  size.oninput = () => {
    const state = layout(current());
    state.ratio = Number(size.value);
    if (state.count === 1) state.count = 0;
    focus('');
  };
  function snapshot(selected:string): Workspace {
    const {order, count, ratio} = layout(current());
    return {ids: selected ? [selected] : order.slice(0, count || order.length), ratio};
  }
  function restore(space:Workspace) {
    const panes = current();
    const state = layout(panes);
    const ids = space.ids.filter(id => panes.has(id));
    if (!ids.length) return;
    const chosen = new Set(ids);
    state.order = [...ids,...state.order.filter(id=>!chosen.has(id))];
    state.count = ids.length;
    state.ratio = space.ratio;
    focus(ids.length === 1 ? ids[0] : '');
  }
  function reorder(panes=current()) {
    const state=layout(panes);
    const showing=new Set(state.order.slice(0,state.count || state.order.length));
    const ids=[...panes.keys()];
    // Reorder within the selected workspace, leaving hidden sessions hidden.
    state.order=[...ids.filter(id=>showing.has(id)),...ids.filter(id=>!showing.has(id))];
  }
  function drag(handle:HTMLElement,id:string){
    handle.onpointerdown=e=>{
      handle.setPointerCapture(e.pointerId);
      handle.onpointerup=end=>{
        const target=document.elementFromPoint(end.clientX,end.clientY)?.closest<HTMLElement>('.pane')?.dataset.tabId;
        if(!target || target===id) return;
        const state=layout(current()), a=state.order.indexOf(id), b=state.order.indexOf(target);
        if(a<0 || b<0) return;
        [state.order[a],state.order[b]]=[target,id];
        focus('');
      };
    };
  }
  return { drag, show, snapshot, restore, reorder, all() { layout(current()).count = 0; focus(''); } };
}
