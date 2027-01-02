import { useEffect, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { Camera, CameraOff, Loader2, Search, Sparkles, X } from 'lucide-react';
import { ALL_COLLECTION_TYPES, COLLECTION_META, CollectionType, MetadataCandidate } from '../types';
import { CoverArtwork } from './CoverArtwork';
import { PhotoIdentifyPanel } from './PhotoIdentifyPanel';
import { parseLocationQrPayload } from '../lib/locationQr';

interface BarcodeScannerModalProps {
  open: boolean;
  defaultType: CollectionType;
  enabledCollections?: CollectionType[];
  onClose: () => void;
  onSelectCandidate: (candidate: MetadataCandidate, collectionType: CollectionType) => void;
  onUseManualBarcode: (barcode: string, collectionType: CollectionType) => void;
  onScanLocation?: (location: string) => void;
}

export function BarcodeScannerModal({
  open,
  defaultType,
  enabledCollections = ALL_COLLECTION_TYPES,
  onClose,
  onSelectCandidate,
  onUseManualBarcode,
  onScanLocation,
}: BarcodeScannerModalProps) {
  const [mode, setMode] = useState<'barcode' | 'photo'>('barcode');
  const [collectionType, setCollectionType] = useState<CollectionType>(defaultType);
  const [barcode, setBarcode] = useState('');
  const [query, setQuery] = useState('');
  const [scanning, setScanning] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [loading, setLoading] = useState(false);
  const [lookupError, setLookupError] = useState('');
  const [results, setResults] = useState<MetadataCandidate[]>([]);
  const scannerRef = useRef<Html5Qrcode | null>(null);

  useEffect(() => {
    setCollectionType(
      enabledCollections.includes(defaultType)
        ? defaultType
        : enabledCollections[0] || 'books'
    );
  }, [defaultType, enabledCollections]);

  const stopCamera = async () => {
    const inst = scannerRef.current;
    scannerRef.current = null;
    if (inst) {
      try {
        if (inst.isScanning) await inst.stop();
        inst.clear();
      } catch {
        // ignore stop race
      }
    }
    setScanning(false);
  };

  useEffect(() => {
    if (!open) {
      stopCamera();
      setMode('barcode');
      setResults([]);
      setLookupError('');
      setCameraError('');
    }
    return () => {
      stopCamera();
    };
  }, [open]);

  const runLookup = async (codeOverride?: string, queryOverride?: string) => {
    const targetCode = (codeOverride ?? barcode).trim();
    const targetQuery = (queryOverride ?? query).trim();
    if (!targetCode && !targetQuery) return;

    const detectedLocation = parseLocationQrPayload(targetCode || targetQuery);
    if (detectedLocation && onScanLocation) {
      await stopCamera();
      setBarcode('');
      setQuery('');
      onScanLocation(detectedLocation);
      return;
    }

    setLoading(true);
    setLookupError('');
    setResults([]);
    try {
      const params = new URLSearchParams({ type: collectionType });
      if (targetCode) params.set('barcode', targetCode);
      if (targetQuery) params.set('q', targetQuery);
      const res = await fetch(`/api/metadata/lookup?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) {
        setLookupError(data?.error || 'Metadata lookup failed.');
        return;
      }
      setResults(Array.isArray(data?.results) ? data.results : []);
      if (!data?.results?.length) {
        setLookupError('No matches found. You can still add this barcode manually.');
      }
    } catch {
      setLookupError('Offline or unable to reach metadata lookup service.');
    } finally {
      setLoading(false);
    }
  };

  const startCamera = async () => {
    setCameraError('');
    try {
      await stopCamera();
      const scanner = new Html5Qrcode('foliovault-qr-reader');
      scannerRef.current = scanner;
      setScanning(true);
      await scanner.start(
        { facingMode: 'environment' },
        {
          fps: 10,
          qrbox: (viewfinderWidth, viewfinderHeight) => {
            const minEdge = Math.min(viewfinderWidth, viewfinderHeight);
            const size = Math.max(160, Math.min(260, Math.floor(minEdge * 0.72)));
            return { width: size, height: size };
          },
        },
        async (decodedText) => {
          const clean = decodedText.trim();
          const detectedLocation = parseLocationQrPayload(clean);
          await stopCamera();
          if (detectedLocation && onScanLocation) {
            onScanLocation(detectedLocation);
            return;
          }
          setBarcode(clean);
          await runLookup(clean, '');
        },
        () => {
          // frame scan miss is normal
        }
      );
    } catch {
      setScanning(false);
      setCameraError(
        'Camera access was unavailable or denied. Enter an ISBN, UPC, or title below instead.'
      );
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Scan barcode and lookup metadata"
    >
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-[#151920] border border-[#252B36] rounded-xl p-6 space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#F1F3F5]">
              {mode === 'barcode' ? 'Scan Barcode & Lookup' : 'Identify Item from Photo'}
            </h2>
            <p className="text-sm text-[#98A2B3] mt-0.5">
              {mode === 'barcode'
                ? 'Scan an ISBN, UPC, EAN, or a storage location QR label to view its contents.'
                : 'No barcode handy? Upload or snap a cover, spine, disc, or label photo.'}
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close scanner"
            className="p-2 rounded-lg text-[#98A2B3] hover:text-[#F1F3F5] hover:bg-[#1C212A] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="flex items-center gap-1 p-1 bg-[#0D0F12] border border-[#252B36] rounded-lg">
          <button
            type="button"
            onClick={() => setMode('barcode')}
            className={`flex-1 inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              mode === 'barcode'
                ? 'bg-[#1C212A] text-[#F1F3F5] border border-[#2C3340]'
                : 'text-[#98A2B3] hover:text-[#F1F3F5]'
            }`}
          >
            <Search className="w-3.5 h-3.5 text-[#D99B26]" />
            Barcode & Search
          </button>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              setMode('photo');
            }}
            className={`flex-1 inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              mode === 'photo'
                ? 'bg-[#1C212A] text-[#F1F3F5] border border-[#2C3340]'
                : 'text-[#98A2B3] hover:text-[#F1F3F5]'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-[#D99B26]" />
            Identify from Photo
          </button>
        </div>

        {mode === 'photo' ? (
          <PhotoIdentifyPanel
            defaultHint={collectionType}
            enabledCollections={enabledCollections}
            onSelectCandidate={(candidate, detectedType) => {
              onSelectCandidate(candidate, detectedType);
            }}
          />
        ) : (
          <>
        {/* Collection Type Segmented Selector */}
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#0D0F12] border border-[#252B36] rounded-lg">
          {enabledCollections.map((t) => (
            <button
              key={t}
              onClick={() => setCollectionType(t)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                collectionType === t
                  ? 'bg-[#D99B26] text-[#0D0F12]'
                  : 'text-[#98A2B3] hover:text-[#F1F3F5]'
              }`}
            >
              {COLLECTION_META[t].label}
            </button>
          ))}
        </div>

        {/* Camera viewport */}
        <div className="rounded-xl bg-[#0D0F12] border border-[#252B36] overflow-hidden">
          <div id="foliovault-qr-reader" className={scanning ? 'min-h-[220px] w-full' : 'hidden'} />
          {!scanning && (
            <div className="p-6 flex flex-col sm:flex-row items-center justify-between gap-4">
              <div className="space-y-1 text-center sm:text-left">
                <p className="text-sm font-medium text-[#F1F3F5]">Live camera scanner</p>
                <p className="text-xs text-[#98A2B3]">
                  Supports ISBN-13, UPC-A, EAN-13, and QR labels.
                </p>
              </div>
              <button
                onClick={startCamera}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#1C212A] border border-[#2C3340] text-sm font-medium text-[#F1F3F5] hover:border-[#D99B26] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Camera className="w-4 h-4 text-[#D99B26]" />
                Start Camera
              </button>
            </div>
          )}
          {scanning && (
            <div className="px-4 py-3 flex items-center justify-between border-t border-[#252B36]">
              <span className="text-xs text-[#98A2B3]">Point camera at barcode or location QR label…</span>
              <button
                onClick={stopCamera}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1C212A] text-xs font-medium text-[#F1F3F5] hover:bg-[#252B36] cursor-pointer"
              >
                <CameraOff className="w-3.5 h-3.5" />
                Stop
              </button>
            </div>
          )}
        </div>

        {cameraError && (
          <p className="text-xs text-[#E6AC3C] bg-[#D99B26]/10 border border-[#D99B26]/30 rounded-lg px-3 py-2">
            {cameraError}
          </p>
        )}

        {/* Manual Barcode / Search Form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            runLookup();
          }}
          className="grid grid-cols-1 sm:grid-cols-12 gap-3"
        >
          <input
            type="text"
            value={barcode}
            onChange={(e) => setBarcode(e.target.value)}
            placeholder="ISBN / UPC / location QR link"
            className="sm:col-span-5 px-3.5 py-2.5 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm font-mono text-[#F1F3F5] placeholder:text-[#667085] focus:outline-none focus:border-[#D99B26]"
          />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Search ${COLLECTION_META[collectionType].label.toLowerCase()} title…`}
            className="sm:col-span-5 px-3.5 py-2.5 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm text-[#F1F3F5] placeholder:text-[#667085] focus:outline-none focus:border-[#D99B26]"
          />
          <button
            type="submit"
            disabled={loading || (!barcode.trim() && !query.trim())}
            className="sm:col-span-2 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#D99B26] text-[#0D0F12] text-sm font-semibold hover:bg-[#E6AC3C] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
            Lookup
          </button>
        </form>

        {/* Results */}
        {lookupError && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg bg-[#1C212A] border border-[#252B36] px-4 py-3">
            <p className="text-xs text-[#98A2B3]">{lookupError}</p>
            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => {
                  stopCamera();
                  setMode('photo');
                }}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#D99B26] hover:text-[#E6AC3C] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Try photo lookup
              </button>
              {barcode.trim() && (
                <button
                  onClick={() => onUseManualBarcode(barcode.trim(), collectionType)}
                  className="text-xs font-medium text-[#98A2B3] hover:text-[#F1F3F5] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Add manually
                </button>
              )}
            </div>
          </div>
        )}

        {results.length > 0 && (
          <div className="space-y-2.5">
            <p className="text-xs font-medium text-[#98A2B3]">
              Select a match to pre-fill item details
            </p>
            <div className="divide-y divide-[#252B36] border border-[#252B36] rounded-xl overflow-hidden bg-[#0D0F12]">
              {results.map((r, idx) => (
                <button
                  key={`${r.title}-${idx}`}
                  onClick={() => onSelectCandidate(r, collectionType)}
                  className="w-full text-left flex items-center gap-4 p-3 hover:bg-[#1C212A] transition-colors cursor-pointer"
                >
                  <div className="w-12 shrink-0 rounded overflow-hidden">
                    <CoverArtwork
                      title={r.title}
                      creator={r.creator}
                      collectionType={collectionType}
                      coverUrl={r.coverUrl}
                      aspect={collectionType === 'music' ? 'square' : 'portrait'}
                    />
                  </div>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p className="text-sm font-semibold text-[#F1F3F5] truncate">{r.title}</p>
                    <p className="text-xs text-[#98A2B3] truncate">
                      {[r.creator, r.releaseYear, r.format].filter(Boolean).join(' · ') || 'No additional details'}
                    </p>
                    <p className="text-[11px] text-[#667085]">
                      {r.metadataSource}
                      {r.barcode ? ` · ${r.barcode}` : ''}
                    </p>
                  </div>
                  <span className="text-xs font-semibold text-[#D99B26] whitespace-nowrap shrink-0">
                    Use
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
          </>
        )}
      </div>
    </div>
  );
}
