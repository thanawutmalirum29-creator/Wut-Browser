// The profile key contains only opaque tab IDs and explicit user choices.
// Host labels, page titles, URLs and credentials stay out of these records.
type Panes=Map<string,HTMLElement>;
type Identity={id:string; name?:string; pin?:boolean; number?:string};
const key=(profile:string)=>'wut.tabs.order.v1.'+profile;
export const caption=(p:HTMLElement)=>p.dataset.alias || p.dataset.caption ||
  p.querySelector('strong')?.textContent?.split(' · ').at(-1) || 'Wut';
export const tabName=(p:HTMLElement)=>(p.dataset.pin?'★ ':'')+p.dataset.sessionNumber+' · '+caption(p);
const clean=(name:unknown)=>typeof name==='string' ? name.replace(/[\p{C}]/gu,'').trim().slice(0,40):'';

export function saveOrder(profile:string,panes:Panes) {
  const rows=[...panes].map(([id,p])=>({id,name:p.dataset.alias,pin:!!p.dataset.pin,number:p.dataset.sessionNumber}));
  try { localStorage.setItem(key(profile),JSON.stringify(rows)); } catch { /* Memory only. */ }
}
export function restoreOrder(profile:string,panes:Panes) {
  try {
    const rows:Identity[]=JSON.parse(localStorage.getItem(key(profile)) || '[]');
    if (!Array.isArray(rows)) return;
    const order=new Map<string,HTMLElement>();
    const numbers=new Set<string>();
    for (const row of rows) {
      const pane=panes.get(row?.id);
      if (!pane || order.has(row.id)) continue;
      if (row.pin===true) pane.dataset.pin='1';
      if (clean(row.name)) pane.dataset.alias=clean(row.name);
      if (row.number && /^[1-9][0-9]{0,7}$/.test(row.number) && !numbers.has(row.number)) {
        pane.dataset.sessionNumber=row.number; numbers.add(row.number);
      } else delete pane.dataset.sessionNumber;
      order.set(row.id,pane);
    }
    for (const [id,pane] of panes) {
      if (order.get(id)?.dataset.sessionNumber) continue;
      let n=1;
      while (numbers.has(String(n))) n++;
      if (!pane.dataset.sessionNumber || numbers.has(pane.dataset.sessionNumber)) pane.dataset.sessionNumber=String(n);
      numbers.add(pane.dataset.sessionNumber);
      order.set(id,pane);
    }
    panes.clear();
    for (const [id,pane] of order) panes.set(id,pane);
  } catch { /* Optional local preferences. */ }
}
export function moveTab(panes:Panes,pane:HTMLElement,step:-1|0|1) {
  const rows=[...panes];
  const index=rows.findIndex(([,p])=>p===pane);
  if (index===-1) return;
  if (step===0) {
    if (pane.dataset.pin) delete pane.dataset.pin; else pane.dataset.pin='1';
    rows.sort(([,a],[,b])=>Number(!!b.dataset.pin)-Number(!!a.dataset.pin));
  } else {
    if (!rows[index+step] || rows[index+step][1].dataset.pin!==pane.dataset.pin) return;
    [rows[index],rows[index+step]]=[rows[index+step],rows[index]];
  }
  panes.clear();
  for (const [id,p] of rows) panes.set(id,p);
}
