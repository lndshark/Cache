import { AlertCircle, Check, ExternalLink, Loader2, TrendingUp, X } from 'lucide-react';
import { CURRENCY_SYMBOLS, CurrencyCode } from '../types';

export interface MarketValuationQuote {
  provider: 'PriceCharting' | 'Discogs' | 'eBay';
  estimatedValue: number;
  low: number;
  high: number;
  currency: string;
  matchedTitle: string;
  gradeLabel: string;
  methodology: string;
  sampleCount?: number;
  url?: string;
  tiers?: Array<{ label: string; value: number }>;
  updatedAt: string;
}

export interface ReferenceValuationFallback {
  estimatedValue: number;
  low: number;
  high: number;
  methodology: string;
  updatedAt: string;
}

export interface MarketValuationResult {
  quotes: MarketValuationQuote[];
  recommended: MarketValuationQuote | null;
  providersConfigured: {
    pricecharting: boolean;
    discogs: boolean;
    ebay: boolean;
  };
  errors: Array<{ provider: string; message: string }>;
  fallbackEstimate: ReferenceValuationFallback;
  updatedAt: string;
}

export interface MarketValuationParams {
  type: 'books' | 'movies' | 'comics' | 'cards' | 'music' | 'games';
  query: string;
  barcode?: string;
  condition?: string;
  format?: string;
  grade?: string;
  releaseYear?: number | string;
  purchasePrice?: number | string;
}

export async function fetchMarketValuation(
  params: MarketValuationParams
): Promise<MarketValuationResult> {
  const sp = new URLSearchParams({ type: params.type });
  if (params.query.trim()) sp.set('q', params.query.trim());
  if (params.barcode?.trim()) sp.set('barcode', params.barcode.trim());
  if (params.condition) sp.set('condition', params.condition);
  if (params.format) sp.set('format', params.format);
  if (params.grade) sp.set('grade', params.grade);
  if (params.releaseYear) sp.set('releaseYear', String(params.releaseYear));
  if (params.purchasePrice !== undefined && params.purchasePrice !== '') {
    sp.set('purchasePrice', String(params.purchasePrice));
  }

  const res = await fetch(`/api/valuation/market?${sp.toString()}`);
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(data?.error || 'Market valuation lookup failed.');
  }
  return data as MarketValuationResult;
}

function fmtPrice(value: number, quoteCurrency: string | undefined, fallbackCurrency: CurrencyCode): string {
  const code = (quoteCurrency || fallbackCurrency).toUpperCase();
  const sym =
    (CURRENCY_SYMBOLS as Record<string, string>)[code] ||
    CURRENCY_SYMBOLS[fallbackCurrency] ||
    '$';
  return `${sym}${value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

interface MarketValuationPanelProps {
  loading: boolean;
  error: string;
  result: MarketValuationResult | null;
  currency: CurrencyCode;
  applying?: boolean;
  onApply: (value: number, sourceLabel: string) => void;
  onClose: () => void;
  applyButtonLabel?: string;
}

export function MarketValuationPanel({
  loading,
  error,
  result,
  currency,
  applying = false,
  onApply,
  onClose,
  applyButtonLabel = 'Apply',
}: MarketValuationPanelProps) {
  const anyConfigured = Boolean(
    result?.providersConfigured.pricecharting ||
      result?.providersConfigured.discogs ||
      result?.providersConfigured.ebay
  );

  return (
    <div className="rounded-xl bg-[#151920] border border-[#252B36] p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F1F3F5]">
          <TrendingUp className={`w-3.5 h-3.5 text-[#D99B26] ${loading ? 'animate-pulse' : ''}`} />
          Market Valuation Quotes
        </p>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close market valuation panel"
          className="text-[#98A2B3] hover:text-[#F1F3F5] cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {loading && (
        <p className="inline-flex items-center gap-2 text-xs text-[#E6AC3C]">
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          Checking configured market valuation providers…
        </p>
      )}

      {!loading && error && (
        <p className="inline-flex items-center gap-1.5 text-xs text-rose-400">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          {error}
        </p>
      )}

      {!loading && result && (
        <div className="space-y-3">
          {!anyConfigured && (
            <p className="text-[11px] text-[#98A2B3] leading-relaxed bg-[#0D0F12] border border-[#252B36] rounded-lg px-3 py-2">
              No live market valuation keys are configured yet. Add <span className="font-mono text-[#F1F3F5]">PRICECHARTING_API_TOKEN</span>, <span className="font-mono text-[#F1F3F5]">DISCOGS_TOKEN</span>, or <span className="font-mono text-[#F1F3F5]">EBAY_CLIENT_ID</span> / <span className="font-mono text-[#F1F3F5]">EBAY_CLIENT_SECRET</span> in Settings → External Metadata Services for live market comps.
            </p>
          )}

          {result.quotes.length > 0 && (
            <div className="space-y-2.5">
              {result.quotes.map((quote, idx) => {
                const isRecommended =
                  result.recommended?.provider === quote.provider &&
                  result.recommended?.matchedTitle === quote.matchedTitle;
                return (
                  <div
                    key={`${quote.provider}-${idx}`}
                    className={`rounded-lg bg-[#0D0F12] border p-3 space-y-2.5 ${
                      isRecommended ? 'border-[#D99B26]/60' : 'border-[#252B36]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-semibold text-[#F1F3F5]">
                            {quote.provider}
                          </span>
                          <span className="text-[11px] text-[#D99B26] font-medium">
                            {quote.gradeLabel}
                          </span>
                          {quote.url && (
                            <a
                              href={quote.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-0.5 text-[11px] text-[#98A2B3] hover:text-[#F1F3F5]"
                            >
                              Source
                              <ExternalLink className="w-2.5 h-2.5" />
                            </a>
                          )}
                        </div>
                        <p className="text-[11px] text-[#98A2B3] truncate">
                          {quote.matchedTitle}
                        </p>
                      </div>

                      <button
                        type="button"
                        disabled={applying}
                        onClick={() => onApply(quote.estimatedValue, `${quote.provider} (${quote.gradeLabel})`)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#D99B26] text-[#0D0F12] text-[11px] font-semibold hover:bg-[#E6AC3C] disabled:opacity-50 shrink-0 cursor-pointer"
                      >
                        <Check className="w-3 h-3" />
                        {applyButtonLabel}
                      </button>
                    </div>

                    <div className="flex items-baseline gap-3 flex-wrap">
                      <span className="font-mono tabular-nums text-base font-semibold text-[#F1F3F5]">
                        {fmtPrice(quote.estimatedValue, quote.currency, currency)}
                      </span>
                      <span className="font-mono tabular-nums text-[11px] text-[#98A2B3]">
                        Range {fmtPrice(quote.low, quote.currency, currency)} –{' '}
                        {fmtPrice(quote.high, quote.currency, currency)}
                      </span>
                    </div>

                    <p className="text-[11px] text-[#667085]">{quote.methodology}</p>

                    {quote.tiers && quote.tiers.length > 0 && (
                      <div className="pt-2 border-t border-[#1C212A] space-y-1.5">
                        <p className="text-[10px] uppercase tracking-wider text-[#667085] font-medium">
                          Select grade / condition tier
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {quote.tiers.map((tier) => {
                            const selected = tier.label === quote.gradeLabel;
                            return (
                              <button
                                key={tier.label}
                                type="button"
                                disabled={applying}
                                onClick={() => onApply(tier.value, `${quote.provider} (${tier.label})`)}
                                className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md border text-[11px] font-mono tabular-nums transition-colors cursor-pointer disabled:opacity-50 ${
                                  selected
                                    ? 'bg-[#D99B26]/15 border-[#D99B26]/60 text-[#E6AC3C]'
                                    : 'bg-[#151920] border-[#252B36] text-[#98A2B3] hover:text-[#F1F3F5] hover:border-[#3A4352]'
                                }`}
                              >
                                <span className="font-sans">{tier.label}</span>
                                <span className="text-[#F1F3F5]">
                                  {fmtPrice(tier.value, quote.currency, currency)}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {anyConfigured && result.quotes.length === 0 && result.errors.length === 0 && (
            <p className="text-xs text-[#98A2B3]">
              No live market quotes matched this title or barcode. You can apply the reference estimate below.
            </p>
          )}

          {result.errors.length > 0 && (
            <div className="space-y-1">
              {result.errors.map((err, i) => (
                <p key={`${err.provider}-${i}`} className="inline-flex items-center gap-1.5 text-[11px] text-amber-400">
                  <AlertCircle className="w-3 h-3 shrink-0" />
                  {err.provider}: {err.message}
                </p>
              ))}
            </div>
          )}

          {/* Reference Formula Fallback */}
          {result.fallbackEstimate && (
            <div className="flex items-center justify-between gap-3 rounded-lg bg-[#0D0F12]/70 border border-[#252B36] px-3 py-2.5">
              <div className="min-w-0">
                <p className="text-[11px] font-medium text-[#98A2B3]">
                  Reference Estimate <span className="text-[#667085]">(Formula fallback)</span>
                </p>
                <p className="font-mono tabular-nums text-xs text-[#F1F3F5] mt-0.5">
                  {fmtPrice(result.fallbackEstimate.estimatedValue, currency, currency)}
                  <span className="text-[11px] text-[#667085] ml-2">
                    ({fmtPrice(result.fallbackEstimate.low, currency, currency)} –{' '}
                    {fmtPrice(result.fallbackEstimate.high, currency, currency)})
                  </span>
                </p>
              </div>
              <button
                type="button"
                disabled={applying}
                onClick={() =>
                  onApply(result.fallbackEstimate.estimatedValue, 'Reference Estimate')
                }
                className="px-2.5 py-1.5 rounded-lg bg-[#1C212A] border border-[#2C3340] text-[11px] font-medium text-[#F1F3F5] hover:border-[#D99B26] shrink-0 cursor-pointer disabled:opacity-50"
              >
                Use fallback
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
