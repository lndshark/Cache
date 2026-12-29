import { useEffect, useState } from 'react';
import { BookOpen, CreditCard, Disc3, Film, Gamepad2, Layers } from 'lucide-react';
import { CollectionType, COLLECTION_META, isValidCoverUrl } from '../types';
import { getTcdbAlternateImageUrl, isExternalTcdbImageUrl } from '../lib/cardImport';

interface CoverArtworkProps {
  title: string;
  creator?: string;
  collectionType: CollectionType;
  coverUrl?: string;
  aspect?: 'portrait' | 'square';
  className?: string;
}

const FALLBACK_GRADIENTS: Record<CollectionType, string> = {
  books: 'from-[#2A2116] via-[#17191F] to-[#111318]',
  movies: 'from-[#182230] via-[#151821] to-[#101217]',
  comics: 'from-[#2B1D17] via-[#19161D] to-[#111318]',
  cards: 'from-[#2D1824] via-[#19161E] to-[#111318]',
  music: 'from-[#201C2E] via-[#16171E] to-[#101217]',
  games: 'from-[#162722] via-[#14191D] to-[#101217]',
};

function CollectionGlyph({ type, className }: { type: CollectionType; className?: string }) {
  switch (type) {
    case 'books':
      return <BookOpen className={className} />;
    case 'movies':
      return <Film className={className} />;
    case 'comics':
      return <Layers className={className} />;
    case 'cards':
      return <CreditCard className={className} />;
    case 'music':
      return <Disc3 className={className} />;
    case 'games':
      return <Gamepad2 className={className} />;
  }
}

export function CoverArtwork({
  title,
  creator,
  collectionType,
  coverUrl,
  aspect = 'portrait',
  className = '',
}: CoverArtworkProps) {
  const [failed, setFailed] = useState(false);
  const [activeUrl, setActiveUrl] = useState(coverUrl || '');
  const [triedFallback, setTriedFallback] = useState(false);

  useEffect(() => {
    setFailed(false);
    setActiveUrl(coverUrl || '');
    setTriedFallback(false);
  }, [coverUrl]);

  const isTcdbImg = isExternalTcdbImageUrl(coverUrl);
  const canShowImg = Boolean(activeUrl && isValidCoverUrl(activeUrl) && !failed);
  const aspectClass =
    aspect === 'square'
      ? 'aspect-square'
      : collectionType === 'comics' || collectionType === 'cards'
        ? 'aspect-[2/3]'
        : 'aspect-[3/4]';

  if (canShowImg) {
    return (
      <div className={`relative overflow-hidden bg-[#0D0F12] flex items-center justify-center ${aspectClass} ${className}`}>
        <img
          src={activeUrl}
          alt={`${title} cover artwork`}
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => {
            if (!triedFallback && isTcdbImg) {
              const alt = getTcdbAlternateImageUrl(activeUrl);
              if (alt && alt !== activeUrl) {
                setTriedFallback(true);
                setActiveUrl(alt);
                return;
              }
            }
            setFailed(true);
          }}
          className="w-full h-full object-contain object-center transition-opacity duration-200 group-hover:opacity-95"
        />
      </div>
    );
  }

  const meta = COLLECTION_META[collectionType];

  return (
    <div
      className={`relative overflow-hidden bg-gradient-to-br ${FALLBACK_GRADIENTS[collectionType]} border border-[#252B36]/80 flex flex-col justify-between p-4 ${aspectClass} ${className}`}
    >
      <div className="flex items-center justify-between text-[#98A2B3]">
        <span className="text-[11px] font-medium tracking-wide">{meta.singular}</span>
        <CollectionGlyph type={collectionType} className="w-4 h-4 opacity-70" />
      </div>
      <div className="space-y-1.5">
        <p className="font-display text-sm font-semibold leading-snug text-[#F1F3F5] line-clamp-3">
          {title}
        </p>
        {creator ? (
          <p className="text-xs text-[#98A2B3] line-clamp-1">{creator}</p>
        ) : null}
        {failed && isTcdbImg ? (
          <p className="text-[10px] text-amber-300/80 leading-snug pt-0.5">
            TCDB blocked direct image — upload or paste bookmarklet
          </p>
        ) : null}
      </div>
    </div>
  );
}
