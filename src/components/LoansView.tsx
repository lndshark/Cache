import { useState } from 'react';
import { AlertCircle, ArrowUpRight, CheckCircle2, UserCheck } from 'lucide-react';
import { COLLECTION_META, CollectionItem, LoanRecord } from '../types';

interface LoansViewProps {
  items: CollectionItem[];
  loans: LoanRecord[];
  canEdit: boolean;
  onCreateLoan: (item: CollectionItem, borrowerName: string, contact: string, dueDate: string) => Promise<void>;
  onReturnLoan: (loan: LoanRecord) => Promise<void>;
}

export function LoansView({
  items,
  loans,
  canEdit,
  onCreateLoan,
  onReturnLoan,
}: LoansViewProps) {
  const [selectedItemId, setSelectedItemId] = useState('');
  const [borrowerName, setBorrowerName] = useState('');
  const [contact, setContact] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [saving, setSaving] = useState(false);

  const availableItems = items.filter((i) => !i.loanedTo && i.status === 'owned');
  const activeLoans = loans.filter((l) => l.status === 'active');
  const returnedLoans = loans.filter((l) => l.status === 'returned');
  const today = new Date().toISOString().slice(0, 10);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const item = availableItems.find((i) => i.id === selectedItemId);
    if (!item || !borrowerName.trim()) return;
    setSaving(true);
    try {
      await onCreateLoan(item, borrowerName.trim(), contact.trim(), dueDate);
      setSelectedItemId('');
      setBorrowerName('');
      setContact('');
      setDueDate('');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* Quick Lend Form */}
      {canEdit && (
        <section className="rounded-xl bg-[#151920] border border-[#252B36] p-6 space-y-4">
          <div>
            <h2 className="font-display text-base font-semibold text-[#F1F3F5]">Record a New Loan</h2>
            <p className="text-xs text-[#98A2B3] mt-0.5">
              Track items lent to friends or family with optional return dates.
            </p>
          </div>
          <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <select
              required
              value={selectedItemId}
              onChange={(e) => setSelectedItemId(e.target.value)}
              className="md:col-span-4 px-3.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
            >
              <option value="">Select available item…</option>
              {availableItems.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.title} ({COLLECTION_META[i.collectionType].singular})
                </option>
              ))}
            </select>
            <input
              type="text"
              required
              value={borrowerName}
              onChange={(e) => setBorrowerName(e.target.value)}
              placeholder="Borrower name"
              className="md:col-span-3 px-3.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm text-[#F1F3F5] placeholder:text-[#667085] focus:outline-none focus:border-[#D99B26]"
            />
            <input
              type="text"
              value={contact}
              onChange={(e) => setContact(e.target.value)}
              placeholder="Contact (optional)"
              className="md:col-span-2 px-3.5 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm text-[#F1F3F5] placeholder:text-[#667085] focus:outline-none focus:border-[#D99B26]"
            />
            <input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              aria-label="Due date"
              className="md:col-span-2 px-3 py-2 rounded-lg bg-[#0D0F12] border border-[#252B36] text-sm font-mono text-[#F1F3F5] focus:outline-none focus:border-[#D99B26]"
            />
            <button
              type="submit"
              disabled={saving || availableItems.length === 0}
              className="md:col-span-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#D99B26] text-[#0D0F12] text-sm font-semibold hover:bg-[#E6AC3C] disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <ArrowUpRight className="w-4 h-4" />
              Lend
            </button>
          </form>
        </section>
      )}

      {/* Active Loans */}
      <section className="space-y-3">
        <div className="flex items-baseline justify-between">
          <h2 className="font-display text-lg font-semibold text-[#F1F3F5]">Active Loans</h2>
          <span className="font-mono tabular-nums text-xs text-[#98A2B3]">{activeLoans.length} out</span>
        </div>

        {activeLoans.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#2C3340] bg-[#151920]/60 py-10 px-6 text-center">
            <p className="text-sm text-[#98A2B3]">All cataloged items are currently in your vault.</p>
          </div>
        ) : (
          <div className="overflow-x-auto border border-[#252B36] rounded-xl bg-[#151920]">
            <table className="w-full text-left border-collapse min-w-[680px]">
              <thead>
                <tr className="border-b border-[#252B36] text-xs font-medium text-[#98A2B3]">
                  <th className="py-3 px-4">Item</th>
                  <th className="py-3 px-3">Borrower</th>
                  <th className="py-3 px-3">Loaned</th>
                  <th className="py-3 px-3">Due</th>
                  <th className="py-3 px-3">Status</th>
                  {canEdit && <th className="py-3 px-4 text-right">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E232C] text-sm">
                {activeLoans.map((loan) => {
                  const overdue = Boolean(loan.dueDate && loan.dueDate < today);
                  return (
                    <tr key={loan.id} className="hover:bg-[#1C212A] transition-colors">
                      <td className="py-3 px-4">
                        <p className="font-medium text-[#F1F3F5]">{loan.itemTitle}</p>
                        <p className="text-xs text-[#98A2B3]">{COLLECTION_META[loan.collectionType].singular}</p>
                      </td>
                      <td className="py-3 px-3">
                        <p className="text-[#F1F3F5]">{loan.borrowerName}</p>
                        {loan.borrowerContact && (
                          <p className="text-xs text-[#98A2B3]">{loan.borrowerContact}</p>
                        )}
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums text-xs text-[#98A2B3]">
                        {loan.loanDate}
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums text-xs text-[#F1F3F5]">
                        {loan.dueDate || 'No due date'}
                      </td>
                      <td className="py-3 px-3 text-xs">
                        {overdue ? (
                          <span className="inline-flex items-center gap-1 text-rose-400 font-medium">
                            <AlertCircle className="w-3.5 h-3.5" />
                            Overdue
                          </span>
                        ) : (
                          <span className="text-[#E6AC3C]">Out on loan</span>
                        )}
                      </td>
                      {canEdit && (
                        <td className="py-3 px-4 text-right">
                          <button
                            onClick={() => onReturnLoan(loan)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1C212A] border border-[#2C3340] text-xs font-medium text-[#F1F3F5] hover:border-emerald-500/60 transition-colors cursor-pointer"
                          >
                            <UserCheck className="w-3.5 h-3.5 text-emerald-400" />
                            Return
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Returned History */}
      {returnedLoans.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-baseline justify-between">
            <h2 className="font-display text-lg font-semibold text-[#F1F3F5]">Return History</h2>
            <span className="font-mono tabular-nums text-xs text-[#98A2B3]">
              {returnedLoans.length} completed
            </span>
          </div>
          <div className="overflow-x-auto border border-[#252B36] rounded-xl bg-[#151920]">
            <table className="w-full text-left border-collapse min-w-[600px]">
              <thead>
                <tr className="border-b border-[#252B36] text-xs font-medium text-[#98A2B3]">
                  <th className="py-2.5 px-4">Item</th>
                  <th className="py-2.5 px-3">Borrower</th>
                  <th className="py-2.5 px-3">Out</th>
                  <th className="py-2.5 px-4 text-right">Returned</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E232C] text-sm">
                {returnedLoans.map((loan) => (
                  <tr key={loan.id}>
                    <td className="py-2.5 px-4 text-[#F1F3F5]">{loan.itemTitle}</td>
                    <td className="py-2.5 px-3 text-[#98A2B3]">{loan.borrowerName}</td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-xs text-[#98A2B3]">
                      {loan.loanDate}
                    </td>
                    <td className="py-2.5 px-4 text-right text-xs text-emerald-400">
                      <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {loan.returnedDate || 'Returned'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
