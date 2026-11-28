type Observer = { invalidate: () => void; status?: (connected: boolean) => void };
const observers = new Set<Observer>();
let source: EventSource | undefined;
let reconnect: number | undefined;
let connected = false;
let retryMs = 1000;
let revoked = false;
let lastEventId: string | undefined;

function notify() {
  for (const observer of observers) observer.invalidate();
}

function notifyChange(event: Event) {
  const id = (event as MessageEvent).lastEventId;
  if (id && id === lastEventId) return;
  lastEventId = id || undefined;
  notify();
}
function setConnected(value: boolean) {
  connected = value;
  for (const observer of observers) observer.status?.(value);
}
function disconnect() {
  window.clearTimeout(reconnect);
  reconnect = undefined;
  const previous = source;
  source = undefined;
  previous?.close();
  setConnected(false);
}
function connect() {
  if (source || revoked || !observers.size || document.hidden || !window.EventSource) return;
  const stream = new window.EventSource('/api/sync/events');
  source = stream;
  stream.addEventListener('ready', event => {
    if (source !== stream) return;
    retryMs = 1000;
    setConnected(true);
    // A new event ID closes the initial fetch gap or catches up after reconnect.
    notifyChange(event);
  });
  stream.addEventListener('change', event => { if (source === stream) notifyChange(event); });
  stream.addEventListener('expired', () => {
    if (source !== stream) return;
    revoked = true;
    disconnect();
    window.dispatchEvent(new Event('session-expired'));
  });
  stream.onerror = () => {
    if (source !== stream) return;
    disconnect();
    reconnect = window.setTimeout(() => { reconnect = undefined; connect(); }, retryMs);
    retryMs = Math.min(retryMs * 2, 30000);
  };
}
function onVisibility() {
  if (document.hidden) disconnect();
  else { connect(); notify(); }
}
function onFocus() { connect(); if (!connected) notify(); }
function subscribe(observer: Observer) {
  observers.add(observer);
  if (observers.size === 1) {
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
  }
  observer.status?.(connected);
  connect();
  return () => {
    observers.delete(observer);
    if (!observers.size) {
      disconnect(); retryMs = 1000; revoked = false;
      lastEventId = undefined;
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    }
  };
}

type ResourceListener<T> = (data: T | undefined, error?: unknown) => void;

export function createLiveResource<Key, Data>(load: (key: Key) => Promise<Data>) {
  type Entry = { data?: Data; listeners: Set<ResourceListener<Data>>; pending?: Promise<Data>; stop?: () => void };
  const entries = new Map<Key, Entry>();

  function refresh(key: Key, entry: Entry): Promise<Data> {
    if (entry.pending) return entry.pending;
    entry.pending = load(key).then(data => {
      entry.data = data;
      for (const listener of entry.listeners) listener(data);
      return data;
    }).catch(error => {
      for (const listener of entry.listeners) listener(entry.data, error);
      throw error;
    }).finally(() => {
      entry.pending = undefined;
      if (!entry.listeners.size && entries.get(key) === entry) entries.delete(key);
    });
    return entry.pending;
  }

  return {
    subscribe(key: Key, listener: ResourceListener<Data>) {
      const entry = entries.get(key) ?? { listeners: new Set<ResourceListener<Data>>() };
      entries.set(key, entry);
      entry.listeners.add(listener);
      if (entry.data !== undefined) listener(entry.data);
      entry.stop ??= watchLive(() => refresh(key, entry));
      return () => {
        entry.listeners.delete(listener);
        if (!entry.listeners.size) {
          entry.stop?.();
          entry.stop = undefined;
          if (!entry.pending) entries.delete(key);
        }
      };
    },
    async reload(key: Key) {
      const entry = entries.get(key);
      if (!entry) return load(key);
      // An update may have committed while the earlier snapshot was in flight.
      if (entry.pending) await entry.pending.catch(() => {});
      return refresh(key, entry);
    },
  };
}

// One SSE connection per visible browser tab. Ordinary updates follow commits;
// timers are a safety net (30 s offline / 120 s online), not the primary sync.
export function watchLive(load: () => Promise<unknown>, status?: Observer['status']) {
  let stopped = false;
  let running = false;
  let again = false;
  let timer: number | undefined;
  let lastRefresh: number | undefined;
  let offlineSince: number | undefined;
  function schedule() {
    if (running || stopped) return;
    const interval = connected ? 120000 : 30000;
    const now = window.performance.now();
    const since = connected ? lastRefresh : Math.max(lastRefresh ?? 0, offlineSince ?? 0);
    const elapsed = since === undefined ? 0 : now - since;
    window.clearTimeout(timer);
    timer = window.setTimeout(trigger, Math.max(0, interval - elapsed));
  }
  const refresh = async () => {
    if (stopped || document.hidden) return;
    if (running) { again = true; return; }
    window.clearTimeout(timer);
    running = true;
    try {
      do {
        again = false;
        try { await load(); } catch { /* The view handles request errors. */ }
      } while (again && !stopped && !document.hidden);
    } finally {
      running = false;
      lastRefresh = window.performance.now();
      schedule();
    }
  };
  const trigger = () => { void refresh(); };
  const unsubscribe = subscribe({ invalidate: trigger, status: value => {
    offlineSince = value ? undefined : offlineSince ?? window.performance.now();
    status?.(value);
    schedule();
  } });
  trigger();
  return () => {
    stopped = true;
    window.clearTimeout(timer);
    unsubscribe();
  };
}
