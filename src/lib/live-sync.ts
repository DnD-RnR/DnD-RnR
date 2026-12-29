// Only connection failures, overload and server errors are worth repeating.
// Refusals such as 403 or 404 are answers and belong to the view.
export function isRetryable(error: unknown) {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status !== 'number' || status === 0 || status === 429 || status >= 500;
}
const retryDelay = (failures: number) => Math.min(1000 * 2 ** (failures - 1), 30000);

// One shared answer to "can this tab trust what it shows?", used by the banner.
const failing = new Set<object>();
const connectionListeners = new Set<() => void>();
let streamLost = false;
let streamTimer: number | undefined;
let lost = false;
export const connectionLost = () => lost;
function updateConnection() {
  const next = window.navigator?.onLine === false || streamLost || failing.size > 0;
  if (next === lost) return;
  lost = next;
  for (const listener of connectionListeners) listener();
}
export function subscribeConnection(listener: () => void) {
  if (!connectionListeners.size) {
    window.addEventListener('online', updateConnection);
    window.addEventListener('offline', updateConnection);
  }
  connectionListeners.add(listener);
  updateConnection();
  return () => {
    connectionListeners.delete(listener);
    if (connectionListeners.size) return;
    window.removeEventListener('online', updateConnection);
    window.removeEventListener('offline', updateConnection);
  };
}
// Single reads still waiting for the connection; see loadOnce.
const pendingReads = new Set<() => void>();
// One missed request usually recovers within a second, so it stays silent.
function reportFailures(owner: object, failures: number) {
  if (failures >= 2) failing.add(owner); else failing.delete(owner);
  updateConnection();
}
// The server closes the stream every 45 seconds; only a longer gap matters.
function watchStream(waiting: boolean) {
  if (waiting) {
    streamTimer ??= window.setTimeout(() => { streamLost = true; updateConnection(); }, 10000);
    return;
  }
  window.clearTimeout(streamTimer);
  streamTimer = undefined;
  streamLost = false;
  updateConnection();
}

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
  if (!connected) watchStream(true);
  stream.addEventListener('ready', event => {
    if (source !== stream) return;
    retryMs = 1000;
    watchStream(false);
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
    watchStream(true);
    reconnect = window.setTimeout(() => { reconnect = undefined; connect(); }, retryMs);
    retryMs = Math.min(retryMs * 2, 30000);
  };
}
function onVisibility() {
  if (document.hidden) { disconnect(); watchStream(false); }
  else { connect(); notify(); }
}
function onFocus() { connect(); if (!connected) notify(); }
// A stream that survived a network change may be dead without reporting it.
export function reconnectNow() {
  for (const attempt of pendingReads) attempt();
  if (document.hidden || !observers.size) return;
  retryMs = 1000;
  disconnect(); connect(); notify();
}
function subscribe(observer: Observer) {
  observers.add(observer);
  if (observers.size === 1) {
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', reconnectNow);
    document.addEventListener('visibilitychange', onVisibility);
  }
  observer.status?.(connected);
  connect();
  return () => {
    observers.delete(observer);
    if (!observers.size) {
      disconnect(); watchStream(false); retryMs = 1000; revoked = false;
      lastEventId = undefined;
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', reconnectNow);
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
// A failed load is repeated after 1, 2, 4… up to 30 s, or as soon as SSE returns.
export function watchLive(load: () => Promise<unknown>, status?: Observer['status']) {
  let stopped = false;
  let running = false;
  let failures = 0;
  const owner = {};
  let again = false;
  let timer: number | undefined;
  let lastRefresh: number | undefined;
  let offlineSince: number | undefined;
  function schedule() {
    if (running || stopped) return;
    const interval = failures ? retryDelay(failures) : connected ? 120000 : 30000;
    const now = window.performance.now();
    const since = connected || failures ? lastRefresh : Math.max(lastRefresh ?? 0, offlineSince ?? 0);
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
        try { await load(); failures = 0; }
        catch (error) { failures = isRetryable(error) ? failures + 1 : 0; }
        if (!stopped) reportFailures(owner, failures);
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
    if (value && failures) trigger(); else schedule();
  } });
  trigger();
  return () => {
    stopped = true;
    window.clearTimeout(timer);
    reportFailures(owner, 0);
    unsubscribe();
  };
}

// A live view: data and refusals reach the view, connection failures are
// repeated and shown by the shared banner while the last data stays visible.
export function watchData<T>(read: () => Promise<T>, onData: (data: T) => void, onError: (error: unknown) => void, status?: Observer['status']) {
  let alive = true;
  const stop = watchLive(async () => {
    try { const data = await read(); if (alive) onData(data); }
    catch (error) { if (alive && !isRetryable(error)) onError(error); throw error; }
  }, status);
  return () => { alive = false; stop(); };
}

// A single read that survives a temporary failure, without opening a stream.
export function loadOnce<T>(read: () => Promise<T>, onData: (data: T) => void, onError: (error: unknown) => void) {
  const owner = {};
  let stopped = false, failures = 0, running = false;
  let timer: number | undefined;
  function stop() {
    stopped = true;
    window.clearTimeout(timer);
    window.removeEventListener('online', attempt);
    pendingReads.delete(attempt);
    reportFailures(owner, 0);
  }
  async function attempt() {
    if (running || stopped) return;
    window.clearTimeout(timer);
    running = true;
    try { const data = await read(); if (!stopped) { stop(); onData(data); } }
    catch (error) {
      if (stopped) return;
      if (!isRetryable(error)) { stop(); onError(error); return; }
      reportFailures(owner, ++failures);
      timer = window.setTimeout(attempt, retryDelay(failures));
    } finally { running = false; }
  }
  window.addEventListener('online', attempt);
  pendingReads.add(attempt);
  void attempt();
  return stop;
}
