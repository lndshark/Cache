import { useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  ImagePlus,
  Loader2,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { ALL_COLLECTION_TYPES, COLLECTION_META, CollectionType, MetadataCandidate } from '../types';
import { CoverArtwork } from './CoverArtwork';

interface AiIdentificationResult {
  collectionType: CollectionType;
  confidence: 'high' | 'medium' | 'low';
  summary: string;
  searchQuery: string;
  title: string;
  subtitle: string;
  creator: string;
  publisher: string;
  releaseYear?: number;
  format: string;
  genre: string;
  barcode: string;
  issueNumber: string;
  notes: string;
}

interface IdentifyApiResponse {
  identification: AiIdentificationResult;
  aiCandidate: MetadataCandidate | null;
  catalogMatches: MetadataCandidate[];
}

interface PhotoIdentifyPanelProps {
  defaultHint?: 'auto' | CollectionType;
  enabledCollections?: CollectionType[];
  onSelectCandidate: (candidate: MetadataCandidate, collectionType: CollectionType) => void;
  compact?: boolean;
}

const ACCEPTED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_INPUT_BYTES = 15 * 1024 * 1024;
const MAX_DIMENSION = 1280;

async function compressImageToJpeg(file: File): Promise<{
  dataUrl: string;
  base64: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
}> {
  if (!ACCEPTED_TYPES.has(file.type)) {
    throw new Error('Please choose a JPEG, PNG, or WebP image.');
  }
  if (file.size > MAX_INPUT_BYTES) {
    throw new Error('Please choose an image smaller than 15 MB.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read that image file.'));
      el.src = objectUrl;
    });

    const scale = Math.min(1, MAX_DIMENSION / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
    const height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Unable to process image in this browser.');
    }
    ctx.fillStyle = '#0D0F12';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const dataUrl = canvas.toDataURL('image/jpeg', 0.84);
    const base64 = dataUrl.replace(/^data:image\/jpeg;base64,/, '');
    return { dataUrl, base64, mimeType: 'image/jpeg' };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function PhotoIdentifyPanel({
  defaultHint = 'auto',
  enabledCollections = ALL_COLLECTION_TYPES,
  onSelectCandidate,
  compact = false,
}: PhotoIdentifyPanelProps) {
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  const [collectionHint, setCollectionHint] = useState<'auto' | CollectionType>(defaultHint);
  const [previewUrl, setPreviewUrl] = useState('');
  const [payload, setPayload] = useState<{
    base64: string;
    mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<IdentifyApiResponse | null>(null);

  const handleFileSelected = async (file: File | undefined | null) => {
    if (!file) return;
    setError('');
    setResult(null);
    try {
      const processed = await compressImageToJpeg(file);
      setPreviewUrl(processed.dataUrl);
      setPayload({ base64: processed.base64, mimeType: processed.mimeType });
      await runIdentify(processed.base64, processed.mimeType, collectionHint);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load image.');
    }
  };

  const runIdentify = async (
    base64: string,
    mimeType: 'image/jpeg' | 'image/png' | 'image/webp',
    hint: 'auto' | CollectionType
  ) => {
    setAnalyzing(true);
    setError('');
    setResult(null);
    try {
      const res = await fetch('/api/metadata/identify-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: base64,
          mimeType,
          collectionHint: hint,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || 'Could not identify this photo.');
        return;
      }
      setResult(data as IdentifyApiResponse);
    } catch {
      setError('Unable to reach the image lookup service. Please try again.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleReset = () => {
    setPreviewUrl('');
    setPayload(null);
    setResult(null);
    setError('');
    if (uploadInputRef.current) uploadInputRef.current.value = '';
    if (cameraInputRef.current) cameraInputRef.current.value = '';
  };

  const confidenceStyle =
    result?.identification.confidence === 'high'
      ? 'text-emerald-400'
      : result?.identification.confidence === 'medium'
        ? 'text-[#E6AC3C]'
        : 'text-rose-400';

  const confidenceLabel =
    result?.identification.confidence === 'high'
      ? 'High confidence'
      : result?.identification.confidence === 'medium'
        ? 'Medium confidence'
        : 'Low confidence';

  const handleUseCatalogMatch = (match: MetadataCandidate) => {
    const idType = result?.identification.collectionType || 'books';
    const merged: MetadataCandidate = {
      ...match,
      notes: match.notes || result?.identification.notes || undefined,
    };
    onSelectCandidate(merged, idType);
  };

  return (
    <div className="space-y-4">
      {/* Hidden file inputs */}
      <input
        ref={uploadInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => handleFileSelected(e.target.files?.[0])}
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => handleFileSelected(e.target.files?.[0])}
      />

      {/* Collection hint selector */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-[#98A2B3]">Collection hint</span>
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#0D0F12] border border-[#252B36] rounded-lg">
          {(['auto', ...enabledCollections] as Array<'auto' | CollectionType>).map((opt) => (
            <button
              key={opt}
              type="button"
              disabled={analyzing}
              onClick={() => setCollectionHint(opt)}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                collectionHint === opt
                  ? 'bg-[#D99B26] text-[#0D0F12]'
                  : 'text-[#98A2B3] hover:text-[#F1F3F5]'
              }`}
            >
              {opt === 'auto' ? 'Auto' : COLLECTION_META[opt].label}
            </button>
          ))}
        </div>
      </div>

      {/* Drop zone or preview */}
      {!previewUrl ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            handleFileSelected(e.dataTransfer.files?.[0]);
          }}
          className={`rounded-xl border border-dashed transition-colors bg-[#0D0F12] ${
            compact ? 'p-5' : 'p-7'
          } text-center space-y-4 ${
            dragging ? 'border-[#D99B26] bg-[#D99B26]/5' : 'border-[#2C3340]'
          }`}
        >
          <div className="w-11 h-11 rounded-xl bg-[#151920] border border-[#252B36] mx-auto flex items-center justify-center">
            <Sparkles className="w-5 h-5 text-[#D99B26]" />
          </div>
          <div className="space-y-1">
            <p className="text-sm font-medium text-[#F1F3F5]">
              Snap or upload a cover, spine, disc, or label photo
            </p>
            <p className="text-xs text-[#98A2B3]">
              Useful when an ISBN or UPC is missing, covered by a sticker, or worn off.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => cameraInputRef.current?.click()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#D99B26] text-[#0D0F12] text-xs font-semibold hover:bg-[#E6AC3C] transition-colors cursor-pointer"
            >
              <Camera className="w-4 h-4" />
              Take Photo
            </button>
            <button
              type="button"
              onClick={() => uploadInputRef.current?.click()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs font-medium text-[#F1F3F5] hover:border-[#D99B26] transition-colors cursor-pointer"
            >
              <ImagePlus className="w-4 h-4 text-[#D99B26]" />
              Upload Image
            </button>
          </div>
          <p className="text-[11px] text-[#667085]">
            JPEG, PNG, or WebP · resized automatically before upload
          </p>
        </div>
      ) : (
        <div className="rounded-xl bg-[#0D0F12] border border-[#252B36] p-4 flex flex-col sm:flex-row gap-4 items-start">
          <img
            src={previewUrl}
            alt="Uploaded item preview"
            className="w-24 h-32 object-cover rounded-lg border border-[#252B36] shrink-0 bg-[#151920]"
          />
          <div className="flex-1 min-w-0 space-y-3 w-full">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-medium text-[#F1F3F5]">
                {analyzing ? 'Identifying item and checking catalogs…' : 'Photo ready'}
              </p>
              <button
                type="button"
                disabled={analyzing}
                onClick={handleReset}
                className="inline-flex items-center gap-1.5 text-xs text-[#98A2B3] hover:text-[#F1F3F5] disabled:opacity-40 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Choose another
              </button>
            </div>

            {analyzing ? (
              <div className="flex items-center gap-2.5 text-xs text-[#E6AC3C] py-2">
                <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                Reading visible text, artwork, and edition details…
              </div>
            ) : (
              payload && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => runIdentify(payload.base64, payload.mimeType, collectionHint)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs font-medium text-[#F1F3F5] hover:border-[#D99B26] transition-colors cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[#D99B26]" />
                    Re-analyze Photo
                  </button>
                  <button
                    type="button"
                    onClick={() => cameraInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs text-[#98A2B3] hover:text-[#F1F3F5] cursor-pointer"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    Retake
                  </button>
                </div>
              )
            )}
          </div>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-lg bg-rose-500/10 border border-rose-500/25 px-3.5 py-2.5 text-xs text-rose-400">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* Results */}
      {result && !analyzing && (
        <div className="space-y-4">
          {/* AI Identification Summary */}
          <div className="rounded-xl bg-[#0D0F12] border border-[#252B36] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs">
                <Sparkles className="w-3.5 h-3.5 text-[#D99B26]" />
                <span className="font-semibold text-[#F1F3F5]">
                  Detected {COLLECTION_META[result.identification.collectionType].singular}
                </span>
                <span className={`font-medium ${confidenceStyle}`}>{confidenceLabel}</span>
              </div>
              {result.aiCandidate && (
                <button
                  type="button"
                  onClick={() =>
                    onSelectCandidate(
                      result.aiCandidate as MetadataCandidate,
                      result.identification.collectionType
                    )
                  }
                  className="px-3 py-1.5 rounded-lg bg-[#D99B26] text-[#0D0F12] text-xs font-semibold hover:bg-[#E6AC3C] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  Use AI Match
                </button>
              )}
            </div>

            {result.identification.title ? (
              <div className="space-y-1">
                <p className="text-sm font-semibold text-[#F1F3F5]">
                  {result.identification.title}
                  {result.identification.subtitle ? (
                    <span className="text-[#98A2B3] font-normal">
                      {' '}
                      — {result.identification.subtitle}
                    </span>
                  ) : null}
                </p>
                <p className="text-xs text-[#98A2B3]">
                  {[
                    result.identification.creator,
                    result.identification.publisher,
                    result.identification.releaseYear || '',
                    result.identification.format,
                  ]
                    .filter(Boolean)
                    .join(' · ') || 'Partial details extracted'}
                </p>
                {result.identification.barcode && (
                  <p className="text-[11px] font-mono text-[#667085]">
                    Code read: {result.identification.barcode}
                  </p>
                )}
              </div>
            ) : null}

            {result.identification.summary && (
              <p className="text-xs text-[#98A2B3] leading-relaxed">
                {result.identification.summary}
              </p>
            )}
          </div>

          {/* Verified Catalog Matches */}
          {result.catalogMatches.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-medium text-[#98A2B3]">
                Verified catalog matches with cover artwork
              </p>
              <div className="divide-y divide-[#252B36] border border-[#252B36] rounded-xl overflow-hidden bg-[#0D0F12]">
                {result.catalogMatches.map((match, idx) => (
                  <button
                    key={`${match.title}-${idx}`}
                    type="button"
                    onClick={() => handleUseCatalogMatch(match)}
                    className="w-full text-left flex items-center gap-3.5 p-3 hover:bg-[#1C212A] transition-colors cursor-pointer"
                  >
                    <div className="w-11 shrink-0 rounded overflow-hidden">
                      <CoverArtwork
                        title={match.title}
                        creator={match.creator}
                        collectionType={result.identification.collectionType}
                        coverUrl={match.coverUrl}
                        aspect={result.identification.collectionType === 'music' ? 'square' : 'portrait'}
                      />
                    </div>
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="text-sm font-semibold text-[#F1F3F5] truncate">{match.title}</p>
                      <p className="text-xs text-[#98A2B3] truncate">
                        {[match.creator, match.releaseYear, match.format].filter(Boolean).join(' · ') ||
                          'No additional details'}
                      </p>
                      <p className="text-[11px] text-[#667085]">
                        {match.metadataSource}
                        {match.barcode ? ` · ${match.barcode}` : ''}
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
        </div>
      )}
    </div>
  );
}
