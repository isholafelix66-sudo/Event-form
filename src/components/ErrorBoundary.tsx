import React, { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RefreshCw, Home, ChevronDown, ChevronUp, Copy, Check } from 'lucide-react';

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
  errorInfo: ErrorInfo | null;
  showDetails: boolean;
  copied: boolean;
}

function parseFriendlyFirestoreMessage(err: Error | null): string | null {
  if (!err?.message) return null;
  try {
    const parsed = JSON.parse(err.message);
    if (parsed && typeof parsed.error === 'string') {
      if (parsed.error.toLowerCase().includes('permission') || parsed.error.toLowerCase().includes('insufficient')) {
        return 'Your session does not have permission for this action. Please sign in to the matching account and retry.';
      }
      return 'Unable to complete the requested operation right now. Please try again.';
    }
  } catch {
    // not JSON
  }
  return null;
}

function isDynamicChunkError(err: Error | null): boolean {
  const msg = (err?.message || '').toLowerCase();
  return (
    msg.includes('failed to fetch dynamically imported module') ||
    msg.includes('importing a module script failed') ||
    msg.includes('error loading dynamically imported module') ||
    msg.includes('chunkloaderror') ||
    msg.includes('loading chunk')
  );
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
    errorInfo: null,
    showDetails: false,
    copied: false,
  };

  public static getDerivedStateFromError(error: Error): Partial<State> {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Uncaught error caught by ErrorBoundary:', error, errorInfo);
    this.setState({ errorInfo });
  }

  private handleReset = () => {
    if (isDynamicChunkError(this.state.error)) {
      if (window.location.hash) {
        window.location.hash = '';
      }
      window.location.reload();
      return;
    }
    this.setState({
      hasError: false,
      error: null,
      errorInfo: null,
      showDetails: false,
    });
    if (window.location.hash) {
      window.location.hash = '';
    }
  };

  private handleReload = () => {
    window.location.reload();
  };

  private handleCopyError = () => {
    const errorText = `${this.state.error?.toString()}\n\nComponent Stack:\n${this.state.errorInfo?.componentStack}`;
    navigator.clipboard.writeText(errorText);
    this.setState({ copied: true });
    setTimeout(() => this.setState({ copied: false }), 2000);
  };

  public render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }

      const friendlyFirestore = parseFriendlyFirestoreMessage(this.state.error);
      const isChunkError = isDynamicChunkError(this.state.error);

      return (
        <div className="min-h-screen bg-[#0A140F] text-[#E8E8E8] flex items-center justify-center p-4 sm:p-6 font-sans">
          <div className="max-w-xl w-full bg-[#0F1B15] rounded-3xl p-6 sm:p-8 shadow-2xl border border-[#C0FD02]/25 text-center space-y-6">
            <div className="w-16 h-16 rounded-2xl bg-[#C0FD02]/15 border border-[#C0FD02]/35 text-[#C0FD02] flex items-center justify-center mx-auto shadow-xs">
              <AlertTriangle className="w-8 h-8" />
            </div>

            <div className="space-y-2">
              <h1 className="text-2xl font-black text-[#E8E8E8] tracking-tight">
                Something went wrong
              </h1>
              <p className="text-xs sm:text-sm text-[#E8E8E8]/70 leading-relaxed max-w-md mx-auto">
                {friendlyFirestore ||
                  (isChunkError
                    ? 'A newer version of this screen was loaded or your connection dropped briefly. Reload the page to fetch the latest view.'
                    : 'An unexpected interface issue occurred. Your event configurations and attendee records remain safe and saved.')}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <button
                onClick={this.handleReset}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#C0FD02] hover:bg-[#C0FD02]/90 text-[#0A140F] border border-[#C0FD02] rounded-xl text-xs font-extrabold shadow-sm transition cursor-pointer"
              >
                <Home className="w-4 h-4" />
                Return to Dashboard
              </button>

              <button
                onClick={this.handleReload}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#16231C] hover:bg-white/10 border border-white/15 text-[#E8E8E8] rounded-xl text-xs font-bold transition cursor-pointer"
              >
                <RefreshCw className="w-4 h-4 text-[#C0FD02]" />
                Reload Page
              </button>
            </div>

            <div className="pt-4 border-t border-white/10 text-left">
              <button
                type="button"
                onClick={() => this.setState((prev) => ({ showDetails: !prev.showDetails }))}
                className="w-full flex items-center justify-between text-xs font-semibold text-[#E8E8E8]/65 hover:text-[#E8E8E8] transition py-1 cursor-pointer"
              >
                <span>Technical diagnostic details</span>
                {this.state.showDetails ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </button>

              {this.state.showDetails && (
                <div className="mt-3 p-4 bg-[#0A140F] border border-white/10 text-[#E8E8E8] rounded-2xl text-[11px] font-mono overflow-x-auto space-y-3 relative">
                  <div className="flex items-center justify-between text-[#E8E8E8]/60 border-b border-white/10 pb-2">
                    <span>Error Log</span>
                    <button
                      onClick={this.handleCopyError}
                      className="inline-flex items-center gap-1 text-[10px] text-[#E8E8E8]/75 hover:text-[#C0FD02] transition cursor-pointer"
                    >
                      {this.state.copied ? (
                        <>
                          <Check className="w-3 h-3 text-[#C0FD02]" /> Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" /> Copy Log
                        </>
                      )}
                    </button>
                  </div>
                  <div className="text-red-400 font-bold whitespace-pre-wrap">
                    {this.state.error?.toString()}
                  </div>
                  {this.state.errorInfo?.componentStack && (
                    <div className="text-[#E8E8E8]/60 whitespace-pre-wrap text-[10px] leading-relaxed max-h-48 overflow-y-auto">
                      {this.state.errorInfo.componentStack}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
