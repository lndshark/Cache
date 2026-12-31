import {
  COLLECTION_META,
  CollectionItem,
  SaleItemSnapshot,
  SaleRecord,
  makeSafeId,
} from '../types';

export const COMMON_SALE_PLATFORMS: readonly string[] = [
  'eBay',
  'Local / Cash',
  'Facebook Marketplace',
  'Mercari',
  'Comic Shop / LCS',
  'Used Bookstore',
  'Discogs',
  'TCGplayer',
  'Whatnot',
  'Private Sale',
  'Heritage / Auction',
  'Trade Show / Con',
];

function roundMoney(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
}

/**
 * Allocates a gross sale price across one or more sold items proportionally by
 * estimated value (falling back to purchase price, then equal shares) so the
 * sum of allocated shares always equals the gross sale price to the cent.
 */
export function allocateLotSalePrices(
  items: Array<{ id: string; quantity: number; purchasePrice: number; currentValue: number }>,
  grossSalePrice: number
): Map<string, number> {
  const result = new Map<string, number>();
  const total = Math.max(0, roundMoney(grossSalePrice));
  if (items.length === 0) return result;
  if (items.length === 1) {
    result.set(items[0].id, total);
    return result;
  }

  const valueWeights = items.map((i) => Math.max(0, i.currentValue) * Math.max(1, i.quantity || 1));
  const valueWeightSum = valueWeights.reduce((s, w) => s + w, 0);

  const costWeights = items.map((i) => Math.max(0, i.purchasePrice) * Math.max(1, i.quantity || 1));
  const costWeightSum = costWeights.reduce((s, w) => s + w, 0);

  const weights =
    valueWeightSum > 0
      ? valueWeights
      : costWeightSum > 0
      ? costWeights
      : items.map(() => 1);
  const weightSum = weights.reduce((s, w) => s + w, 0) || items.length;

  let assigned = 0;
  for (let i = 0; i < items.length; i += 1) {
    if (i === items.length - 1) {
      result.set(items[i].id, Math.max(0, roundMoney(total - assigned)));
    } else {
      const share = roundMoney((total * weights[i]) / weightSum);
      result.set(items[i].id, share);
      assigned += share;
    }
  }
  return result;
}

export function defaultLotTitle(items: CollectionItem[]): string {
  if (items.length === 0) return 'Item Sale';
  if (items.length === 1) return items[0].title;
  const types = new Set(items.map((i) => i.collectionType));
  if (types.size === 1) {
    const typeLabel = COLLECTION_META[items[0].collectionType].label;
    return `${items.length}-Item ${typeLabel} Lot`;
  }
  return `${items.length}-Item Mixed Lot`;
}

export interface CreateSaleInput {
  items: CollectionItem[];
  familyId: string;
  ownerId: string;
  lotTitle?: string;
  salePrice: number;
  fees?: number;
  shippingCost?: number;
  saleDate?: string;
  buyer?: string;
  platform?: string;
  notes?: string;
}

/**
 * Builds a complete SaleRecord client-side for offline browser vault mode
 * (SQLite/MariaDB mode builds the authoritative snapshot on the server).
 */
export function buildSaleRecord(input: CreateSaleInput): SaleRecord {
  const nowIso = new Date().toISOString();
  const salePrice = Math.max(0, roundMoney(input.salePrice));
  const fees = Math.max(0, roundMoney(input.fees ?? 0));
  const shippingCost = Math.max(0, roundMoney(input.shippingCost ?? 0));
  const netProceeds = roundMoney(salePrice - fees - shippingCost);
  const totalCostBasis = roundMoney(
    input.items.reduce(
      (sum, item) => sum + Math.max(0, item.purchasePrice || 0) * Math.max(1, item.quantity || 1),
      0
    )
  );
  const profit = roundMoney(netProceeds - totalCostBasis);
  const allocations = allocateLotSalePrices(input.items, salePrice);
  const saleType: 'single' | 'lot' = input.items.length > 1 ? 'lot' : 'single';
  const saleDate = (input.saleDate || nowIso.slice(0, 10)).slice(0, 10);

  const snapshots: SaleItemSnapshot[] = input.items.map((item) => ({
    id: makeSafeId('sitem'),
    itemId: item.id,
    collectionType: item.collectionType,
    title: item.title,
    subtitle: item.subtitle,
    creator: item.creator,
    barcode: item.barcode,
    format: item.format,
    condition: item.condition,
    quantity: Math.max(1, item.quantity || 1),
    purchasePrice: Math.max(0, roundMoney(item.purchasePrice || 0)),
    estimatedValue: Math.max(0, roundMoney(item.currentValue || 0)),
    coverUrl: item.coverUrl,
    allocatedSalePrice: allocations.get(item.id) ?? 0,
  }));

  return {
    id: makeSafeId('sale'),
    familyId: input.familyId,
    ownerId: input.ownerId,
    saleType,
    lotTitle: (input.lotTitle?.trim() || defaultLotTitle(input.items)).slice(0, 240),
    salePrice,
    fees,
    shippingCost,
    netProceeds,
    totalCostBasis,
    profit,
    saleDate,
    buyer: input.buyer?.trim().slice(0, 120) || undefined,
    platform: input.platform?.trim().slice(0, 80) || undefined,
    notes: input.notes?.trim().slice(0, 2000) || undefined,
    items: snapshots,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export function summarizeSales(sales: SaleRecord[]) {
  let grossRevenue = 0;
  let totalFees = 0;
  let totalShipping = 0;
  let netProceeds = 0;
  let totalCostBasis = 0;
  let totalProfit = 0;
  let totalItemsSold = 0;
  let lotSalesCount = 0;

  for (const s of sales) {
    grossRevenue += s.salePrice || 0;
    totalFees += s.fees || 0;
    totalShipping += s.shippingCost || 0;
    netProceeds += s.netProceeds || 0;
    totalCostBasis += s.totalCostBasis || 0;
    totalProfit += s.profit || 0;
    if (s.saleType === 'lot') lotSalesCount += 1;
    totalItemsSold += Array.isArray(s.items)
      ? s.items.reduce((sum, it) => sum + Math.max(1, it.quantity || 1), 0)
      : 1;
  }

  return {
    count: sales.length,
    lotSalesCount,
    totalItemsSold,
    grossRevenue: roundMoney(grossRevenue),
    totalFees: roundMoney(totalFees),
    totalShipping: roundMoney(totalShipping),
    netProceeds: roundMoney(netProceeds),
    totalCostBasis: roundMoney(totalCostBasis),
    totalProfit: roundMoney(totalProfit),
  };
}

export function exportSalesToCsv(sales: SaleRecord[]): void {
  const headers = [
    'Sale Date',
    'Type',
    'Lot / Title',
    'Items Count',
    'Gross Sale Price',
    'Fees',
    'Shipping',
    'Net Proceeds',
    'Cost Basis',
    'Profit / Loss',
    'Platform',
    'Buyer',
    'Sold Items',
    'Notes',
  ];
  const esc = (v: unknown) => {
    const s = String(v ?? '');
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = sales.map((s) => [
    s.saleDate,
    s.saleType === 'lot' ? 'Lot' : 'Single',
    s.lotTitle,
    s.items.reduce((acc, it) => acc + Math.max(1, it.quantity || 1), 0),
    s.salePrice.toFixed(2),
    s.fees.toFixed(2),
    s.shippingCost.toFixed(2),
    s.netProceeds.toFixed(2),
    s.totalCostBasis.toFixed(2),
    s.profit.toFixed(2),
    s.platform || '',
    s.buyer || '',
    s.items.map((it) => `${it.title} (${COLLECTION_META[it.collectionType]?.singular || it.collectionType})`).join('; '),
    s.notes || '',
  ]);
  const csv = [headers, ...rows].map((row) => row.map(esc).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `cache-sales-history-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
