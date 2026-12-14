import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles.css';

// PiP mode: popup dimuat di jendela melayang mandiri (?pip=1).
// Lebar body harus 100% (bukan fixed 760px).
export const isPipMode = window.location.search.includes('pip=1');
export const isFullMode = window.location.search.includes('full=1');
if (isPipMode) {
  document.documentElement.classList.add('pip-mode');
  document.body.classList.add('pip-mode');
}
if (isFullMode) {
  document.documentElement.classList.add('full-mode');
  document.body.classList.add('full-mode');
}

// Jaring pengaman: error render di satu komponen tidak boleh mematikan
// seluruh popup (pernah terjadi: data storage versi lama bikin crash total).
class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (this.state.error) {
      return (
        <div className="space-y-2 p-4 text-xs text-slate-300">
          <p className="font-semibold text-rose-400">Terjadi error di UI — popup diselamatkan.</p>
          <pre className="overflow-x-auto rounded bg-slate-900 p-2 text-[11px] text-rose-300">
            {String(this.state.error)}
          </pre>
          <button className="btn-primary" onClick={() => this.setState({ error: null })}>
            Coba render ulang
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
);
