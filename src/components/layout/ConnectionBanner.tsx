import { useSyncExternalStore } from 'react';
import { connectionLost, reconnectNow, subscribeConnection } from '../../lib/live-sync';

// The only place that reports a lost connection. Views keep their last data.
export function ConnectionBanner() {
  const lost = useSyncExternalStore(subscribeConnection, connectionLost);
  return <div role="status" className={lost ? 'connection-banner' : undefined}>
    {lost && <><span>Brak połączenia. Dane mogą być nieaktualne. Łączymy ponownie…</span>
      <button type="button" className="text-button" onClick={reconnectNow}>Spróbuj teraz</button></>}
  </div>;
}
