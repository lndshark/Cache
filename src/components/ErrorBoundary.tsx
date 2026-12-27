import React from 'react';
import { RotateCcw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error) {
    console.error('Cache boundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      let friendly = this.state.message;
      try {
        const parsed = JSON.parse(this.state.message);
        if (parsed?.error) {
          friendly = `Unable to complete ${parsed.operationType || 'database'} action: ${parsed.error}`;
        }
      } catch {
        // plain message
      }

      return (
        <div className="min-h-screen bg-[#0D0F12] text-[#F1F3F5] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-[#151920] border border-[#252B36] rounded-xl p-6 space-y-4">
            <h1 className="font-display text-xl font-semibold text-[#F1F3F5]">Something interrupted your vault</h1>
            <p className="text-sm text-[#98A2B3] leading-relaxed break-words">{friendly}</p>
            <button
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#D99B26] text-[#0D0F12] text-sm font-semibold hover:bg-[#E6AC3C] transition-colors cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              Reload Cache
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
