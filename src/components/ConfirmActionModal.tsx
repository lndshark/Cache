import { useEffect, useState } from 'react';
import { AlertTriangle, Loader2, Trash2, X } from 'lucide-react';

interface ConfirmActionModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  /** When set, user must type this exact phrase (case-insensitive) to enable confirmation. */
  requireText?: string;
  optionalCheckboxLabel?: string;
  optionalCheckboxDefault?: boolean;
  onCancel: () => void;
  onConfirm: (options: { checkboxChecked: boolean }) => Promise<void>;
}

export function ConfirmActionModal({
  open,
  title,
  description,
  confirmLabel,
  requireText,
  optionalCheckboxLabel,
  optionalCheckboxDefault = false,
  onCancel,
  onConfirm,
}: ConfirmActionModalProps) {
  const [typed, setTyped] = useState('');
  const [checkboxChecked, setCheckboxChecked] = useState(optionalCheckboxDefault);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setTyped('');
    setCheckboxChecked(optionalCheckboxDefault);
    setBusy(false);
    setError('');
  }, [open, optionalCheckboxDefault]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onCancel]);

  if (!open) return null;

  const phraseOk =
    !requireText || typed.trim().toLowerCase() === requireText.trim().toLowerCase();

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!phraseOk || busy) return;
    setBusy(true);
    setError('');
    try {
      await onConfirm({ checkboxChecked });
      onCancel();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed. Please try again.');
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4"
      onClick={() => {
        if (!busy) onCancel();
      }}
    >
      <form
        onSubmit={(e) => void handleConfirm(e)}
        onClick={(e) => e.stopPropagation()}
        role="alertdialog"
        aria-modal="true"
        aria-label={title}
        className="w-full max-w-md rounded-xl bg-[#151920] border border-[#252B36] p-6 space-y-5 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-rose-500/12 border border-rose-500/25 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-4.5 h-4.5 text-rose-400" />
            </div>
            <div className="space-y-1">
              <h2 className="font-display text-lg font-semibold text-[#F1F3F5] leading-snug">
                {title}
              </h2>
              <p className="text-xs text-[#98A2B3] leading-relaxed">{description}</p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            aria-label="Close confirmation dialog"
            className="p-1.5 rounded-lg text-[#98A2B3] hover:text-[#F1F3F5] hover:bg-[#1C212A] disabled:opacity-40 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {optionalCheckboxLabel && (
          <label className="flex items-center gap-2.5 text-xs text-[#F1F3F5] bg-[#0D0F12] border border-[#252B36] rounded-lg px-3.5 py-2.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={checkboxChecked}
              disabled={busy}
              onChange={(e) => setCheckboxChecked(e.target.checked)}
              className="w-4 h-4 rounded accent-[#D99B26]"
            />
            <span>{optionalCheckboxLabel}</span>
          </label>
        )}

        {requireText && (
          <div className="space-y-1.5">
            <label className="block text-xs text-[#98A2B3]">
              Type <span className="font-mono font-semibold text-[#F1F3F5]">{requireText}</span> to confirm
            </label>
            <input
              type="text"
              autoFocus
              value={typed}
              disabled={busy}
              onChange={(e) => setTyped(e.target.value)}
              placeholder={requireText}
              className="w-full px-3.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm font-mono text-[#F1F3F5] placeholder:text-[#667085] focus:outline-none focus:border-rose-400"
            />
          </div>
        )}

        {error && (
          <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/25 rounded-lg px-3 py-2">
            {error}
          </p>
        )}

        <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#252B36]">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="px-4 py-2 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs font-medium text-[#F1F3F5] hover:border-[#667085] disabled:opacity-40 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!phraseOk || busy}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-500 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
            {confirmLabel}
          </button>
        </div>
      </form>
    </div>
  );
}
