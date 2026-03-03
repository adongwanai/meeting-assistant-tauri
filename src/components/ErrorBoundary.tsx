import React from 'react';
import { invoke } from '@tauri-apps/api/tauri';

interface ErrorBoundaryState {
  error: Error | null;
  info: React.ErrorInfo | null;
}

export default class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { error: null, info: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error, info: null };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    this.setState({ info });
    console.error('UI error:', error, info);
    invoke('log_event', {
      message: `[ui-error] ${error.message}\n${info.componentStack}`,
    }).catch(() => undefined);
  }

  handleReload = () => {
    window.location.reload();
  };

  render() {
    const { error, info } = this.state;
    if (!error) return this.props.children;

    return (
      <div className="min-h-screen flex items-center justify-center bg-background text-foreground p-6">
        <div className="max-w-xl w-full rounded-lg border bg-card p-6 space-y-4">
          <h2 className="text-lg font-semibold">页面发生错误</h2>
          <p className="text-sm text-muted-foreground">{error.message}</p>
          {info?.componentStack && (
            <pre className="text-xs text-muted-foreground whitespace-pre-wrap max-h-64 overflow-auto">
              {info.componentStack}
            </pre>
          )}
          <button
            type="button"
            onClick={this.handleReload}
            className="px-4 py-2 rounded-md bg-primary text-primary-foreground text-sm"
          >
            刷新页面
          </button>
        </div>
      </div>
    );
  }
}
