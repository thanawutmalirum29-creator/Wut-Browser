// Persist only the preset and routing identity for the built-in game. Never
// store sign-in URLs, page content, QR codes or tab capabilities here.
const prefix = 'wut.wolvesville.tab.v1.';
export const presets = [[360,800],[360,640],[400,720],[800,360]];
export const gameAddress = 'https://www.wolvesville.com/?play';
const validId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const pinned = /^(?:local|[a-f0-9]{64})$/;
type Snapshot = { id:string; launcherId:string; target:string; size:string; number:number };

export function rememberGame(pane:HTMLElement) {
  const { tabId:id, launcherId, target, size } = pane.dataset;
  if (!id || !launcherId || !target || !pinned.test(target) || !size || !pane.dataset.wolvesville) return;
  try { localStorage.setItem(prefix + id, JSON.stringify({launcherId,target,size,number:Number(pane.dataset.sessionNumber)})); } catch { /* Session only. */ }
}

export function forgetGame(id:string) {
  try { localStorage.removeItem(prefix + id); } catch { /* Session only. */ }
}

export function savedGames() {
  const games = new Map<string,Snapshot>();
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(prefix)) continue;
      const id = key.slice(prefix.length);
      if (!validId.test(id)) continue;
      try {
        const {launcherId,target,size,number} = JSON.parse(localStorage.getItem(key)!);
        if (typeof launcherId === 'string' && typeof target === 'string' && pinned.test(target) &&
            presets.some(pair => pair.join('x') === size)) games.set(id,{id,launcherId,target,size,number:Number.isSafeInteger(number)?number:0});
      } catch { /* Ignore only the malformed tab. */ }
    }
  } catch { /* Storage is optional. */ }
  return games;
}
