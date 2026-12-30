import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles/app.css';

class RootErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null; componentStack: string }
> {
  state: { error: Error | null; componentStack: string } = {
    error: null,
    componentStack: '',
  };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[RootErrorBoundary]', error, info.componentStack);
    this.setState({ componentStack: info.componentStack ?? '' });
  }

  render() {
    if (this.state.error) {
      const details = [
        this.state.error.message,
        this.state.componentStack ? `\nКомпоненты:\n${this.state.componentStack.trim()}` : '',
        this.state.error.stack ? `\nСтек:\n${this.state.error.stack}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      return (
        <div
          style={{
            minHeight: '100vh',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 12,
            padding: 24,
            background: '#0f172a',
            color: '#e2e8f0',
            fontFamily: 'system-ui, sans-serif',
          }}
        >
          <h2 style={{ margin: 0, fontSize: 18 }}>Ошибка отображения модуля</h2>
          <pre
            style={{
              maxWidth: 820,
              maxHeight: '55vh',
              overflow: 'auto',
              whiteSpace: 'pre-wrap',
              padding: 12,
              borderRadius: 8,
              background: '#1e293b',
              color: '#f87171',
              fontSize: 11.5,
            }}
          >
            {details}
          </pre>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              onClick={() => navigator.clipboard?.writeText(details)}
              style={{
                padding: '8px 14px',
                borderRadius: 7,
                border: '1px solid #334155',
                background: '#1e293b',
                color: '#e2e8f0',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Скопировать текст ошибки
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={{
                padding: '8px 16px',
                borderRadius: 7,
                border: 'none',
                background: '#2563eb',
                color: '#ffffff',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Перезагрузить приложение
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <RootErrorBoundary>
      <App />
    </RootErrorBoundary>
  </React.StrictMode>
);
