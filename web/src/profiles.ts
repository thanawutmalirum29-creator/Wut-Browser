// Names are stored separately so two windows adding profiles cannot overwrite
// each other's list. The selected profile belongs only to the current tab.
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
  try { return list.find(p => p.id === sessionStorage.getItem(selected))?.id ?? 'main'; }
  catch { return 'main'; }
}

export function selectProfile(id: string): void {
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
