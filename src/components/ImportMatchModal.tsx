import { AlertTriangle, Check, Plus, X } from 'lucide-react';
import { COLLECTION_META, CollectionItem, CollectionType, CONDITION_LABELS } from '../types';
import { CoverArtwork } from './CoverArtwork';

export interface ImportMatchChoiceCandidate {
  item: CollectionItem;
  tier: 'exact' | 'probable';
  reasons: string[];
}

export interface IncomingImportPreview {
  title: string;
  collectionType: CollectionType;
  releaseYear?: number;
  creator?: string;
  series?: string;
  issueNumber?: string;
  cardNumber?: string;
  format?: string;
  platform?: string;
  barcode?: string;
  coverUrl?: string;
  sourceLabel?: string;
}

interface ImportMatchModalProps {
  open: boolean;
  incoming: IncomingImportPreview | null;
  candidates: ImportMatchChoiceCandidate[];
  onSelectExisting: (item: CollectionItem, reasonLabel: string) => void;
  onCreateNew: () => void;
  onCancel: () => void;
}

export function ImportMatchModal({
  open,
  incoming,
  candidates,
  onSelectExisting,
  onCreateNew,
  onCancel,
}: ImportMatchModalProps) {
  if (!open || !incoming || candidates.length === 0) return null;

  const meta = COLLECTION_META[incoming.collectionType];
  const hasMultipleExact = candidates.filter((c) => c.tier === 'exact').length > 1;
  const incomingDetails = [
    incoming.releaseYear ? String(incoming.releaseYear) : '',
    incoming.creator || '',
    incoming.series
      ? `${incoming.series}${
          incoming.issueNumber
            ? ` #${incoming.issueNumber}`
            : incoming.cardNumber
              ? ` #${incoming.cardNumber}`
              : ''
        }`
      : incoming.cardNumber
        ? `#${incoming.cardNumber}`
        : '',
    incoming.platform || incoming.format || '',
    incoming.barcode ? `ISBN/UPC ${incoming.barcode}` : '',
  ].filter(Boolean);

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Possible duplicate found"
    >
      <div className="w-full max-w-2xl rounded-xl bg-[#151920] border border-[#252B36] shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-[#252B36]">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#D99B26]/15 border border-[#D99B26]/30 flex items-center justify-center shrink-0 mt-0.5">
              <AlertTriangle className="w-4.5 h-4.5 text-[#D99B26]" />
            </div>
            <div>
              <h2 className="font-display text-base font-semibold text-[#F1F3F5]">
                {hasMultipleExact
                  ? 'Multiple matching items in your vault'
                  : 'Possible existing item found'}
              </h2>
              <p className="text-xs text-[#98A2B3] mt-0.5">
                {hasMultipleExact
                  ? `Choose which existing ${meta.singular.toLowerCase()} to update, or save this import as a separate copy.`
                  : `We aren’t 100% sure if this is already in your vault. Update an existing ${meta.singular.toLowerCase()} or create a new copy.`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Cancel import"
            className="p-1.5 rounded-lg text-[#98A2B3] hover:text-[#F1F3F5] hover:bg-[#1C212A] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="overflow-y-auto px-5 py-4 space-y-4">
          {/* Incoming preview */}
          <div className="rounded-lg bg-[#0D0F12] border border-[#252B36] p-3 flex items-start gap-3">
            <div className="w-12 h-16 rounded-md overflow-hidden shrink-0 border border-[#252B36]">
              <CoverArtwork
                coverUrl={incoming.coverUrl}
                title={incoming.title}
                creator={incoming.creator}
                collectionType={incoming.collectionType}
              />
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[10px] font-medium uppercase tracking-wider text-[#D99B26]">
                  Incoming Import
                </span>
                {incoming.sourceLabel && (
                  <span className="text-[11px] text-[#667085]">· {incoming.sourceLabel}</span>
                )}
              </div>
              <p className="text-sm font-semibold text-[#F1F3F5] truncate">{incoming.title}</p>
              {incomingDetails.length > 0 && (
                <p className="text-xs text-[#98A2B3] line-clamp-2">
                  {incomingDetails.join(' · ')}
                </p>
              )}
            </div>
          </div>

          {/* Candidate list */}
          <div className="space-y-2.5">
            <p className="text-[11px] font-medium uppercase tracking-wider text-[#98A2B3]">
              Existing Vault Match{candidates.length === 1 ? '' : 'es'} ({candidates.length})
            </p>
            {candidates.map((cand, idx) => {
              const existing = cand.item;
              const existingMeta = COLLECTION_META[existing.collectionType];
              const existingPlatform =
                typeof existing.customFields?.platform === 'string'
                  ? existing.customFields.platform
                  : '';
              const existingDetails = [
                existingMeta.singular,
                existing.releaseYear ? String(existing.releaseYear) : '',
                existing.status === 'owned' ? 'Owned' : 'Wishlist',
                existingPlatform || existing.format || '',
                existing.condition ? CONDITION_LABELS[existing.condition] : '',
                existing.location || '',
                existing.barcode ? `ISBN/UPC ${existing.barcode}` : '',
              ].filter(Boolean);
              const reasonLabel = cand.reasons.join(' · ');

              return (
                <div
                  key={existing.id}
                  className={`rounded-lg border p-3 flex flex-wrap sm:flex-nowrap items-start justify-between gap-3 transition-colors ${
                    idx === 0 && cand.tier === 'exact'
                      ? 'bg-[#1C212A] border-[#D99B26]/50'
                      : 'bg-[#0D0F12]/70 border-[#252B36]'
                  }`}
                >
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <div className="w-11 h-16 rounded-md overflow-hidden shrink-0 border border-[#252B36]">
                      <CoverArtwork
                        coverUrl={existing.coverUrl}
                        title={existing.title}
                        creator={existing.creator}
                        collectionType={existing.collectionType}
                      />
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="text-sm font-medium text-[#F1F3F5] truncate">
                        {existing.title}
                      </p>
                      <p className="text-xs text-[#98A2B3] line-clamp-1">
                        {existingDetails.join(' · ')}
                      </p>
                      <p className="text-[11px] text-[#D99B26] line-clamp-2">
                        {reasonLabel}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onSelectExisting(existing, reasonLabel)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                      idx === 0
                        ? 'bg-[#D99B26] text-[#0D0F12] hover:bg-[#E6AC3C]'
                        : 'bg-[#1C212A] border border-[#2C3340] text-[#F1F3F5] hover:border-[#D99B26]'
                    }`}
                  >
                    <Check className="w-3.5 h-3.5" />
                    Update this item
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-t border-[#252B36] bg-[#0D0F12]/60">
          <button
            type="button"
            onClick={onCancel}
            className="px-3.5 py-1.5 rounded-lg text-xs font-medium text-[#98A2B3] hover:text-[#F1F3F5] hover:bg-[#1C212A] transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onCreateNew}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs font-medium text-[#F1F3F5] hover:border-[#D99B26] transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-[#D99B26]" />
            Create new copy
          </button>
        </div>
      </div>
    </div>
  );
}
