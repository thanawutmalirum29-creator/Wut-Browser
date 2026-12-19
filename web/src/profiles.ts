// Names are stored separately so two windows adding profiles cannot overwrite
// each other's list. Keep an open window's choice independent and seed a new
// window from the last explicit selection, including after a PWA replacement.
const prefix = 'wut.launcher.profile.v1.';
const selected = 'wut.launcher.selected.v1';
const validId = (id: string) => id === 'main' || /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id);
export type Profile = { id: string; name: string; created: number };

export function profileList(): Profile[] {
  const first: Profile = { id: 'main', name: '', created: 0 };
  const more: Profile[] = [];
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(prefix)) continue;
      const id = key.slice(prefix.length);
      if (!validId(id)) continue;
      try {
        const data = JSON.parse(localStorage.getItem(key) ?? 'null');
        if (!Number.isSafeInteger(data?.created) || typeof data?.name !== 'string' ||
            !data.name.trim() || data.name.length > 32 || /[\p{Cc}\p{Cf}]/u.test(data.name)) continue;
        if (id === 'main') first.name = data.name;
        else more.push({ id, created: data.created, name: data.name });
      } catch { /* Preserve unreadable entries. */ }
    }
  } catch { /* Private browsing may block storage. The original profile still works. */ }
  return [first, ...more.sort((a, b) => a.created - b.created || a.id.localeCompare(b.id))];
}

export function initialProfile(list: Profile[]): string {
  let current:string|null=null, previous:string|null=null;
  try { current=sessionStorage.getItem(selected); } catch {}
  try { previous=localStorage.getItem(selected); } catch {}
  const id = list.find(p=>p.id===current)?.id ?? list.find(p=>p.id===previous)?.id ?? 'main';
  // Migrate the window-only value without disturbing another open window.
  if (!previous && current===id) selectProfile(id);
  else try { sessionStorage.setItem(selected,id); } catch {}
  return id;
}

export function selectProfile(id: string): void {
  try { localStorage.setItem(selected, id); } catch { /* Private window. */ }
  try { sessionStorage.setItem(selected, id); } catch { /* Selection remains in memory. */ }
}

export function saveProfile(name: string, current?: Profile): string {
  const id = current?.id ?? crypto.randomUUID();
  if (!validId(id) || !name || name.length > 32 || /[\p{Cc}\p{Cf}]/u.test(name)) throw new Error('profile-name');
  localStorage.setItem(prefix + id, JSON.stringify({ name, created: current?.created ?? Date.now() }));
  return id;
}

export function observeProfiles(refresh: () => void): void {
  window.addEventListener('storage', event => {
    if (event.key?.startsWith(prefix)) refresh();
  });
}
