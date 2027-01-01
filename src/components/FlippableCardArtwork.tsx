import { Maximize2, RotateCw } from 'lucide-react';
import { CollectionItem, isValidCoverUrl } from '../types';
import { CoverArtwork } from './CoverArtwork';

interface FlippableCardArtworkProps {
  item: CollectionItem;
  aspect?: 'portrait' | 'square';
  className?: string;
  flipped?: boolean;
}

export function getCardBackCoverUrl(item: CollectionItem): string {
  if (item.collectionType !== 'cards') return '';
  const raw = item.customFields?.backCoverUrl;
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  return trimmed && isValidCoverUrl(trimmed) ? trimmed : '';
}

export function hasAnyCardImage(item: CollectionItem): boolean {
  if (item.collectionType !== 'cards') return false;
  const front = item.coverUrl?.trim() || '';
  return Boolean((front && isValidCoverUrl(front)) || getCardBackCoverUrl(item));
}

export function FlippableCardArtwork({
  item,
  aspect = 'portrait',
  className = '',
  flipped = false,
}: FlippableCardArtworkProps) {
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

  return (
    <div className={`relative aspect-[2/3] w-full [perspective:1200px] ${className}`}>
      <div
        className={`relative w-full h-full transition-transform duration-500 [transform-style:preserve-3d] ${
          flipped ? '[transform:rotateY(180deg)]' : ''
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
    </div>
  );
}

interface CardFlipIconButtonProps {
  title: string;
  flipped: boolean;
  onToggle: () => void;
}

export function CardFlipIconButton({ title, flipped, onToggle }: CardFlipIconButtonProps) {
  const handleToggle = (e: React.MouseEvent | React.KeyboardEvent) => {
    e.stopPropagation();
    onToggle();
  };

  return (
    <button
      type="button"
      onClick={handleToggle}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handleToggle(e);
        }
      }}
      title={flipped ? 'Flip card to front' : 'Flip card to back'}
      aria-label={flipped ? `Flip ${title} to front` : `Flip ${title} to back`}
      aria-pressed={flipped}
      className={`shrink-0 inline-flex items-center justify-center w-6 h-6 rounded-md border transition-colors cursor-pointer ${
        flipped
          ? 'bg-[#D99B26]/20 border-[#D99B26] text-[#E6AC3C]'
          : 'bg-[#0D0F12]/60 border-[#252B36] text-[#98A2B3] hover:border-[#D99B26] hover:text-[#E6AC3C]'
      }`}
    >
      <RotateCw className={`w-3.5 h-3.5 transition-transform duration-300 ${flipped ? 'rotate-180' : ''}`} />
    </button>
  );
}

interface CardEnlargeIconButtonProps {
  title: string;
  onEnlarge: () => void;
}

export function CardEnlargeIconButton({ title, onEnlarge }: CardEnlargeIconButtonProps) {
  const handleEnlarge = (e: React.MouseEvent | React.KeyboardEvent) => {
    e.stopPropagation();
    onEnlarge();
  };

  return (
    <button
      type="button"
      onClick={handleEnlarge}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handleEnlarge(e);
        }
      }}
      title="Enlarge card image"
      aria-label={`Enlarge ${title}`}
      className="shrink-0 inline-flex items-center justify-center w-6 h-6 rounded-md border bg-[#0D0F12]/60 border-[#252B36] text-[#98A2B3] hover:border-[#D99B26] hover:text-[#E6AC3C] transition-colors cursor-pointer"
    >
      <Maximize2 className="w-3 h-3" />
    </button>
  );
}
