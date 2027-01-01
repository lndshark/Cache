import { useEffect, useState } from 'react';
import { CreditCard, RotateCw, X, ZoomIn, ZoomOut } from 'lucide-react';
import { isValidCoverUrl } from '../types';
import { getTcdbAlternateImageUrl, isExternalTcdbImageUrl } from '../lib/cardImport';

interface CardImageLightboxProps {
  open: boolean;
  title: string;
  subtitle?: string;
  frontUrl?: string;
  backUrl?: string;
  initialFlipped?: boolean;
  onFlippedChange?: (flipped: boolean) => void;
  onClose: () => void;
}

function LightboxFace({
  url,
  alt,
  sideLabel,
}: {
  url: string;
  alt: string;
  sideLabel: 'Front' | 'Back';
}) {
  const [activeUrl, setActiveUrl] = useState(url);
  const [triedFallback, setTriedFallback] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setActiveUrl(url);
    setTriedFallback(false);
    setFailed(false);
  }, [url]);

  const isTcdb = isExternalTcdbImageUrl(url);
  const canShow = Boolean(activeUrl && isValidCoverUrl(activeUrl) && !failed);

  if (!canShow) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center gap-3 p-8 text-center bg-gradient-to-br from-[#2D1824] via-[#19161E] to-[#111318] border border-[#252B36] rounded-2xl">
        <CreditCard className="w-10 h-10 text-[#98A2B3]/70" />
        <p className="font-display text-base font-semibold text-[#F1F3F5]">{alt}</p>
        <p className="text-xs text-[#98A2B3]">
          {failed && isTcdb
            ? 'TCDB blocked direct image loading. Save it locally via Edit to inspect at full size.'
            : `${sideLabel} image could not be displayed.`}
        </p>
      </div>
    );
  }

  return (
    <div className="w-full h-full flex items-center justify-center bg-[#0D0F12] rounded-2xl overflow-hidden shadow-[0_28px_70px_-20px_rgba(0,0,0,0.85)]">
      <img
        src={activeUrl}
        alt={alt}
        referrerPolicy="no-referrer"
        draggable={false}
        onError={() => {
          if (!triedFallback && isTcdb) {
            const next = getTcdbAlternateImageUrl(activeUrl);
            if (next && next !== activeUrl) {
              setTriedFallback(true);
              setActiveUrl(next);
              return;
            }
          }
          setFailed(true);
        }}
        className="w-full h-full object-contain select-none"
      />
    </div>
  );
}

export function CardImageLightbox({
  open,
  title,
  subtitle,
  frontUrl,
  backUrl,
  initialFlipped = false,
  onFlippedChange,
  onClose,
}: CardImageLightboxProps) {
  const validFront = frontUrl && isValidCoverUrl(frontUrl.trim()) ? frontUrl.trim() : '';
  const validBack = backUrl && isValidCoverUrl(backUrl.trim()) ? backUrl.trim() : '';
  const hasBothSides = Boolean(validFront && validBack);
  const onlySide: 'front' | 'back' = validFront ? 'front' : 'back';

  const [flipped, setFlipped] = useState(hasBothSides ? initialFlipped : onlySide === 'back');
  const [zoomed, setZoomed] = useState(false);

  useEffect(() => {
    if (!open) return;
    setFlipped(hasBothSides ? initialFlipped : onlySide === 'back');
    setZoomed(false);
  }, [open, initialFlipped, hasBothSides, onlySide]);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  const setSide = (nextFlipped: boolean) => {
    if (!hasBothSides) return;
    setFlipped(nextFlipped);
    onFlippedChange?.(nextFlipped);
  };

  const toggleFlip = () => {
    if (!hasBothSides) return;
    setSide(!flipped);
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      } else if (hasBothSides && (e.key === 'f' || e.key === 'F' || e.key === ' ')) {
        e.preventDefault();
        e.stopPropagation();
        setFlipped((prev) => {
          const next = !prev;
          onFlippedChange?.(next);
          return next;
        });
      } else if (hasBothSides && e.key === 'ArrowLeft') {
        e.preventDefault();
        e.stopPropagation();
        setFlipped(false);
        onFlippedChange?.(false);
      } else if (hasBothSides && e.key === 'ArrowRight') {
        e.preventDefault();
        e.stopPropagation();
        setFlipped(true);
        onFlippedChange?.(true);
      } else if (e.key === 'z' || e.key === 'Z') {
        e.preventDefault();
        e.stopPropagation();
        setZoomed((z) => !z);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, hasBothSides, onClose, onFlippedChange]);

  if (!open || (!validFront && !validBack)) return null;

  const currentSideLabel: 'Front' | 'Back' = hasBothSides
    ? flipped
      ? 'Back'
      : 'Front'
    : onlySide === 'back'
      ? 'Back'
      : 'Front';

  return (
    <div
      className="fixed inset-0 z-[80] flex flex-col bg-[#080A0D]/92 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={`Enlarged view of ${title}`}
      onClick={onClose}
    >
      {/* Top header */}
      <div
        className="flex items-center justify-between gap-4 px-5 py-3.5 border-b border-[#252B36]/80 bg-[#0D0F12]/80 shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0">
          <p className="text-xs text-[#98A2B3] truncate">
            <span>{currentSideLabel}</span>
            {subtitle ? (
              <>
                <span aria-hidden="true"> · </span>
                <span>{subtitle}</span>
              </>
            ) : null}
          </p>
          <h2 className="font-display text-base font-semibold text-[#F1F3F5] truncate">
            {title}
          </h2>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close enlarged card view"
          className="inline-flex items-center justify-center w-10 h-10 rounded-lg border border-[#252B36] bg-[#151920] text-[#98A2B3] hover:text-[#F1F3F5] hover:border-[#D99B26]/60 transition-colors shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D99B26]"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Center card stage */}
      <div
        className={`flex-1 min-h-0 flex items-center justify-center p-5 sm:p-8 ${
          zoomed ? 'overflow-auto items-start sm:items-center' : 'overflow-hidden'
        }`}
      >
        <div
          className={`relative shrink-0 transition-transform duration-300 ease-out [perspective:1400px] ${
            zoomed
              ? 'w-[min(92vw,720px)] h-[min(128vw,1008px)] cursor-zoom-out'
              : 'w-[min(86vw,54vh,460px)] aspect-[2.5/3.5] max-h-full'
          } ${hasBothSides && !zoomed ? 'cursor-pointer' : ''}`}
          onClick={(e) => {
            e.stopPropagation();
            if (zoomed) {
              setZoomed(false);
            } else if (hasBothSides) {
              toggleFlip();
            } else {
              setZoomed(true);
            }
          }}
        >
          {hasBothSides ? (
            <div
              className={`relative w-full h-full transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] [transform-style:preserve-3d] ${
                flipped ? '[transform:rotateY(180deg)]' : ''
              }`}
            >
              <div className="absolute inset-0 rounded-2xl border border-[#2C3340] bg-[#0D0F12] [backface-visibility:hidden] overflow-hidden">
                <LightboxFace
                  url={validFront}
                  alt={`${title} — Front`}
                  sideLabel="Front"
                />
              </div>
              <div className="absolute inset-0 rounded-2xl border border-[#D99B26]/60 bg-[#0D0F12] [backface-visibility:hidden] [transform:rotateY(180deg)] overflow-hidden">
                <LightboxFace
                  url={validBack}
                  alt={`${title} — Back`}
                  sideLabel="Back"
                />
              </div>
            </div>
          ) : (
            <div className="w-full h-full rounded-2xl border border-[#2C3340] bg-[#0D0F12] overflow-hidden">
              <LightboxFace
                url={validFront || validBack}
                alt={`${title} — ${currentSideLabel}`}
                sideLabel={currentSideLabel}
              />
            </div>
          )}
        </div>
      </div>

      {/* Bottom controls */}
      <div
        className="flex flex-wrap items-center justify-center gap-3 px-5 py-3.5 border-t border-[#252B36]/80 bg-[#0D0F12]/80 shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        {hasBothSides && (
          <div className="inline-flex items-center p-1 rounded-lg bg-[#151920] border border-[#252B36]">
            <button
              type="button"
              onClick={() => setSide(false)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                !flipped
                  ? 'bg-[#D99B26] text-[#0D0F12]'
                  : 'text-[#98A2B3] hover:text-[#F1F3F5]'
              }`}
            >
              Front
            </button>
            <button
              type="button"
              onClick={() => setSide(true)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                flipped
                  ? 'bg-[#D99B26] text-[#0D0F12]'
                  : 'text-[#98A2B3] hover:text-[#F1F3F5]'
              }`}
            >
              Back
            </button>
          </div>
        )}

        {hasBothSides && (
          <button
            type="button"
            onClick={toggleFlip}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs font-semibold text-[#F1F3F5] hover:border-[#D99B26] hover:text-[#E6AC3C] transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D99B26]"
          >
            <RotateCw
              className={`w-3.5 h-3.5 text-[#D99B26] transition-transform duration-300 ${
                flipped ? 'rotate-180' : ''
              }`}
            />
            {flipped ? 'Flip to Front' : 'Flip to Back'}
          </button>
        )}

        <button
          type="button"
          onClick={() => setZoomed((z) => !z)}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs font-medium text-[#F1F3F5] hover:border-[#D99B26] hover:text-[#E6AC3C] transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D99B26]"
        >
          {zoomed ? (
            <>
              <ZoomOut className="w-3.5 h-3.5 text-[#D99B26]" />
              Fit
            </>
          ) : (
            <>
              <ZoomIn className="w-3.5 h-3.5 text-[#D99B26]" />
              Zoom
            </>
          )}
        </button>
      </div>
    </div>
  );
}
