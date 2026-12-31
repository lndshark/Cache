import { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  History,
  UserCheck,
} from 'lucide-react';
import { CollectionItem, LoanRecord } from '../types';

export function computeLoanDays(startDate?: string, endDate?: string): number | null {
  if (!startDate || !endDate) return null;
  const s = Date.parse(`${startDate.slice(0, 10)}T00:00:00Z`);
  const e = Date.parse(`${endDate.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(s) || !Number.isFinite(e)) return null;
  return Math.max(0, Math.round((e - s) / 86_400_000));
}

export function partitionItemLoans(itemId: string, loans: LoanRecord[]): {
  activeLoans: LoanRecord[];
  pastLoans: LoanRecord[];
  allLoans: LoanRecord[];
} {
  const matching = loans.filter((l) => l.itemId === itemId);
  const sortDesc = (a: LoanRecord, b: LoanRecord) => {
    const aKey = a.returnedDate || a.loanDate || a.createdAt || '';
    const bKey = b.returnedDate || b.loanDate || b.createdAt || '';
    if (aKey !== bKey) return bKey.localeCompare(aKey);
    return (b.createdAt || '').localeCompare(a.createdAt || '');
  };
  const activeLoans = matching.filter((l) => l.status === 'active').sort(sortDesc);
  const pastLoans = matching.filter((l) => l.status === 'returned').sort(sortDesc);
  return {
    activeLoans,
    pastLoans,
    allLoans: [...activeLoans, ...pastLoans],
  };
}

function formatDurationLabel(days: number | null): string {
  if (days === null) return '—';
  if (days === 0) return 'Same day';
  if (days === 1) return '1 day';
  return `${days} days`;
}

interface ItemLoanHistoryTabProps {
  item: CollectionItem;
  loans: LoanRecord[];
  canEdit: boolean;
  onLoanItem: (
    item: CollectionItem,
    borrowerName: string,
    contact: string,
    dueDate: string
  ) => Promise<void>;
  onReturnLoan: (item: CollectionItem) => Promise<void>;
}

export function ItemLoanHistoryTab({
  item,
  loans,
  canEdit,
  onLoanItem,
  onReturnLoan,
}: ItemLoanHistoryTabProps) {
  const [showLoanForm, setShowLoanForm] = useState(false);
  const [borrowerName, setBorrowerName] = useState('');
  const [borrowerContact, setBorrowerContact] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [loanBusy, setLoanBusy] = useState(false);

  const today = new Date().toISOString().slice(0, 10);
  const { activeLoans, pastLoans, allLoans } = useMemo(
    () => partitionItemLoans(item.id, loans),
    [item.id, loans]
  );

  // Fallback display if an item has legacy loanedTo fields without a matching LoanRecord row
  const showLegacyActive = activeLoans.length === 0 && Boolean(item.loanedTo);
  const activeCount = activeLoans.length + (showLegacyActive ? 1 : 0);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!borrowerName.trim()) return;
    setLoanBusy(true);
    try {
      await onLoanItem(item, borrowerName.trim(), borrowerContact.trim(), dueDate);
      setBorrowerName('');
      setBorrowerContact('');
      setDueDate('');
      setShowLoanForm(false);
    } finally {
      setLoanBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Summary Strip */}
      <div className="grid grid-cols-3 divide-x divide-[#252B36] border-b border-[#252B36] pb-4">
        <div className="pr-3">
          <p className="text-xs text-[#98A2B3]">Total Loans</p>
          <p className="font-mono tabular-nums text-lg font-semibold text-[#F1F3F5] mt-1">
            {allLoans.length + (showLegacyActive ? 1 : 0)}
          </p>
        </div>
        <div className="px-3">
          <p className="text-xs text-[#98A2B3]">Returned</p>
          <p className="font-mono tabular-nums text-lg font-medium text-emerald-400 mt-1">
            {pastLoans.length}
          </p>
        </div>
        <div className="pl-3">
          <p className="text-xs text-[#98A2B3]">Active</p>
          <p
            className={`font-mono tabular-nums text-lg font-medium mt-1 ${
              activeCount > 0 ? 'text-[#D99B26]' : 'text-[#98A2B3]'
            }`}
          >
            {activeCount}
          </p>
        </div>
      </div>

      {/* Active Loan / Quick Lend */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-sm font-semibold text-[#F1F3F5]">Current Status</h3>
          {canEdit && activeCount === 0 && item.status !== 'wishlist' && (
            <button
              type="button"
              onClick={() => setShowLoanForm((s) => !s)}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#D99B26] hover:text-[#E6AC3C] cursor-pointer"
            >
              <ArrowUpRight className="w-3.5 h-3.5" />
              Lend item
            </button>
          )}
        </div>

        {activeLoans.length > 0 ? (
          <div className="space-y-2.5">
            {activeLoans.map((loan) => {
              const overdue = Boolean(loan.dueDate && loan.dueDate < today);
              const daysOut = computeLoanDays(loan.loanDate, today);
              return (
                <div
                  key={loan.id}
                  className={`rounded-xl bg-[#151920] border p-4 space-y-3 ${
                    overdue ? 'border-rose-500/45' : 'border-[#D99B26]/40'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-sm font-semibold text-[#F1F3F5] truncate">
                        {loan.borrowerName}
                      </p>
                      {loan.borrowerContact && (
                        <p className="text-xs text-[#98A2B3] truncate">{loan.borrowerContact}</p>
                      )}
                    </div>
                    {overdue ? (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-rose-400 shrink-0">
                        <AlertCircle className="w-3.5 h-3.5" />
                        Overdue
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-[#D99B26] shrink-0">
                        <Clock className="w-3.5 h-3.5" />
                        Active
                      </span>
                    )}
                  </div>

                  <dl className="grid grid-cols-3 gap-2 text-xs pt-2 border-t border-[#252B36]">
                    <div>
                      <dt className="text-[#667085]">Loaned</dt>
                      <dd className="font-mono tabular-nums text-[#F1F3F5] mt-0.5">
                        {loan.loanDate || '—'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#667085]">Due Date</dt>
                      <dd
                        className={`font-mono tabular-nums mt-0.5 ${
                          overdue ? 'text-rose-400' : 'text-[#F1F3F5]'
                        }`}
                      >
                        {loan.dueDate || 'No due date'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#667085]">Time Out</dt>
                      <dd className="font-mono tabular-nums text-[#F1F3F5] mt-0.5">
                        {formatDurationLabel(daysOut)}
                      </dd>
                    </div>
                  </dl>

                  {loan.notes && (
                    <p className="text-xs text-[#98A2B3] whitespace-pre-wrap">{loan.notes}</p>
                  )}

                  {canEdit && (
                    <div className="flex justify-end pt-1">
                      <button
                        type="button"
                        onClick={() => void onReturnLoan(item)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs font-medium text-[#F1F3F5] hover:border-emerald-500/60 cursor-pointer"
                      >
                        <UserCheck className="w-3.5 h-3.5 text-emerald-400" />
                        Mark Returned
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : showLegacyActive ? (
          <div className="rounded-xl bg-[#151920] border border-[#D99B26]/40 p-4 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#F1F3F5] truncate">{item.loanedTo}</p>
              <p className="text-xs text-[#98A2B3] mt-0.5 font-mono tabular-nums">
                Out {item.loanDate || '—'}
                {item.loanDueDate ? ` · Due ${item.loanDueDate}` : ''}
              </p>
            </div>
            {canEdit && (
              <button
                type="button"
                onClick={() => void onReturnLoan(item)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs font-medium text-[#F1F3F5] hover:border-emerald-500/60 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <UserCheck className="w-3.5 h-3.5 text-emerald-400" />
                Mark Returned
              </button>
            )}
          </div>
        ) : showLoanForm ? (
          <form
            onSubmit={handleSubmit}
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
                aria-label="Due date"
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
                className="px-3.5 py-1.5 rounded-lg bg-[#D99B26] text-[#0D0F12] text-xs font-semibold hover:bg-[#E6AC3C] disabled:opacity-50 cursor-pointer"
              >
                Confirm Loan
              </button>
            </div>
          </form>
        ) : (
          <p className="text-sm text-[#98A2B3]">
            {item.status === 'wishlist'
              ? 'On your wishlist — not yet acquired.'
              : 'Currently available in your vault.'}
          </p>
        )}
      </section>

      {/* Past Returned Loans */}
      <section className="space-y-3 pt-2 border-t border-[#252B36]">
        <div className="flex items-baseline justify-between">
          <h3 className="font-display text-sm font-semibold text-[#F1F3F5]">Past Loans</h3>
          <span className="font-mono tabular-nums text-xs text-[#98A2B3]">
            {pastLoans.length} returned
          </span>
        </div>

        {pastLoans.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#2C3340] bg-[#151920]/60 py-8 px-5 text-center space-y-1.5">
            <History className="w-5 h-5 text-[#667085] mx-auto" />
            <p className="text-sm font-medium text-[#F1F3F5]">No past loans recorded</p>
            <p className="text-xs text-[#98A2B3]">
              Whenever this item is lent out and marked returned, its borrower, loan date, due date, and return date will appear here.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#252B36] border border-[#252B36] rounded-xl bg-[#151920] overflow-hidden">
            {pastLoans.map((loan) => {
              const durationDays = computeLoanDays(loan.loanDate, loan.returnedDate);
              const lateDays =
                loan.dueDate && loan.returnedDate && loan.returnedDate > loan.dueDate
                  ? computeLoanDays(loan.dueDate, loan.returnedDate)
                  : null;
              return (
                <div key={loan.id} className="p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#F1F3F5] truncate">
                        {loan.borrowerName}
                      </p>
                      {loan.borrowerContact && (
                        <p className="text-xs text-[#98A2B3] truncate">{loan.borrowerContact}</p>
                      )}
                    </div>
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-400 shrink-0">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Returned
                    </span>
                  </div>

                  <dl className="grid grid-cols-2 sm:grid-cols-3 gap-x-3 gap-y-2 text-xs">
                    <div>
                      <dt className="text-[#667085]">Loaned</dt>
                      <dd className="font-mono tabular-nums text-[#F1F3F5] mt-0.5">
                        {loan.loanDate || '—'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#667085]">Returned</dt>
                      <dd className="font-mono tabular-nums text-[#F1F3F5] mt-0.5">
                        {loan.returnedDate || '—'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#667085]">Duration</dt>
                      <dd className="font-mono tabular-nums text-[#F1F3F5] mt-0.5">
                        {formatDurationLabel(durationDays)}
                      </dd>
                    </div>
                  </dl>

                  {(loan.dueDate || loan.notes) && (
                    <div className="pt-1.5 border-t border-[#1E232C] space-y-1 text-xs">
                      {loan.dueDate && (
                        <p className="text-[#98A2B3] font-mono tabular-nums">
                          Due {loan.dueDate}
                          {lateDays !== null && lateDays > 0 ? (
                            <span className="text-[#E6AC3C] font-sans ml-2">
                              Returned {lateDays} day{lateDays === 1 ? '' : 's'} late
                            </span>
                          ) : (
                            <span className="text-emerald-400/90 font-sans ml-2">On time</span>
                          )}
                        </p>
                      )}
                      {loan.notes && (
                        <p className="text-[#98A2B3] whitespace-pre-wrap">{loan.notes}</p>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
