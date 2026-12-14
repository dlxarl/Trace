import React from 'react';

interface ErrorBoundaryProps {
  /** What failed, as the user knows it: "This view", "Trace". */
  what: string;
  children: React.ReactNode;
}

/** Keeps one broken view from blanking the whole window. Nothing is sent anywhere. */
export class ErrorBoundary extends React.Component<ErrorBoundaryProps, { error: Error | null; copied: boolean }> {
  state = { error: null as Error | null, copied: false };
  private componentStack = '';

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error : new Error(String(error)), copied: false };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo) {
    this.componentStack = info.componentStack ?? '';
    console.error(`${this.props.what} failed:`, error);
  }

  private copy = async () => {
    const { error } = this.state;
    const details = [`Trace ${__APP_VERSION__} (build ${__BUILD_ID__})`, navigator.userAgent, error?.stack ?? String(error), this.componentStack.trim()].join('\n\n');
    try {
      await navigator.clipboard.writeText(details);
      this.setState({ copied: true });
    } catch {
      /* no clipboard access: the message stays selectable */
    }
  };

  render() {
    const { error, copied } = this.state;
    if (!error) return this.props.children;
    return (
      <div role="alert" className="h-full min-h-[200px] w-full flex items-center justify-center p-6 bg-[var(--t-bg)]">
        <div className="flex flex-col items-center text-center max-w-[440px]">
          <h3 className="text-[12.5px] font-semibold text-zinc-100">{this.props.what} stopped working</h3>
          <p className="mt-1 text-[11.5px] text-zinc-500 leading-relaxed">Your case files are not affected. Reload the view, or copy the details to report the problem.</p>
          <p className="mt-2 max-w-full font-mono text-[11px] text-zinc-400 break-words select-text">{error.message}</p>
          <div className="mt-3 flex gap-1.5">
            <button type="button" className="t-btn t-btn-primary" onClick={() => this.setState({ error: null })}>
              Reload view
            </button>
            <button type="button" className="t-btn" onClick={this.copy}>
              {copied ? 'Copied' : 'Copy details'}
            </button>
          </div>
        </div>
      </div>
    );
  }
}
