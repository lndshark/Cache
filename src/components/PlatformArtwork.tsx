import { useEffect, useState } from 'react';
import { Gamepad2, Glasses, Monitor, Smartphone } from 'lucide-react';
import { PlatformVisualSpec, resolvePlatformVisual } from '../lib/platformVisuals';

interface PlatformArtworkProps {
  platform: string;
  isUnassigned?: boolean;
  className?: string;
}

function PlatformGlyph({
  glyph,
  className,
}: {
  glyph: PlatformVisualSpec['glyph'];
  className?: string;
}) {
  switch (glyph) {
    case 'pc':
      return <Monitor className={className} />;
    case 'vr':
      return <Glasses className={className} />;
    case 'mobile':
      return <Smartphone className={className} />;
    default:
      return <Gamepad2 className={className} />;
  }
}

export function PlatformArtwork({
  platform,
  isUnassigned = false,
  className = '',
}: PlatformArtworkProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const spec = resolvePlatformVisual(platform);

  useEffect(() => {
    setImgFailed(false);
  }, [spec.imageUrl]);

  if (isUnassigned) {
    return (
      <div
        className={`relative overflow-hidden aspect-[3/4] bg-gradient-to-br from-[#1B1F27] via-[#13161C] to-[#0D0F12] flex flex-col justify-between p-4 ${className}`}
      >
        <div className="flex items-center justify-between text-[#667085]">
          <span className="text-[11px] font-medium tracking-wide">Hardware</span>
          <Gamepad2 className="w-4 h-4 opacity-70" />
        </div>
        <div className="space-y-1">
          <p className="font-display text-xl font-semibold tracking-tight text-[#98A2B3] leading-none">
            Unassigned
          </p>
          <p className="text-[11px] text-[#667085]">No platform set</p>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`relative overflow-hidden aspect-[3/4] bg-[#0D0F12] select-none ${className}`}
    >
      {!imgFailed ? (
        <img
          src={spec.imageUrl}
          alt={`${platform} hardware`}
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => setImgFailed(true)}
          className={`w-full h-full object-cover object-center transition-transform duration-300 group-hover:scale-[1.03] ${spec.imageFilter}`}
        />
      ) : (
        <div className="w-full h-full bg-gradient-to-br from-[#1E2430] via-[#141820] to-[#0D0F12] flex items-center justify-center">
          <PlatformGlyph glyph={spec.glyph} className="w-12 h-12 text-[#475467]" />
        </div>
      )}

      {/* Platform-authentic color grade and contrast scrim */}
      <div
        aria-hidden="true"
        className={`absolute inset-0 bg-gradient-to-t ${spec.tintGradient}`}
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-gradient-to-t from-[#0D0F12] via-[#0D0F12]/45 to-transparent"
      />

      {/* Hairline top accent unique to each hardware platform */}
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 h-[2px] opacity-85"
        style={{ backgroundColor: spec.accentHex }}
      />

      <div className="absolute inset-x-0 bottom-0 p-3.5 flex flex-col gap-1">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-[#CBD5E1] tracking-wide truncate">
            {spec.era ? `${spec.maker} · ${spec.era}` : spec.maker}
          </span>
          <PlatformGlyph glyph={spec.glyph} className="w-3.5 h-3.5 text-[#CBD5E1]/80 shrink-0" />
        </div>
        <p
          className="font-display text-lg sm:text-xl font-bold tracking-tight text-[#F8FAFC] leading-none truncate"
          style={{ textShadow: '0 2px 10px rgba(0,0,0,0.65)' }}
        >
          {spec.code}
        </p>
      </div>
    </div>
  );
}
