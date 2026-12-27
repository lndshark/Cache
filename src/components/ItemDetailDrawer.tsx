import { useEffect, useState } from 'react';
import { ArrowUpRight, Lock, Pencil, Trash2, UserCheck, X } from 'lucide-react';
import {
  COLLECTION_META,
  CollectionItem,
  CONDITION_LABELS,
  CurrencyCode,
  CustomFieldDef,
  STATUS_LABELS,
  formatMoney,
} from '../types';
import { decryptString, isEncryptedEnvelope } from '../lib/crypto';
import { CoverArtwork } from './CoverArtwork';

interface ItemDetailDrawerProps {
  item: CollectionItem | null;
  currency: CurrencyCode;
  customFieldDefs: CustomFieldDef[];
  canEdit: boolean;
  encryptionPassphrase?: string;
  onClose: () => void;
  onEdit: (item: CollectionItem) => void;
  onDelete: (item: CollectionItem) => void;
  onLoanItem: (item: CollectionItem, borrowerName: string, contact: string, dueDate: string) => Promise<void>;
  onReturnLoan: (item: CollectionItem) => Promise<void>;
}

export function ItemDetailDrawer({
  item,
  currency,
  customFieldDefs,
  canEdit,
  encryptionPassphrase,
  onClose,
  onEdit,
  onDelete,
  onLoanItem,
  onReturnLoan,
}: ItemDetailDrawerProps) {
  const [decryptedNote, setDecryptedNote] = useState<string>('');
  const [noteStatus, setNoteStatus] = useState<'idle' | 'ok' | 'locked'>('idle');
  const [showLoanForm, setShowLoanForm] = useState(false);
  const [borrowerName, setBorrowerName] = useState('');
  const [borrowerContact, setBorrowerContact] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [loanBusy, setLoanBusy] = useState(false);

  useEffect(() => {
    setShowLoanForm(false);
    setBorrowerName('');
    setBorrowerContact('');
    setDueDate('');
    setDecryptedNote('');
    setNoteStatus('idle');
    if (item?.encryptedPrivateNotes && isEncryptedEnvelope(item.encryptedPrivateNotes)) {
      decryptString(item.encryptedPrivateNotes, encryptionPassphrase)
        .then((plain) => {
          setDecryptedNote(plain);
          setNoteStatus('ok');
        })
        .catch(() => setNoteStatus('locked'));
    }
  }, [item, encryptionPassphrase]);

  if (!item) return null;

  const meta = COLLECTION_META[item.collectionType];
  const gain = item.currentValue - item.purchasePrice;
  const gainPct = item.purchasePrice > 0 ? Math.round((gain / item.purchasePrice) * 100) : null;
  const relevantDefs = customFieldDefs.filter(
    (d) => d.collectionType === 'all' || d.collectionType === item.collectionType
  );

  const handleLoanSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!borrowerName.trim()) return;
    setLoanBusy(true);
    try {
      await onLoanItem(item, borrowerName.trim(), borrowerContact.trim(), dueDate);
      setShowLoanForm(false);
    } finally {
      setLoanBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/65" onClick={onClose}>
      <aside
        className="w-full max-w-lg h-full overflow-y-auto bg-[#111419] border-l border-[#252B36] p-6 space-y-6"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={`${item.title} details`}
      >
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <p className="text-xs text-[#98A2B3]">
              {meta.label} · {STATUS_LABELS[item.status]} · {CONDITION_LABELS[item.condition]}
            </p>
            <h2 className="font-display text-2xl font-semibold text-[#F1F3F5] leading-tight">
              {item.title}
            </h2>
            {item.subtitle && <p className="text-sm text-[#98A2B3]">{item.subtitle}</p>}
          </div>
          <button
            onClick={onClose}
            aria-label="Close item details"
            className="p-2 rounded-lg text-[#98A2B3] hover:text-[#F1F3F5] hover:bg-[#1C212A] transition-colors shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="grid grid-cols-12 gap-5 items-start">
          <div className="col-span-5 rounded-xl overflow-hidden border border-[#252B36]">
            <CoverArtwork
              title={item.title}
              creator={item.creator}
              collectionType={item.collectionType}
              coverUrl={item.coverUrl}
              aspect={item.collectionType === 'music' ? 'square' : 'portrait'}
            />
          </div>
          <div className="col-span-7 space-y-4">
            <div className="space-y-1">
              <p className="text-xs text-[#98A2B3]">{meta.creatorLabel}</p>
              <p className="text-sm font-medium text-[#F1F3F5]">{item.creator || '—'}</p>
            </div>
            <div className="space-y-1">
              <p className="text-xs text-[#98A2B3]">{meta.publisherLabel}</p>
              <p className="text-sm text-[#F1F3F5]">
                {[item.publisher, item.releaseYear || ''].filter(Boolean).join(' · ') || '—'}
              </p>
            </div>
            <div className="space-y-1">
              <p className="text-xs text-[#98A2B3]">Location</p>
              <p className="text-sm text-[#F1F3F5]">{item.location || 'Unassigned'}</p>
            </div>
            {item.barcode && (
              <div className="space-y-1">
                <p className="text-xs text-[#98A2B3]">Barcode / ISBN</p>
                <p className="text-sm font-mono tabular-nums text-[#F1F3F5]">{item.barcode}</p>
              </div>
            )}
          </div>
        </div>

        {/* Valuation Strip */}
        <div className="grid grid-cols-3 divide-x divide-[#252B36] border-y border-[#252B36] py-4">
          <div className="pr-3">
            <p className="text-xs text-[#98A2B3]">Purchase</p>
            <p className="font-mono tabular-nums text-base font-medium text-[#F1F3F5] mt-1">
              {formatMoney(item.purchasePrice, currency)}
            </p>
          </div>
          <div className="px-3">
            <p className="text-xs text-[#98A2B3]">Est. Value</p>
            <p className="font-mono tabular-nums text-base font-semibold text-[#D99B26] mt-1">
              {formatMoney(item.currentValue, currency)}
            </p>
          </div>
          <div className="pl-3">
            <p className="text-xs text-[#98A2B3]">Change</p>
            <p
              className={`font-mono tabular-nums text-base font-medium mt-1 ${
                gain >= 0 ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {gain >= 0 ? '+' : ''}
              {formatMoney(gain, currency)}
              {gainPct !== null ? (
                <span className="text-xs text-[#98A2B3] ml-1">({gainPct}%)</span>
              ) : null}
            </p>
          </div>
        </div>

        {/* Loan Status */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-[#F1F3F5]">Loan Status</h3>
            {canEdit && !item.loanedTo && (
              <button
                onClick={() => setShowLoanForm((s) => !s)}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#D99B26] hover:text-[#E6AC3C] cursor-pointer"
              >
                <ArrowUpRight className="w-3.5 h-3.5" />
                Lend item
              </button>
            )}
          </div>

          {item.loanedTo ? (
            <div className="flex items-center justify-between gap-4 rounded-xl bg-[#151920] border border-[#252B36] p-4">
              <div>
                <p className="text-sm font-medium text-[#F1F3F5]">Loaned to {item.loanedTo}</p>
                <p className="text-xs text-[#98A2B3] mt-0.5 font-mono tabular-nums">
                  Out {item.loanDate || '—'}
                  {item.loanDueDate ? ` · Due ${item.loanDueDate}` : ''}
                </p>
              </div>
              {canEdit && (
                <button
                  onClick={() => onReturnLoan(item)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs font-medium text-[#F1F3F5] hover:border-emerald-500/60 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <UserCheck className="w-3.5 h-3.5 text-emerald-400" />
                  Mark Returned
                </button>
              )}
            </div>
          ) : showLoanForm ? (
            <form
              onSubmit={handleLoanSubmit}
              className="rounded-xl bg-[#151920] border border-[#252B36] p-4 space-y-3"
            >
              <input
                type="text"
                required
                value={borrowerName}
                onChange={(e) => setBorrowerName(e.target.value)}
                placeholder="Borrower name"
                className="w-full px-3 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
              />
              <div className="grid grid-cols-2 gap-3">
                <input
                  type="text"
                  value={borrowerContact}
                  onChange={(e) => setBorrowerContact(e.target.value)}
                  placeholder="Email or phone"
                  className="px-3 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
                />
                <input
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="px-3 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm font-mono text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowLoanForm(false)}
                  className="px-3 py-1.5 text-xs text-[#98A2B3] hover:text-[#F1F3F5] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={loanBusy}
                  className="px-3.5 py-1.5 rounded-lg bg-[#D99B26] text-[#0D0F12] text-xs font-semibold hover:bg-[#E6AC3C] cursor-pointer"
                >
                  Confirm Loan
                </button>
              </div>
            </form>
          ) : (
            <p className="text-sm text-[#98A2B3]">Available in vault.</p>
          )}
        </div>

        {/* Metadata Table */}
        <div className="space-y-2.5 pt-2 border-t border-[#252B36]">
          <h3 className="font-display text-sm font-semibold text-[#F1F3F5]">Specifications</h3>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm">
            <div>
              <dt className="text-xs text-[#98A2B3]">Format</dt>
              <dd className="text-[#F1F3F5]">{item.format || '—'}</dd>
            </div>
            <div>
              <dt className="text-xs text-[#98A2B3]">Genre</dt>
              <dd className="text-[#F1F3F5]">{item.genre || '—'}</dd>
            </div>
            <div>
              <dt className="text-xs text-[#98A2B3]">Quantity</dt>
              <dd className="font-mono tabular-nums text-[#F1F3F5]">{item.quantity}</dd>
            </div>
            <div>
              <dt className="text-xs text-[#98A2B3]">Rating</dt>
              <dd className="font-mono tabular-nums text-[#F1F3F5]">
                {item.rating > 0 ? `${item.rating} / 5` : 'Unrated'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[#98A2B3]">Purchase Date</dt>
              <dd className="font-mono tabular-nums text-[#F1F3F5]">{item.purchaseDate || '—'}</dd>
            </div>
            <div>
              <dt className="text-xs text-[#98A2B3]">Catalog Source</dt>
              <dd className="text-[#F1F3F5]">{item.metadataSource || 'Manual'}</dd>
            </div>
            {relevantDefs.map((def) => {
              const val = item.customFields?.[def.fieldKey];
              if (val === undefined || val === '') return null;
              return (
                <div key={def.id}>
                  <dt className="text-xs text-[#98A2B3]">{def.label}</dt>
                  <dd className="text-[#F1F3F5]">
                    {typeof val === 'boolean' ? (val ? 'Yes' : 'No') : String(val)}
                  </dd>
                </div>
              );
            })}
          </dl>
        </div>

        {/* Tags */}
        {item.tags && item.tags.length > 0 && (
          <div className="pt-2 border-t border-[#252B36]">
            <p className="text-xs text-[#98A2B3] mb-1">Tags</p>
            <p className="text-sm text-[#F1F3F5]">{item.tags.join(' · ')}</p>
          </div>
        )}

        {/* Notes */}
        {item.notes && (
          <div className="pt-2 border-t border-[#252B36] space-y-1">
            <h3 className="text-xs text-[#98A2B3]">Archival Notes</h3>
            <p className="text-sm text-[#F1F3F5] leading-relaxed whitespace-pre-wrap">{item.notes}</p>
          </div>
        )}

        {/* Encrypted Private Notes */}
        {noteStatus !== 'idle' && (
          <div className="pt-2 border-t border-[#252B36] space-y-1.5">
            <p className="inline-flex items-center gap-1.5 text-xs text-[#D99B26]">
              <Lock className="w-3.5 h-3.5" />
              Encrypted Private Note
            </p>
            {noteStatus === 'ok' ? (
              <p className="text-sm text-[#F1F3F5] bg-[#151920] border border-[#252B36] rounded-lg p-3 whitespace-pre-wrap">
                {decryptedNote}
              </p>
            ) : (
              <p className="text-xs text-[#98A2B3] bg-[#151920] border border-[#252B36] rounded-lg p-3">
                Locked with a custom passphrase. Unlock your vault passphrase in Settings to view.
              </p>
            )}
          </div>
        )}

        {/* Actions */}
        {canEdit && (
          <div className="flex items-center justify-between pt-4 border-t border-[#252B36]">
            <button
              onClick={() => onDelete(item)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-medium text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
              Delete
            </button>
            <button
              onClick={() => onEdit(item)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#D99B26] text-[#0D0F12] text-sm font-semibold hover:bg-[#E6AC3C] transition-colors cursor-pointer"
            >
              <Pencil className="w-4 h-4" />
              Edit Item
            </button>
          </div>
        )}
      </aside>
    </div>
  );
}
