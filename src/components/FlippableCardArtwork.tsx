import { useState } from 'react';
import { RotateCw } from 'lucide-react';
import { CollectionItem, isValidCoverUrl } from '../types';
import { CoverArtwork } from './CoverArtwork';

interface FlippableCardArtworkProps {
  item: CollectionItem;
  aspect?: 'portrait' | 'square';
  className?: string;
  flipped?: boolean;
  onToggleFlip?: () => void;
  compactButton?: boolean;
}

export function getCardBackCoverUrl(item: CollectionItem): string {
  if (item.collectionType !== 'cards') return '';
  const raw = item.customFields?.backCoverUrl;
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  return trimmed && isValidCoverUrl(trimmed) ? trimmed : '';
}

export function FlippableCardArtwork({
  item,
  aspect = 'portrait',
  className = '',
  flipped: controlledFlipped,
  onToggleFlip,
  compactButton = false,
}: FlippableCardArtworkProps) {
  const [internalFlipped, setInternalFlipped] = useState(false);
  const backUrl = getCardBackCoverUrl(item);

  if (!backUrl) {
    return (
      <CoverArtwork
        title={item.title}
        creator={item.creator}
        collectionType={item.collectionType}
        coverUrl={item.coverUrl}
        aspect={aspect}
        className={className}
      />
    );
  }

  const isFlipped = controlledFlipped !== undefined ? controlledFlipped : internalFlipped;
  const handleToggle = (e: React.MouseEvent | React.KeyboardEvent) => {
    e.stopPropagation();
    if (onToggleFlip) {
      onToggleFlip();
    } else {
      setInternalFlipped((prev) => !prev);
    }
  };

  return (
    <div className={`relative aspect-[2/3] w-full [perspective:1200px] ${className}`}>
      <div
        className={`relative w-full h-full transition-transform duration-500 [transform-style:preserve-3d] ${
          isFlipped ? '[transform:rotateY(180deg)]' : ''
        }`}
      >
        <div className="absolute inset-0 [backface-visibility:hidden]">
          <CoverArtwork
            title={item.title}
            creator={item.creator}
            collectionType="cards"
            coverUrl={item.coverUrl}
            aspect="portrait"
            className="w-full h-full"
          />
        </div>
        <div className="absolute inset-0 [backface-visibility:hidden] [transform:rotateY(180deg)] ring-1 ring-inset ring-[#D99B26]/55">
          <CoverArtwork
            title={`${item.title} (Back)`}
            creator={item.creator}
            collectionType="cards"
            coverUrl={backUrl}
            aspect="portrait"
            className="w-full h-full"
          />
        </div>
      </div>

      <button
        type="button"
        onClick={handleToggle}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleToggle(e);
          }
        }}
        title={isFlipped ? 'Flip card to front' : 'Flip card to back'}
        aria-label={isFlipped ? `Flip ${item.title} to front` : `Flip ${item.title} to back`}
        aria-pressed={isFlipped}
        className={`absolute top-2 right-2 z-10 inline-flex items-center gap-1 rounded-md border backdrop-blur-sm transition-colors cursor-pointer shadow-sm ${
          compactButton ? 'px-1.5 py-1 text-[10px]' : 'px-2 py-1 text-[11px]'
        } font-medium ${
          isFlipped
            ? 'bg-[#D99B26] border-[#E6AC3C] text-[#0D0F12]'
            : 'bg-[#0D0F12]/80 border-[#2C3340] text-[#F1F3F5] hover:border-[#D99B26] hover:text-[#E6AC3C]'
        }`}
      >
        <RotateCw className={`${compactButton ? 'w-3 h-3' : 'w-3.5 h-3.5'} transition-transform duration-300 ${isFlipped ? 'rotate-180' : ''}`} />
        {!compactButton && <span>{isFlipped ? 'Front' : 'Back'}</span>}
      </button>
    </div>
  );
}
