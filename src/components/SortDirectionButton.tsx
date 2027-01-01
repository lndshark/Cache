import { ArrowDown, ArrowUp } from 'lucide-react';

export type SortDirection = 'asc' | 'desc';

interface SortDirectionButtonProps {
  direction: SortDirection;
  onToggle: () => void;
  ascLabel?: string;
  descLabel?: string;
}

export function SortDirectionButton({
  direction,
  onToggle,
  ascLabel = 'Ascending',
  descLabel = 'Descending',
}: SortDirectionButtonProps) {
  const isAsc = direction === 'asc';
  const currentLabel = isAsc ? ascLabel : descLabel;
  const nextLabel = isAsc ? descLabel : ascLabel;

  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={`Sort direction: ${currentLabel}. Switch to ${nextLabel}`}
      title={`${currentLabel} — click for ${nextLabel}`}
      className="inline-flex items-center gap-1 pl-2 ml-1 border-l border-[#252B36] text-[#98A2B3] hover:text-[#E6AC3C] transition-colors cursor-pointer shrink-0"
    >
      {isAsc ? (
        <ArrowUp className="w-3.5 h-3.5 text-[#D99B26]" />
      ) : (
        <ArrowDown className="w-3.5 h-3.5 text-[#D99B26]" />
      )}
      <span className="text-[11px] font-medium text-[#D0D5DD] hidden sm:inline">
        {isAsc ? 'Asc' : 'Desc'}
      </span>
    </button>
  );
}
