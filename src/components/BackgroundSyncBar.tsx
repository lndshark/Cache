import { AlertCircle, CheckCircle2, Loader2, Pause, Play, Square, X } from 'lucide-react';
import { useMetadataSync } from './MetadataSyncContext';

interface BackgroundSyncBarProps {
  visible: boolean;
  onOpenSettings: () => void;
}

export function BackgroundSyncBar({ visible, onOpenSettings }: BackgroundSyncBarProps) {
  const {
    running,
    paused,
    currentTitle,
    waitBanner,
    stats,
    pct,
    completedNotice,
    dismissCompletedNotice,
    togglePause,
    stopSync,
  } = useMetadataSync();

  if (!visible) return null;

  if (!running && completedNotice) {
    return (
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#151920] border border-emerald-500/35 px-4 py-2.5 text-xs">
        <span className="inline-flex items-center gap-2 text-[#F1F3F5]">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          {completedNotice}
        </span>
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onOpenSettings}
            className="text-[#D99B26] hover:text-[#E6AC3C] font-medium cursor-pointer"
          >
            View log
          </button>
          <button
            type="button"
            onClick={dismissCompletedNotice}
            aria-label="Dismiss sync notice"
            className="text-[#98A2B3] hover:text-[#F1F3F5] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  }

  if (!running) return null;

  return (
    <div className="mb-5 rounded-xl bg-[#151920] border border-[#D99B26]/45 px-4 py-3 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          {waitBanner ? (
            <AlertCircle className="w-4 h-4 text-[#E6AC3C] shrink-0" />
          ) : (
            <Loader2 className={`w-4 h-4 text-[#D99B26] shrink-0 ${paused ? '' : 'animate-spin'}`} />
          )}
          <div className="min-w-0">
            <p className="text-xs font-medium text-[#F1F3F5] truncate">
              {paused
                ? 'Metadata sync paused'
                : waitBanner || `Syncing metadata: ${currentTitle || '…'}`}
            </p>
            <p className="text-[11px] font-mono tabular-nums text-[#98A2B3]">
              {stats.counted.toLocaleString()} / {stats.target.toLocaleString()} ({pct}%) ·{' '}
              <span className="text-emerald-400">{stats.updated} updated</span> · {stats.skipped} skipped
              {stats.noMatch > 0 ? ` · ${stats.noMatch} no match` : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenSettings}
            className="px-2.5 py-1.5 rounded-lg text-[11px] font-medium text-[#98A2B3] hover:text-[#F1F3F5] cursor-pointer"
          >
            Details
          </button>
          <button
            type="button"
            onClick={togglePause}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#1C212A] border border-[#2C3340] text-[11px] font-medium text-[#F1F3F5] hover:border-[#D99B26] cursor-pointer"
          >
            {paused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
            {paused ? 'Resume' : 'Pause'}
          </button>
          <button
            type="button"
            onClick={stopSync}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#1C212A] border border-[#2C3340] text-[11px] font-medium text-rose-400 hover:border-rose-400 cursor-pointer"
          >
            <Square className="w-3 h-3" />
            Stop
          </button>
        </div>
      </div>

      <div className="h-1 w-full rounded-full bg-[#0D0F12] overflow-hidden">
        <div
          className="h-full bg-[#D99B26] transition-all duration-200"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
