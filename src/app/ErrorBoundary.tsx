import { Component, type ReactNode } from 'react';

// Without it, a defect in any view leaves an empty page.
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return <main className="card" role="alert">
      <h1>Nie udało się wyświetlić tej strony</h1>
      <p>Zapisane dane są bezpieczne. Wczytaj stronę ponownie. Jeśli problem wróci, opisz administratorowi, co było robione tuż przed błędem.</p>
      <button type="button" className="primary-button" onClick={() => window.location.reload()}>Wczytaj ponownie</button>
    </main>;
  }
}
