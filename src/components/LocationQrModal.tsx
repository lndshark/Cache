import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  MapPin,
  Printer,
  X,
} from 'lucide-react';
import {
  COLLECTION_META,
  CollectionItem,
  CollectionType,
  CurrencyCode,
  formatMoney,
} from '../types';
import {
  buildLocationQrPayload,
  downloadLocationLabelPng,
  generateLocationQrDataUrl,
} from '../lib/locationQr';

interface LocationQrModalProps {
  location: string | null;
  items: CollectionItem[];
  currency: CurrencyCode;
  onClose: () => void;
  onViewContents: (location: string) => void;
}

export function LocationQrModal({
  location,
  items,
  currency,
  onClose,
  onViewContents,
}: LocationQrModalProps) {
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');

  const locItems = useMemo(() => {
    if (!location) return [];
    const target = location.trim().toLowerCase();
    return items.filter(
      (i) => i.status !== 'sold' && (i.location || '').trim().toLowerCase() === target
    );
  }, [items, location]);

  const stats = useMemo(() => {
    const units = locItems.reduce((sum, i) => sum + (i.quantity || 1), 0);
    const totalValue = locItems.reduce((sum, i) => sum + i.currentValue * (i.quantity || 1), 0);
    const counts = new Map<CollectionType, number>();
    for (const item of locItems) {
      counts.set(item.collectionType, (counts.get(item.collectionType) || 0) + (item.quantity || 1));
    }
    const breakdown = Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([type, count]) => `${COLLECTION_META[type].label}: ${count}`);
    return { units, totalValue, breakdown };
  }, [locItems]);

  const payload = useMemo(
    () => (location ? buildLocationQrPayload(location) : ''),
    [location]
  );

  useEffect(() => {
    if (!location || !payload) {
      setQrDataUrl('');
      setError('');
      setCopied(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError('');
    setCopied(false);
    generateLocationQrDataUrl(payload, { width: 420, margin: 2 })
      .then((du) => {
        if (!cancelled) setQrDataUrl(du);
      })
      .catch(() => {
        if (!cancelled) setError('Could not generate QR code for this location.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [location, payload]);

  useEffect(() => {
    if (!location) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [location, onClose]);

  if (!location) return null;

  const handleCopy = async () => {
    if (!payload) return;
    try {
      await navigator.clipboard.writeText(payload);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setError('Clipboard unavailable. Select and copy the link manually.');
    }
  };

  const handleDownload = async () => {
    if (!payload) return;
    setDownloading(true);
    setError('');
    try {
      await downloadLocationLabelPng(location, stats.units, payload);
    } catch {
      setError('Could not export PNG label.');
    } finally {
      setDownloading(false);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 print:hidden"
        role="dialog"
        aria-modal="true"
        aria-label={`QR code for ${location}`}
        onClick={onClose}
      >
        <div
          className="w-full max-w-md rounded-xl bg-[#151920] border border-[#252B36] p-6 space-y-5"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0 space-y-1">
              <p className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#D99B26]">
                <MapPin className="w-3.5 h-3.5 shrink-0" />
                Storage Location Label
              </p>
              <h2 className="font-display text-lg font-semibold text-[#F1F3F5] break-words">
                {location}
              </h2>
              <p className="text-xs text-[#98A2B3] font-mono tabular-nums">
                {stats.units.toLocaleString()} item{stats.units === 1 ? '' : 's'}
                {stats.totalValue > 0 ? ` · ${formatMoney(stats.totalValue, currency)}` : ''}
              </p>
              {stats.breakdown.length > 0 && (
                <p className="text-[11px] text-[#667085] truncate">
                  {stats.breakdown.join(' · ')}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close QR label dialog"
              className="p-2 rounded-lg text-[#98A2B3] hover:text-[#F1F3F5] hover:bg-[#1C212A] transition-colors shrink-0 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="rounded-xl bg-white p-5 flex flex-col items-center justify-center gap-2 border border-[#252B36]">
            {loading ? (
              <div className="w-[220px] h-[220px] flex items-center justify-center">
                <Loader2 className="w-6 h-6 animate-spin text-[#0D0F12]" />
              </div>
            ) : qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt={`QR code for storage location ${location}`}
                className="w-[220px] h-[220px] object-contain"
              />
            ) : (
              <div className="w-[220px] h-[220px] flex items-center justify-center text-xs text-rose-600 text-center px-4">
                {error || 'Unable to generate QR code.'}
              </div>
            )}
            <p className="text-[11px] font-medium text-[#475467] text-center">
              Scan with your phone camera or Cache Scanner to list contents
            </p>
          </div>

          <div className="flex items-center gap-2 rounded-lg bg-[#0D0F12] border border-[#252B36] px-3 py-2">
            <span className="flex-1 min-w-0 truncate font-mono text-[11px] text-[#98A2B3]">
              {payload}
            </span>
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-[#D99B26] hover:text-[#E6AC3C] whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>

          {error && qrDataUrl && (
            <p className="text-xs text-rose-400">{error}</p>
          )}

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => void handleDownload()}
              disabled={!qrDataUrl || downloading}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs font-medium text-[#F1F3F5] hover:border-[#D99B26] disabled:opacity-50 transition-colors cursor-pointer"
            >
              {downloading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#D99B26]" />
              ) : (
                <Download className="w-3.5 h-3.5 text-[#D99B26]" />
              )}
              Download PNG
            </button>
            <button
              type="button"
              onClick={handlePrint}
              disabled={!qrDataUrl}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs font-medium text-[#F1F3F5] hover:border-[#D99B26] disabled:opacity-50 transition-colors cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5 text-[#D99B26]" />
              Print Label
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              onClose();
              onViewContents(location);
            }}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#D99B26] hover:bg-[#E6AC3C] text-[#0D0F12] text-sm font-semibold transition-colors cursor-pointer"
          >
            <ExternalLink className="w-4 h-4" />
            View Location Contents
          </button>
        </div>
      </div>

      {/* Dedicated print-only sticker */}
      {qrDataUrl && (
        <div className="hidden print:flex fixed inset-0 z-[100] bg-white items-start justify-center p-10">
          <div className="w-[320px] border-4 border-[#0D0F12] rounded-xl p-6 text-center bg-white text-[#0D0F12] space-y-3">
            <p className="text-[11px] font-semibold tracking-widest uppercase text-[#475467]">
              Cache · Storage Location
            </p>
            <img
              src={qrDataUrl}
              alt={`QR code for ${location}`}
              className="w-[220px] h-[220px] mx-auto"
            />
            <p className="text-xl font-bold leading-tight break-words">{location}</p>
            <p className="text-xs text-[#475467]">
              {stats.units.toLocaleString()} item{stats.units === 1 ? '' : 's'} · Scan to view contents
            </p>
          </div>
        </div>
      )}
    </>
  );
}
