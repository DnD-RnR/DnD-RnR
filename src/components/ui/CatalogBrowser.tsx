import { useId, type ReactNode, type Ref } from 'react';

export type CatalogListEntry = { id: string; name: string; category?: string };

type CatalogBrowserProps<Entry extends CatalogListEntry> = {
  label: string;
  searchLabel: string;
  query: string;
  searchRef: Ref<HTMLInputElement>;
  entries: Entry[];
  status?: ReactNode;
  toolbarAction?: ReactNode;
  rowAction?: (entry: Entry) => ReactNode;
  onQuery: (query: string) => void;
  onOpen: (entry: Entry) => void;
};

export function CatalogBrowser<Entry extends CatalogListEntry>({
  label, searchLabel, query, searchRef, entries, status, toolbarAction, rowAction, onQuery, onOpen,
}: CatalogBrowserProps<Entry>) {
  const listId = useId();
  const searchId = listId + '-search';
  return <section className="catalog-browser" aria-label={label}>
    <div className="catalog-browser-tools">
      <div className="catalog-search catalog-browser-search">
        <label htmlFor={searchId}>{searchLabel}</label>
        <div className="catalog-browser-search-field">
          <span aria-hidden="true" className="catalog-browser-search-icon" />
          <input ref={searchRef} id={searchId} type="search" autoComplete="off" aria-controls={listId}
            placeholder="Wpisz fragment nazwy" value={query} onChange={event => onQuery(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing && query.trim() && entries.length) onOpen(entries[0]);
            }} />
        </div>
      </div>
      {toolbarAction}
    </div>
    {status && <p className="catalog-browser-status" role="status">{status}</p>}
    <ul id={listId} className={rowAction ? 'catalog-browser-list has-row-actions' : 'catalog-browser-list'}
      aria-label={query.trim() ? 'Pasujące pozycje' : label} hidden={!entries.length}>
      {entries.map(entry => <li key={entry.id}>
        <button type="button" className="catalog-browser-open" onClick={() => onOpen(entry)}>
          <span>{entry.name}</span>
          {entry.category && <small>{entry.category}</small>}
          <span className="catalog-browser-chevron" aria-hidden="true">›</span>
        </button>
        {rowAction?.(entry)}
      </li>)}
    </ul>
  </section>;
}
