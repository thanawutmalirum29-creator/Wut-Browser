const channel = globalThis as unknown as {
  onmessage: ((event: MessageEvent<{ type?: string; challenge?: string }>) => void) | null;
  postMessage(value: unknown): void;
};
channel.onmessage = event => {
  if (event.data?.type === 'wut-owned-capability-ping' && typeof event.data.challenge === 'string') {
    channel.postMessage({ type: 'wut-owned-capability-echo', challenge: event.data.challenge });
  }
};
export {};
