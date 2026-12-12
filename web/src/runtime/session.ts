/** One worker and one WASM instance per owned sample game. No external website access. */
export interface OrbitSave {
  schema: 1; runtime: 'wut-orbit-v1'; x: number; y: number; vx: number; vy: number;
  score: number; misses: number; elapsedSeconds: number;
}
export interface OrbitFrame extends OrbitSave {
  wasmLinearMemoryBytes: number; hit?: boolean; moduleSha256?: string; hostImports?: number;
}
export function isOrbitSave(value: unknown): value is OrbitSave {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const data = value as Record<string, unknown>;
  const within = (key: string, min: number, max: number) => typeof data[key] === 'number' && Number.isFinite(data[key]) && (data[key] as number) >= min && (data[key] as number) <= max;
  return data.schema === 1 && data.runtime === 'wut-orbit-v1' && within('x', 0.06, 0.94) && within('y', 0.06, 0.94)
    && within('vx', -0.8, 0.8) && within('vy', -0.8, 0.8) && within('elapsedSeconds', 0, 31_536_000)
    && within('score', 0, 1_000_000) && Number.isSafeInteger(data.score) && within('misses', 0, 1_000_000) && Number.isSafeInteger(data.misses);
}
export type RuntimeStatus = 'starting' | 'ready' | 'failed' | 'closed';
export class OwnedOrbitSession {
  readonly id = crypto.randomUUID();
  readonly ready: Promise<OrbitFrame>;
  #status: RuntimeStatus = 'starting';
  #worker: Worker;
  #sequence = 0;
  #pending = new Map<number, { resolve: (value: OrbitFrame) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  #tick: Promise<OrbitFrame> | null = null;
  #latest: OrbitFrame | null = null;
  #failure: string | null = null;
  constructor(save?: OrbitSave) {
    if (save !== undefined && !isOrbitSave(save)) throw new Error('invalid-or-future-save');
    if (!('Worker' in window) || !('WebAssembly' in window) || !window.isSecureContext) throw new Error('owned-runtime-requires-secure-worker-and-wasm');
    this.#worker = new Worker(new URL(`${import.meta.env.BASE_URL}runtime/orbit-worker.js`, location.origin), { name: 'wut-owned-orbit' });
    this.#worker.onmessage = event => {
      const message = event.data, pending = this.#pending.get(message?.id);
      if (!pending) return;
      clearTimeout(pending.timer); this.#pending.delete(message.id);
      if (message.ok === true && message.result?.runtime === 'wut-orbit-v1') {
        this.#latest = Object.freeze({ ...message.result }); pending.resolve({ ...message.result });
      } else pending.reject(new Error(typeof message.code === 'string' ? message.code : 'invalid-worker-response'));
    };
    this.#worker.onerror = event => { event.preventDefault(); this.#fail('owned-worker-unavailable-or-blocked'); };
    this.#worker.onmessageerror = () => this.#fail('owned-worker-message-failed');
    this.ready = this.#request('init', save === undefined ? {} : { save }).then(frame => { this.#status = 'ready'; return frame; }, error => { this.#fail(error.message); throw error; });
  }
  get status() { return this.#status; }
  get error() { return this.#failure; }
  get current(): Readonly<OrbitFrame> | null { return this.#latest ? { ...this.#latest } : null; }
  #fail(code: string) {
    if (this.#status === 'closed') return;
    this.#status = 'failed'; this.#failure = code; this.#worker.terminate();
    for (const pending of this.#pending.values()) { clearTimeout(pending.timer); pending.reject(new Error(code)); }
    this.#pending.clear();
  }
  #request(type: string, value: Record<string, unknown> = {}): Promise<OrbitFrame> {
    if (this.#status === 'closed' || this.#status === 'failed') return Promise.reject(new Error(this.#failure ?? 'owned-runtime-closed'));
    const id = ++this.#sequence;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.#pending.delete(id); reject(new Error('owned-runtime-operation-timeout')); this.#fail('owned-runtime-operation-timeout'); }, 15_000);
      this.#pending.set(id, { resolve, reject, timer });
      try { this.#worker.postMessage({ id, type, ...value }); }
      catch { clearTimeout(timer); this.#pending.delete(id); reject(new Error('owned-runtime-send-failed')); }
    });
  }
  async step(seconds: number): Promise<OrbitFrame> {
    await this.ready;
    if (this.#tick) return this.#tick; // One pending frame per presenter, without building an unbounded queue.
    const pending = this.#request('step', { seconds }); this.#tick = pending;
    try { return await pending; } finally { if (this.#tick === pending) this.#tick = null; }
  }
  async pointer(x: number, y: number): Promise<OrbitFrame> { await this.ready; return this.#request('pointer', { x, y }); }
  async snapshot(): Promise<OrbitSave> {
    await this.ready;
    const value = await this.#request('snapshot');
    return { schema: 1, runtime: 'wut-orbit-v1', x: value.x, y: value.y, vx: value.vx, vy: value.vy,
      score: value.score, misses: value.misses, elapsedSeconds: value.elapsedSeconds };
  }
  async reset(): Promise<OrbitFrame> { await this.ready; return this.#request('reset'); }
  close(): void {
    if (this.#status === 'closed') return;
    this.#status = 'closed'; this.#worker.terminate();
    for (const pending of this.#pending.values()) { clearTimeout(pending.timer); pending.reject(new Error('owned-runtime-closed')); }
    this.#pending.clear();
  }
}
