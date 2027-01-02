import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  BadgeDollarSign,
  BarChart3,
  BookOpen,
  CheckCircle2,
  CreditCard,
  Disc3,
  Film,
  Gamepad2,
  Heart,
  Layers,
  LayoutGrid,
  ListPlus,
  LogOut,
  Menu,
  Plus,
  QrCode,
  ScanSearch,
  Settings,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import {
  ALL_COLLECTION_TYPES,
  AppSection,
  BackupSchedule,
  COLLECTION_META,
  CollectionItem,
  CollectionType,
  CurrencyCode,
  CustomFieldDef,
  FamilyRole,
  LoanRecord,
  MetadataCandidate,
  SaleRecord,
  UserProfile,
  ValuationHistoryEntry,
  ViewLayout,
  makeSafeId,
  normalizeEnabledCollections,
} from './types';
import {
  bulkDeleteLocalSqlItems,
  bulkImportLocalSqlItems,
  changeOwnPassword,
  createLocalSqlLoan,
  createLocalSqlSale,
  createLocalUser,
  deleteLocalSqlCollection,
  deleteLocalSqlCustomField,
  deleteLocalSqlItem,
  deleteLocalSqlSale,
  deleteLocalUser,
  fetchLocalItemValuationHistory,
  fetchLocalVault,
  fetchStorageStatus,
  LocalAccount,
  logoutLocalAccount,
  renameLocalFamily,
  returnLocalSqlLoan,
  saveLocalSqlCustomField,
  saveLocalSqlItem,
  SqlEngine,
  StorageStatus,
  updateLocalProfile,
  updateLocalUser,
} from './lib/localSqlClient';
import {
  clearLocalValuationHistory,
  deleteLocalValuationHistory,
  getLocalValuationHistory,
  recordLocalBulkValuationEntries,
  recordLocalValuationEntry,
} from './lib/valuationHistory';
import {
  getLastBackupTimestamp,
  loadEncryptedSnapshot,
  saveEncryptedSnapshot,
  saveLastBackupTimestamp,
} from './lib/offlineCache';
import { exportCollectionClzCsv, exportItemsToCsv, exportVaultToJson } from './lib/exportImport';
import {
  ImportedCardData,
  ImportedChecklistData,
} from './lib/cardImport';
import {
  ImportMatchCandidate,
  ImportedUniversalItem,
  ParsedAutoImportPayload,
  buildPartialItemFromImport,
  evaluateImportMatches,
  isAllowedImporterOrigin,
  parseAutoImportJson,
} from './lib/autoImporter';
import {
  CardMatchCandidate,
  ChecklistMatchNotice,
  evaluateCardImportMatches,
  markBrowserChecklistsForCard,
} from './lib/checklistMatch';
import { buildSampleCustomFields, buildSampleItems } from './lib/seedData';
import { useOnlineStatus } from './hooks/usePWA';
import { AuthGate } from './components/AuthGate';
import { CollectionBrowser } from './components/CollectionBrowser';
import { BarcodeScannerModal } from './components/BarcodeScannerModal';
import { BatchAddModal } from './components/BatchAddModal';
import { ImportMatchModal } from './components/ImportMatchModal';
import { ItemFormModal } from './components/ItemFormModal';
import { ItemDetailDrawer } from './components/ItemDetailDrawer';
import { LoansView } from './components/LoansView';
import { SalesView } from './components/SalesView';
import { SellItemsModal, SellSubmissionPayload } from './components/SellItemsModal';
import { buildSaleRecord } from './lib/sales';
import { ReportsView } from './components/ReportsView';
import { LocationsView } from './components/LocationsView';
import { LocationQrModal } from './components/LocationQrModal';
import { LocalUsersView } from './components/LocalUsersView';
import { DatabaseConfigPanel } from './components/DatabaseConfigPanel';
import { SettingsView } from './components/SettingsView';
import { PWAInstallButton } from './components/PWAInstallButton';
import { MetadataSyncProvider } from './components/MetadataSyncContext';
import { BackgroundSyncBar } from './components/BackgroundSyncBar';
import { clearLocationQueryFromWindowUrl, getLocationFromWindowUrl } from './lib/locationQr';

type RuntimeMode = 'none' | 'sql' | 'browser';

const LOCAL_SCOPE = 'local_guest_vault';
const LOCAL_FAMILY_ID = 'local_vault';
const LOCAL_UID = 'local_owner';

const COLLECTION_NAV: { id: AppSection; label: string; icon: typeof BookOpen }[] = [
  { id: 'all', label: 'All Items', icon: LayoutGrid },
  { id: 'books', label: 'Books', icon: BookOpen },
  { id: 'movies', label: 'Movies', icon: Film },
  { id: 'comics', label: 'Comics', icon: Layers },
  { id: 'cards', label: 'Cards', icon: CreditCard },
  { id: 'music', label: 'Music', icon: Disc3 },
  { id: 'games', label: 'Video Games', icon: Gamepad2 },
];

const MGMT_NAV: { id: AppSection; label: string; icon: typeof Users }[] = [
  { id: 'wishlist', label: 'Wishlist', icon: Heart },
  { id: 'loans', label: 'Loans', icon: ArrowLeftRight },
  { id: 'sales', label: 'Sales', icon: BadgeDollarSign },
  { id: 'reports', label: 'Reports', icon: BarChart3 },
  { id: 'locations', label: 'Locations', icon: QrCode },
  { id: 'family', label: 'Users & Family', icon: Users },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export default function App() {
  const isOnline = useOnlineStatus();

  const [authReady, setAuthReady] = useState(false);
  const [runtimeMode, setRuntimeMode] = useState<RuntimeMode>('none');
  const [storageStatus, setStorageStatus] = useState<StorageStatus | null>(null);
  const [sqlEngine, setSqlEngine] = useState<SqlEngine>('sqlite');
  const [sqlUsers, setSqlUsers] = useState<LocalAccount[]>([]);

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [familyName, setFamilyName] = useState('Personal Vault');
  const [myRole, setMyRole] = useState<FamilyRole>('owner');

  const [items, setItems] = useState<CollectionItem[]>([]);
  const itemsRef = useRef<CollectionItem[]>(items);
  itemsRef.current = items;
  const [matchedExistingOnOpen, setMatchedExistingOnOpen] = useState(false);
  const [matchedReasonLabel, setMatchedReasonLabel] = useState('');
  const [skipAutoMatchOnOpen, setSkipAutoMatchOnOpen] = useState(false);
  const [pendingAppMatchPrompt, setPendingAppMatchPrompt] = useState<
    | {
        id: number;
        kind: 'item';
        item: ImportedUniversalItem;
        candidates: ImportMatchCandidate[];
      }
    | {
        id: number;
        kind: 'card';
        card: ImportedCardData;
        candidates: CardMatchCandidate[];
      }
    | null
  >(null);
  const [customFieldDefs, setCustomFieldDefs] = useState<CustomFieldDef[]>([]);
  const [loans, setLoans] = useState<LoanRecord[]>([]);
  const [sales, setSales] = useState<SaleRecord[]>([]);

  const [activeSection, setActiveSection] = useState<AppSection>('all');
  const [viewLayout, setViewLayout] = useState<ViewLayout>('grid');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [scannerOpen, setScannerOpen] = useState(false);
  const [batchAddOpen, setBatchAddOpen] = useState(false);
  const [sellModalItems, setSellModalItems] = useState<CollectionItem[] | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<Partial<CollectionItem> | null>(null);
  const [selectedItem, setSelectedItem] = useState<CollectionItem | null>(null);
  const [isSeeding, setIsSeeding] = useState(false);
  const [sessionPassphrase, setSessionPassphrase] = useState('');
  const [lastBackupAt, setLastBackupAt] = useState<string | null>(null);
  const [pendingTcdbImport, setPendingTcdbImport] = useState<{
    id: number;
    data: ParsedAutoImportPayload;
  } | null>(null);
  const [incomingTcdbCard, setIncomingTcdbCard] = useState<{
    id: number;
    card: ImportedCardData;
  } | null>(null);
  const [incomingImportedItem, setIncomingImportedItem] = useState<{
    id: number;
    item: ImportedUniversalItem;
  } | null>(null);
  const [incomingTcdbChecklist, setIncomingTcdbChecklist] = useState<{
    id: number;
    checklist: ImportedChecklistData;
  } | null>(null);
  const [incomingSeriesNav, setIncomingSeriesNav] = useState<{
    id: number;
    collectionType: CollectionType;
    series: string;
    fromWishlist: boolean;
    mode?: 'series' | 'genre' | 'author';
  } | null>(null);
  const [incomingMusicNav, setIncomingMusicNav] = useState<{
    id: number;
    mode: 'artist' | 'style' | 'genre';
    key: string;
    fromWishlist: boolean;
  } | null>(null);
  const [incomingTagNav, setIncomingTagNav] = useState<{
    id: number;
    tag: string;
  } | null>(null);
  const [incomingLocationNav, setIncomingLocationNav] = useState<{
    id: number;
    location: string;
  } | null>(null);
  const [pendingLocationQr, setPendingLocationQr] = useState<string | null>(() =>
    getLocationFromWindowUrl()
  );
  const [qrModalLocation, setQrModalLocation] = useState<string | null>(null);
  const [checklistRevision, setChecklistRevision] = useState(0);
  const [checklistNotice, setChecklistNotice] = useState('');

  const isSqlMode = runtimeMode === 'sql' && Boolean(profile);
  const activeFamilyId = profile?.familyId || LOCAL_FAMILY_ID;
  const activeUid = profile?.uid || LOCAL_UID;
  const activeCurrency: CurrencyCode = profile?.currency || 'USD';
  const canEdit = runtimeMode === 'browser' || myRole === 'owner' || myRole === 'editor';
  const cacheScope = isSqlMode ? `sql_${sqlEngine}_${activeFamilyId}` : LOCAL_SCOPE;

  const loadSqlVault = useCallback(async () => {
    const data = await fetchLocalVault();
    setFamilyName(data.familyName);
    setItems(data.items);
    setCustomFieldDefs(data.customFieldDefs);
    setLoans(data.loans);
    setSales(data.sales || []);
    setSqlUsers(data.users);
    setSqlEngine(data.engine);
  }, []);

  // Boot: check SQL storage status
  useEffect(() => {
    fetchStorageStatus()
      .then((s) => {
        setStorageStatus(s);
        setSqlEngine(s.activeEngine);
      })
      .catch(() => {})
      .finally(() => {
        setAuthReady(true);
      });
  }, []);

  // Keep a ref to runtimeMode so cross-tab listeners always know if this tab is signed in / unlocked
  const runtimeModeRef = useRef<RuntimeMode>(runtimeMode);
  useEffect(() => {
    runtimeModeRef.current = runtimeMode;
  }, [runtimeMode]);

  // Apply scanned ?location=... deep-link as soon as the vault is unlocked/signed in
  useEffect(() => {
    if (runtimeMode === 'none' || !pendingLocationQr) return;
    const loc = pendingLocationQr;
    setPendingLocationQr(null);
    clearLocationQueryFromWindowUrl();
    setActiveSection('all');
    setIncomingLocationNav({ id: Date.now(), location: loc });
  }, [runtimeMode, pendingLocationQr]);

  // Origin-locked receiver for 1-click "Send to Cache" from Universal Auto-Importer (Tampermonkey / Chrome Extension)
  useEffect(() => {
    const ALLOWED_HANDSHAKE_ORIGINS = [
      'https://www.tcdb.com',
      'https://tcdb.com',
      'https://www.themoviedb.org',
      'https://www.imdb.com',
      'https://www.amazon.com',
      'https://www.discogs.com',
      'https://books.google.com',
      'https://comicvine.gamespot.com',
      'https://openlibrary.org',
      'https://www.igdb.com',
      'https://covrprice.com',
    ];
    const tabId = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const channel =
      typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('cache_tcdb_relay_v1') : null;

    const handleRelayMessage = (ev: MessageEvent) => {
      const msg = ev.data;
      if (!msg || typeof msg !== 'object' || msg.sender === tabId) return;
      if (msg.type === 'CACHE_TCDB_RELAY' && runtimeModeRef.current !== 'none') {
        try {
          const raw = typeof msg.payload === 'string' ? msg.payload : JSON.stringify(msg.payload);
          const parsed = parseAutoImportJson(raw);
          setPendingTcdbImport({ id: Date.now() + Math.random(), data: parsed });
          channel?.postMessage({ type: 'CACHE_TCDB_RELAY_ACK', sender: tabId, relayId: msg.relayId });
        } catch {
          // ignore malformed
        }
      }
    };
    channel?.addEventListener('message', handleRelayMessage);

    const handleMessage = (event: MessageEvent) => {
      const isAllowedExternal = isAllowedImporterOrigin(event.origin);
      const isLocalBridge = event.origin === window.location.origin && event.source === window;
      if (!isAllowedExternal && !isLocalBridge) return;

      const data = event.data;
      if (!data || typeof data !== 'object' || data.type !== 'CACHE_TCDB_PAYLOAD') return;
      try {
        const raw = typeof data.payload === 'string' ? data.payload : JSON.stringify(data.payload);
        const parsed = parseAutoImportJson(raw);

        if (isLocalBridge) {
          // Delivered directly into this already-open Cache tab by Tampermonkey or Chrome Extension
          setPendingTcdbImport({ id: Date.now() + Math.random(), data: parsed });
          if (data.id) {
            window.postMessage({ type: 'CACHE_TCDB_BRIDGE_ACK', id: data.id }, window.location.origin);
          }
          return;
        }

        // Direct window.open handshake from tcdb.com: acknowledge TCDB immediately
        if (event.source && 'postMessage' in event.source) {
          (event.source as Window).postMessage({ type: 'CACHE_TCDB_ACK' }, event.origin);
        }

        // If this tab is NOT signed in yet, try relaying to an already-signed-in Cache tab first
        if (runtimeModeRef.current === 'none' && channel) {
          const relayId = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
          let relayed = false;
          const onAck = (ackEv: MessageEvent) => {
            if (ackEv.data?.type === 'CACHE_TCDB_RELAY_ACK' && ackEv.data?.relayId === relayId) {
              relayed = true;
              channel.removeEventListener('message', onAck);
              try {
                window.close();
              } catch {
                // ignore if browser blocks window.close
              }
            }
          };
          channel.addEventListener('message', onAck);
          channel.postMessage({ type: 'CACHE_TCDB_RELAY', sender: tabId, relayId, payload: data.payload });
          setTimeout(() => {
            channel.removeEventListener('message', onAck);
            if (!relayed) {
              setPendingTcdbImport({ id: Date.now() + Math.random(), data: parsed });
            }
          }, 300);
          return;
        }

        setPendingTcdbImport({ id: Date.now() + Math.random(), data: parsed });
      } catch {
        // Ignore malformed payloads
      }
    };

    window.addEventListener('message', handleMessage);

    // If opened by the TCDB companion script, notify opener that Cache is ready
    const params = new URLSearchParams(window.location.search);
    if (window.opener && (params.get('tcdb_import') === '1' || window.location.hash === '#tcdb-import')) {
      for (const origin of ALLOWED_HANDSHAKE_ORIGINS) {
        try {
          (window.opener as Window).postMessage({ type: 'CACHE_TCDB_READY' }, origin);
        } catch {
          // ignore
        }
      }
      if (params.has('tcdb_import')) {
        params.delete('tcdb_import');
        const nextSearch = params.toString();
        window.history.replaceState(
          null,
          '',
          `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}`
        );
      }
    }

    return () => {
      window.removeEventListener('message', handleMessage);
      channel?.removeEventListener('message', handleRelayMessage);
      channel?.close();
    };
  }, []);

  // Route queued Auto-Importer payloads into the matching collection modal or Checklists once unlocked/signed in
  useEffect(() => {
    if (!authReady || runtimeMode === 'none' || !pendingTcdbImport) return;
    const queued = pendingTcdbImport;
    setPendingTcdbImport(null);
    setSelectedItem(null);

    if (queued.data.kind === 'card') {
      setActiveSection('cards');
      const evalResult = evaluateCardImportMatches(itemsRef.current, queued.data.card);
      if (evalResult.confidence === 'ambiguous') {
        setPendingAppMatchPrompt({
          id: queued.id,
          kind: 'card',
          card: queued.data.card,
          candidates: evalResult.candidates,
        });
        return;
      }
      const matchedExisting = evalResult.confidence === 'exact' ? evalResult.bestMatch : null;
      const reason =
        evalResult.confidence === 'exact' && evalResult.candidates[0]
          ? evalResult.candidates[0].reasons.join(' · ')
          : '';
      setMatchedExistingOnOpen(Boolean(matchedExisting));
      setMatchedReasonLabel(reason);
      setSkipAutoMatchOnOpen(false);
      setEditingItem(matchedExisting || { collectionType: 'cards', status: 'owned' });
      setFormOpen(true);
      setIncomingTcdbCard({ id: queued.id, card: queued.data.card });
    } else if (queued.data.kind === 'checklist') {
      setActiveSection('cards');
      setIncomingTcdbChecklist({ id: queued.id, checklist: queued.data.checklist });
    } else if (queued.data.kind === 'item') {
      const incoming = queued.data.item;
      setActiveSection(incoming.collectionType);
      const evalResult = evaluateImportMatches(itemsRef.current, incoming);
      if (evalResult.confidence === 'ambiguous') {
        setPendingAppMatchPrompt({
          id: queued.id,
          kind: 'item',
          item: incoming,
          candidates: evalResult.candidates,
        });
        return;
      }
      const matchedExisting = evalResult.confidence === 'exact' ? evalResult.bestMatch : null;
      const reason =
        evalResult.confidence === 'exact' && evalResult.candidates[0]
          ? evalResult.candidates[0].reasons.join(' · ')
          : '';
      setMatchedExistingOnOpen(Boolean(matchedExisting));
      setMatchedReasonLabel(reason);
      setSkipAutoMatchOnOpen(Boolean(!matchedExisting));
      setEditingItem(
        buildPartialItemFromImport(
          incoming,
          matchedExisting
        )
      );
      setFormOpen(true);
      setIncomingImportedItem({ id: queued.id, item: incoming });
    }
  }, [authReady, runtimeMode, pendingTcdbImport]);

  // Encrypted local offline cache sync
  useEffect(() => {
    if (!authReady || runtimeMode === 'none') return;
    if (profile && !profile.encryptionEnabled) return;

    const timer = setTimeout(() => {
      const nowIso = new Date().toISOString();
      saveEncryptedSnapshot(
        cacheScope,
        {
          familyId: activeFamilyId,
          items,
          customFieldDefs,
          loans,
          sales,
          profile,
          savedAt: nowIso,
        },
        sessionPassphrase || undefined
      );
      saveLastBackupTimestamp(cacheScope, nowIso);
      setLastBackupAt(nowIso);
    }, 1200);

    return () => clearTimeout(timer);
  }, [items, customFieldDefs, loans, sales, profile, cacheScope, activeFamilyId, runtimeMode, authReady, sessionPassphrase]);

  const enterBrowserOfflineMode = useCallback(async () => {
    setRuntimeMode('browser');
    const cached = await loadEncryptedSnapshot(LOCAL_SCOPE);
    if (cached) {
      setItems(cached.items || []);
      setCustomFieldDefs(cached.customFieldDefs || []);
      setLoans(cached.loans || []);
      setSales(cached.sales || []);
      setProfile(cached.profile);
      setLastBackupAt(cached.savedAt);
    } else {
      setItems([]);
      setCustomFieldDefs([]);
      setLoans([]);
      setSales([]);
      setProfile({
        uid: LOCAL_UID,
        displayName: 'Local Collector',
        email: 'local@vault',
        familyId: LOCAL_FAMILY_ID,
        currency: 'USD',
        backupSchedule: 'daily',
        encryptionEnabled: true,
        defaultView: 'grid',
      });
    }
    setMyRole('owner');
    setFamilyName('Browser Encrypted Vault');
  }, []);

  const handleLocalAuthed = useCallback(
    async (payload: {
      user: LocalAccount;
      familyName: string;
      engine: SqlEngine;
    }) => {
      setProfile({
        uid: payload.user.uid,
        displayName: payload.user.displayName,
        email: payload.user.email,
        familyId: payload.user.familyId,
        currency: (payload.user.currency as CurrencyCode) || 'USD',
        backupSchedule: (payload.user.backupSchedule as BackupSchedule) || 'daily',
        lastBackupAt: payload.user.lastBackupAt,
        encryptionEnabled: payload.user.encryptionEnabled,
        defaultView: (payload.user.defaultView as ViewLayout) || 'grid',
        preferredMetadataProviders: payload.user.preferredMetadataProviders,
        enabledCollections: normalizeEnabledCollections(payload.user.enabledCollections),
      });
      setViewLayout((payload.user.defaultView as ViewLayout) || 'grid');
      setFamilyName(payload.familyName);
      setMyRole(payload.user.role);
      setSqlEngine(payload.engine);
      setLastBackupAt(payload.user.lastBackupAt || getLastBackupTimestamp(`sql_${payload.engine}_${payload.user.familyId}`));
      setRuntimeMode('sql');
      await loadSqlVault();
      const s = await fetchStorageStatus().catch(() => null);
      if (s) setStorageStatus(s);
    },
    [loadSqlVault]
  );

  const handleSignOut = async () => {
    if (isSqlMode) {
      await logoutLocalAccount();
    }
    setRuntimeMode('none');
    setProfile(null);
    setItems([]);
    setCustomFieldDefs([]);
    setLoans([]);
    setSales([]);
    setSqlUsers([]);
    setActiveSection('all');
    const s = await fetchStorageStatus().catch(() => null);
    if (s) setStorageStatus(s);
  };

  const [selectedItemHistory, setSelectedItemHistory] = useState<ValuationHistoryEntry[]>([]);
  const [selectedItemHistoryLoading, setSelectedItemHistoryLoading] = useState(false);

  const loadSelectedItemHistory = useCallback(
    async (target: CollectionItem | null) => {
      if (!target) {
        setSelectedItemHistory([]);
        setSelectedItemHistoryLoading(false);
        return;
      }
      if (!isSqlMode) {
        setSelectedItemHistory(getLocalValuationHistory(target.id));
        setSelectedItemHistoryLoading(false);
        return;
      }
      setSelectedItemHistoryLoading(true);
      try {
        const rows = await fetchLocalItemValuationHistory(target.id);
        setSelectedItemHistory(rows);
      } catch {
        setSelectedItemHistory([]);
      } finally {
        setSelectedItemHistoryLoading(false);
      }
    },
    [isSqlMode]
  );

  useEffect(() => {
    void loadSelectedItemHistory(selectedItem);
  }, [selectedItem?.id, selectedItem?.currentValue, loadSelectedItemHistory]);

  const notifyChecklistMatches = useCallback((matches: ChecklistMatchNotice[]) => {
    if (!matches || matches.length === 0) return;
    setChecklistRevision((r) => r + 1);
    const uniqueTitles = Array.from(new Set(matches.map((m) => m.checklistTitle).filter(Boolean)));
    const label =
      uniqueTitles.length === 1
        ? `Marked card off checklist "${uniqueTitles[0]}".`
        : `Marked card off ${uniqueTitles.length} checklists (${uniqueTitles.slice(0, 2).join(', ')}).`;
    setChecklistNotice(label);
    setTimeout(() => {
      setChecklistNotice((cur) => (cur === label ? '' : cur));
    }, 5500);
  }, []);

  const handleSaveItem = async (
    item: CollectionItem,
    isNew: boolean,
    valuationSource?: string
  ) => {
    const previous = isNew ? null : items.find((x) => x.id === item.id) || null;
    if (isSqlMode) {
      const saved = await saveLocalSqlItem(item, isNew, valuationSource, notifyChecklistMatches);
      if (saved.collectionType === 'cards') {
        setChecklistRevision((r) => r + 1);
      }
      setItems((prev) => (isNew ? [saved, ...prev] : prev.map((x) => (x.id === saved.id ? saved : x))));
      if (selectedItem?.id === saved.id) {
        setSelectedItem(saved);
        void loadSelectedItemHistory(saved);
      }
      return;
    }
    recordLocalValuationEntry(
      item.id,
      previous ? previous.currentValue : null,
      previous?.updatedAt || previous?.createdAt,
      previous?.metadataSource,
      item.currentValue,
      valuationSource || (isNew ? item.metadataSource || 'Initial Entry' : 'Manual Edit')
    );
    setItems((prev) => (isNew ? [item, ...prev] : prev.map((x) => (x.id === item.id ? item : x))));
    if (item.collectionType === 'cards' && item.status === 'owned') {
      const matched = markBrowserChecklistsForCard(item);
      if (matched.length > 0) {
        notifyChecklistMatches(matched);
      } else {
        setChecklistRevision((r) => r + 1);
      }
    }
    if (selectedItem?.id === item.id) {
      setSelectedItem(item);
      setSelectedItemHistory(getLocalValuationHistory(item.id));
    }
  };

  const handleDeleteItem = async (item: CollectionItem) => {
    if (isSqlMode) {
      await deleteLocalSqlItem(item.id);
      setItems((prev) => prev.filter((x) => x.id !== item.id));
      setLoans((prev) => prev.filter((l) => l.itemId !== item.id));
    } else {
      deleteLocalValuationHistory([item.id]);
      setItems((prev) => prev.filter((x) => x.id !== item.id));
    }
    setSelectedItem(null);
  };

  const handleBulkDeleteItems = async (ids: string[]) => {
    if (ids.length === 0) return;
    const idSet = new Set(ids);

    if (isSqlMode) {
      await bulkDeleteLocalSqlItems(ids);
    } else {
      deleteLocalValuationHistory(ids);
    }
    setItems((prev) => prev.filter((x) => !idSet.has(x.id)));
    setLoans((prev) => prev.filter((l) => !idSet.has(l.itemId)));

    if (selectedItem && idSet.has(selectedItem.id)) setSelectedItem(null);
    if (editingItem?.id && idSet.has(editingItem.id)) {
      setFormOpen(false);
      setEditingItem(null);
    }
  };

  const handleClearCollection = async (
    scope: 'all' | CollectionType,
    includeCustomFields = false
  ) => {
    const targetItems =
      scope === 'all' ? items : items.filter((i) => i.collectionType === scope);
    const targetItemIds = targetItems.map((i) => i.id);
    const targetIdSet = new Set(targetItemIds);
    const targetLoanIds = loans.filter((l) => targetIdSet.has(l.itemId)).map((l) => l.id);
    void targetLoanIds;
    const targetFieldIds = includeCustomFields
      ? customFieldDefs
          .filter((f) => scope === 'all' || f.collectionType === scope)
          .map((f) => f.id)
      : [];
    const targetFieldSet = new Set(targetFieldIds);

    if (isSqlMode) {
      await deleteLocalSqlCollection(scope, includeCustomFields);
      setItems((prev) =>
        scope === 'all' ? [] : prev.filter((i) => i.collectionType !== scope)
      );
      setLoans((prev) =>
        scope === 'all' ? [] : prev.filter((l) => !targetIdSet.has(l.itemId))
      );
      if (includeCustomFields) {
        setCustomFieldDefs((prev) =>
          scope === 'all' ? [] : prev.filter((f) => f.collectionType !== scope)
        );
      }
    } else {
      if (scope === 'all') clearLocalValuationHistory();
      else deleteLocalValuationHistory(targetItemIds);
      setItems((prev) =>
        scope === 'all' ? [] : prev.filter((i) => i.collectionType !== scope)
      );
      setLoans((prev) =>
        scope === 'all' ? [] : prev.filter((l) => !targetIdSet.has(l.itemId))
      );
      if (includeCustomFields) {
        setCustomFieldDefs((prev) =>
          scope === 'all' ? [] : prev.filter((f) => !targetFieldSet.has(f.id))
        );
      }
    }

    if (selectedItem && (scope === 'all' || targetIdSet.has(selectedItem.id))) {
      setSelectedItem(null);
    }
    if (editingItem && (scope === 'all' || (editingItem.id && targetIdSet.has(editingItem.id)))) {
      setFormOpen(false);
      setEditingItem(null);
    }
  };

  const handleLoadSamples = async () => {
    setIsSeeding(true);
    try {
      const sampleItems = buildSampleItems(activeFamilyId, activeUid);
      const sampleFields = buildSampleCustomFields(activeFamilyId, activeUid);
      if (isSqlMode) {
        await bulkImportLocalSqlItems(sampleItems, sampleFields);
        await loadSqlVault();
      } else {
        setItems(sampleItems);
        setCustomFieldDefs(sampleFields);
      }
    } finally {
      setIsSeeding(false);
    }
  };

  const handleCreateLoan = async (
    item: CollectionItem,
    borrowerName: string,
    contact: string,
    dueDate: string
  ) => {
    const today = new Date().toISOString().slice(0, 10);
    const loan: LoanRecord = {
      id: makeSafeId('loan'),
      familyId: activeFamilyId,
      ownerId: activeUid,
      itemId: item.id,
      itemTitle: item.title,
      collectionType: item.collectionType,
      borrowerName,
      borrowerContact: contact,
      loanDate: today,
      dueDate,
      status: 'active',
    };

    if (isSqlMode) {
      const created = await createLocalSqlLoan({
        id: loan.id,
        itemId: item.id,
        borrowerName,
        borrowerContact: contact,
        loanDate: today,
        dueDate,
      });
      setLoans((prev) => [created, ...prev]);
      setItems((prev) =>
        prev.map((x) =>
          x.id === item.id ? { ...x, loanedTo: borrowerName, loanDate: today, loanDueDate: dueDate } : x
        )
      );
      if (selectedItem?.id === item.id) {
        setSelectedItem({ ...item, loanedTo: borrowerName, loanDate: today, loanDueDate: dueDate });
      }
    } else {
      setLoans((prev) => [loan, ...prev]);
      setItems((prev) =>
        prev.map((x) =>
          x.id === item.id ? { ...x, loanedTo: borrowerName, loanDate: today, loanDueDate: dueDate } : x
        )
      );
      if (selectedItem?.id === item.id) {
        setSelectedItem({ ...item, loanedTo: borrowerName, loanDate: today, loanDueDate: dueDate });
      }
    }
  };

  const handleReturnLoanRecord = async (loan: LoanRecord) => {
    const today = new Date().toISOString().slice(0, 10);
    if (isSqlMode) {
      const res = await returnLocalSqlLoan(loan.id);
      setLoans((prev) =>
        prev.map((l) => (l.id === loan.id ? { ...l, status: 'returned', returnedDate: res.returnedDate } : l))
      );
      setItems((prev) =>
        prev.map((x) =>
          x.id === loan.itemId ? { ...x, loanedTo: '', loanDate: '', loanDueDate: '' } : x
        )
      );
      if (selectedItem?.id === loan.itemId) {
        setSelectedItem({ ...selectedItem, loanedTo: '', loanDate: '', loanDueDate: '' });
      }
    } else {
      setLoans((prev) =>
        prev.map((l) => (l.id === loan.id ? { ...l, status: 'returned', returnedDate: today } : l))
      );
      setItems((prev) =>
        prev.map((x) =>
          x.id === loan.itemId ? { ...x, loanedTo: '', loanDate: '', loanDueDate: '' } : x
        )
      );
      if (selectedItem?.id === loan.itemId) {
        setSelectedItem({ ...selectedItem, loanedTo: '', loanDate: '', loanDueDate: '' });
      }
    }
  };

  const handleReturnByItem = async (item: CollectionItem) => {
    const activeLoan = loans.find((l) => l.itemId === item.id && l.status === 'active');
    if (activeLoan) {
      await handleReturnLoanRecord(activeLoan);
    } else {
      setItems((prev) =>
        prev.map((x) => (x.id === item.id ? { ...x, loanedTo: '', loanDate: '', loanDueDate: '' } : x))
      );
      setSelectedItem({ ...item, loanedTo: '', loanDate: '', loanDueDate: '' });
    }
  };

  const handleRecordSale = async (payload: SellSubmissionPayload) => {
    const chosenItems = items.filter((item) => payload.itemIds.includes(item.id));
    if (chosenItems.length === 0) {
      throw new Error('Selected items are no longer in your collection.');
    }

    let createdSale: SaleRecord;
    let removedIds: string[];

    if (isSqlMode) {
      const res = await createLocalSqlSale(payload);
      createdSale = res.sale;
      removedIds = res.removedItemIds;
    } else {
      createdSale = buildSaleRecord({
        items: chosenItems,
        familyId: activeFamilyId,
        ownerId: activeUid,
        lotTitle: payload.lotTitle,
        salePrice: payload.salePrice,
        fees: payload.fees,
        shippingCost: payload.shippingCost,
        saleDate: payload.saleDate,
        buyer: payload.buyer,
        platform: payload.platform,
        notes: payload.notes,
      });
      removedIds = chosenItems.map((i) => i.id);
      deleteLocalValuationHistory(removedIds);
    }

    const removedSet = new Set(removedIds);
    setSales((prev) => [createdSale, ...prev]);
    setItems((prev) => prev.filter((item) => !removedSet.has(item.id)));
    setLoans((prev) => prev.filter((loan) => !removedSet.has(loan.itemId)));
    if (selectedItem && removedSet.has(selectedItem.id)) {
      setSelectedItem(null);
    }
    setChecklistNotice(
      createdSale.saleType === 'lot'
        ? `Sold lot "${createdSale.lotTitle}" (${createdSale.items.length} items) and moved record to Sales.`
        : `Sold "${createdSale.lotTitle}" and moved record to Sales.`
    );
  };

  const handleDeleteSale = async (saleId: string) => {
    if (isSqlMode) {
      await deleteLocalSqlSale(saleId);
    }
    setSales((prev) => prev.filter((s) => s.id !== saleId));
  };

  const handleUpdatePreferences = async (updates: {
    displayName?: string;
    currency?: CurrencyCode;
    defaultView?: ViewLayout;
    backupSchedule?: BackupSchedule;
    encryptionEnabled?: boolean;
    enabledCollections?: CollectionType[];
  }) => {
    const normalizedUpdates = updates.enabledCollections
      ? { ...updates, enabledCollections: normalizeEnabledCollections(updates.enabledCollections) }
      : updates;
    const prevProfile = profile;
    const nextProfile = prevProfile ? { ...prevProfile, ...normalizedUpdates } : prevProfile;
    if (normalizedUpdates.defaultView) setViewLayout(normalizedUpdates.defaultView);
    setProfile(nextProfile);

    if (isSqlMode) {
      try {
        const updatedUser = await updateLocalProfile(normalizedUpdates);
        setProfile((prev) =>
          prev
            ? {
                ...prev,
                displayName: updatedUser.displayName,
                currency: (updatedUser.currency as CurrencyCode) || prev.currency,
                backupSchedule: (updatedUser.backupSchedule as BackupSchedule) || prev.backupSchedule,
                defaultView: (updatedUser.defaultView as ViewLayout) || prev.defaultView,
                encryptionEnabled: updatedUser.encryptionEnabled,
                enabledCollections: normalizeEnabledCollections(updatedUser.enabledCollections),
              }
            : prev
        );
        setSqlUsers((prev) =>
          prev.map((u) => (u.uid === activeUid ? { ...u, ...updatedUser } : u))
        );
      } catch (err) {
        setProfile(prevProfile);
        throw err;
      }
    } else if (nextProfile && nextProfile.encryptionEnabled) {
      // Flush immediately in Browser Offline mode so rapid refresh/logout never drops a toggle
      const nowIso = new Date().toISOString();
      await saveEncryptedSnapshot(
        cacheScope,
        {
          familyId: activeFamilyId,
          items,
          customFieldDefs,
          loans,
          sales,
          profile: nextProfile,
          savedAt: nowIso,
        },
        sessionPassphrase || undefined
      );
      saveLastBackupTimestamp(cacheScope, nowIso);
      setLastBackupAt(nowIso);
    }
  };

  const handleRunBackupNow = async () => {
    const nowIso = new Date().toISOString();
    await saveEncryptedSnapshot(
      cacheScope,
      {
        familyId: activeFamilyId,
        items,
        customFieldDefs,
        loans,
        sales,
        profile,
        savedAt: nowIso,
      },
      sessionPassphrase || undefined
    );
    saveLastBackupTimestamp(cacheScope, nowIso);
    setLastBackupAt(nowIso);
    if (isSqlMode) {
      await updateLocalProfile({ lastBackupAt: nowIso });
    }
  };

  const handleAddCustomField = async (def: CustomFieldDef) => {
    if (isSqlMode) {
      const saved = await saveLocalSqlCustomField(def);
      setCustomFieldDefs((prev) => [...prev, saved]);
    } else {
      setCustomFieldDefs((prev) => [...prev, def]);
    }
  };

  const handleDeleteCustomField = async (fieldId: string) => {
    if (isSqlMode) {
      await deleteLocalSqlCustomField(fieldId);
      setCustomFieldDefs((prev) => prev.filter((d) => d.id !== fieldId));
    } else {
      setCustomFieldDefs((prev) => prev.filter((d) => d.id !== fieldId));
    }
  };

  const handleImportItems = async (
    imported: CollectionItem[],
    incomingFieldDefs: CustomFieldDef[] = [],
    onProgress?: (done: number, total: number) => void,
    options?: { updatedItems?: CollectionItem[] }
  ) => {
    const updatedItems = options?.updatedItems ?? [];
    const totalOps = imported.length + updatedItems.length;
    if (isSqlMode) {
      const chunkSize = 150;
      let completed = 0;
      let sentDefs = false;
      for (let i = 0; i < imported.length; i += chunkSize) {
        const chunk = imported.slice(i, i + chunkSize);
        await bulkImportLocalSqlItems(chunk, !sentDefs ? incomingFieldDefs : []);
        sentDefs = true;
        completed += chunk.length;
        onProgress?.(Math.min(completed, totalOps), totalOps);
      }
      for (let i = 0; i < updatedItems.length; i += chunkSize) {
        const chunk = updatedItems.slice(i, i + chunkSize);
        await bulkImportLocalSqlItems(chunk, !sentDefs ? incomingFieldDefs : [], {
          upsert: true,
          updateMode: 'valuations',
          valuationSource: 'CSV Valuation Update',
        });
        sentDefs = true;
        completed += chunk.length;
        onProgress?.(Math.min(completed, totalOps), totalOps);
      }
      await loadSqlVault();
    } else {
      if (incomingFieldDefs.length > 0) {
        setCustomFieldDefs((prev) => {
          const existing = new Set(prev.map((d) => `${d.collectionType}|${d.fieldKey.toLowerCase()}`));
          const additions = incomingFieldDefs.filter(
            (d) => !existing.has(`${d.collectionType}|${d.fieldKey.toLowerCase()}`)
          );
          return additions.length > 0 ? [...prev, ...additions] : prev;
        });
      }
      setItems((prev) => {
        const prevById = new Map(prev.map((it) => [it.id, it]));
        const updatesById = new Map(updatedItems.map((u) => [u.id, u]));
        const historyChanges: Array<{
          itemId: string;
          prevValue: number | null;
          prevDate?: string;
          prevSource?: string;
          nextValue: number;
          nextSource: string;
        }> = [];
        for (const u of updatedItems) {
          const existing = prevById.get(u.id);
          if (existing) {
            historyChanges.push({
              itemId: u.id,
              prevValue: existing.currentValue,
              prevDate: existing.updatedAt || existing.createdAt,
              prevSource: existing.metadataSource,
              nextValue: u.currentValue,
              nextSource: 'CSV Valuation Update',
            });
          }
        }
        const nextExisting =
          updatesById.size > 0
            ? prev.map((it) => updatesById.get(it.id) ?? it)
            : prev;
        const existingIds = new Set(nextExisting.map((it) => it.id));
        const trulyNew = imported.filter((it) => !existingIds.has(it.id));
        for (const n of trulyNew) {
          if (n.currentValue > 0) {
            historyChanges.push({
              itemId: n.id,
              prevValue: null,
              nextValue: n.currentValue,
              nextSource: n.metadataSource || 'CSV Import',
            });
          }
        }
        recordLocalBulkValuationEntries(historyChanges);
        return trulyNew.length > 0 ? [...trulyNew, ...nextExisting] : nextExisting;
      });
      onProgress?.(totalOps, totalOps);
    }
  };

  const enabledCollections = useMemo(
    () => normalizeEnabledCollections(profile?.enabledCollections),
    [profile?.enabledCollections]
  );

  const enabledCollectionSet = useMemo(() => new Set<CollectionType>(enabledCollections), [enabledCollections]);

  const visibleItems = useMemo(
    () => items.filter((i) => enabledCollectionSet.has(i.collectionType)),
    [items, enabledCollectionSet]
  );

  const visibleCollectionNav = useMemo(
    () =>
      COLLECTION_NAV.filter(
        (nav) => nav.id === 'all' || enabledCollectionSet.has(nav.id as CollectionType)
      ),
    [enabledCollectionSet]
  );

  useEffect(() => {
    if (
      ALL_COLLECTION_TYPES.includes(activeSection as CollectionType) &&
      !enabledCollectionSet.has(activeSection as CollectionType)
    ) {
      setActiveSection('all');
    }
  }, [activeSection, enabledCollectionSet]);

  const collectionCounts = useMemo(() => {
    const counts: Record<string, number> = {
      all: visibleItems.length,
      books: 0,
      movies: 0,
      comics: 0,
      cards: 0,
      music: 0,
      games: 0,
      wishlist: visibleItems.filter((i) => i.status === 'wishlist').length,
      loans: loans.filter((l) => l.status === 'active').length,
      sales: sales.length,
    };
    visibleItems.forEach((i) => {
      counts[i.collectionType] = (counts[i.collectionType] || 0) + 1;
    });
    return counts;
  }, [visibleItems, loans, sales]);

  const existingSalePlatforms = useMemo(
    () =>
      Array.from(
        new Set(sales.map((s) => s.platform?.trim() || '').filter(Boolean))
      ),
    [sales]
  );

  const existingLocations = useMemo(
    () =>
      Array.from(
        new Set(items.map((i) => i.location?.trim() || '').filter(Boolean))
      ).sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })),
    [items]
  );

  const currentCollectionType: CollectionType =
    (activeSection === 'books' ||
      activeSection === 'movies' ||
      activeSection === 'comics' ||
      activeSection === 'cards' ||
      activeSection === 'music' ||
      activeSection === 'games') &&
    enabledCollectionSet.has(activeSection)
      ? activeSection
      : enabledCollections[0] || 'books';

  const sectionHeading = (() => {
    if (activeSection === 'all') return 'All Collections';
    if (activeSection === 'wishlist') return 'Wishlist';
    if (activeSection === 'loans') return 'Loans';
    if (activeSection === 'sales') return 'Sales';
    if (activeSection === 'reports') return 'Reports';
    if (activeSection === 'locations') return 'Locations & QR';
    if (activeSection === 'family') return isSqlMode ? 'Users & Family' : 'Family Sharing';
    if (activeSection === 'settings') return 'Settings';
    return COLLECTION_META[activeSection].label;
  })();

  const storageModeLabel = isSqlMode
    ? sqlEngine === 'mariadb'
      ? 'External MariaDB active.'
      : 'Local SQLite active.'
    : 'Browser encrypted vault active.';

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#0D0F12] flex flex-col items-center justify-center gap-3">
        <img
          src="/src/assets/images/cache_logo_vaultbox_1798660808572.jpg"
          alt="Cache"
          referrerPolicy="no-referrer"
          className="w-14 h-14 rounded-xl object-cover bg-[#101417]"
        />
        <p className="text-sm text-[#98A2B3]">Opening Cache…</p>
      </div>
    );
  }

  if (runtimeMode === 'none') {
    return (
      <>
        {pendingTcdbImport && (
          <div className="fixed top-0 inset-x-0 z-50 bg-[#151920] border-b border-[#D99B26] px-4 py-2 text-center text-xs text-[#F1F3F5]">
            Incoming{' '}
            {pendingTcdbImport.data.kind === 'item'
              ? `${pendingTcdbImport.data.item.externalIdSource || 'Auto-Importer'} item`
              : `TCDB ${pendingTcdbImport.data.kind === 'card' ? 'card' : 'checklist'}`}{' '}
            ready — sign in or unlock your vault to apply it automatically.
          </div>
        )}
        <AuthGate
          storageStatus={storageStatus}
          onStorageStatusChange={(next) => {
            setStorageStatus(next);
            setSqlEngine(next.activeEngine);
          }}
          onLocalAuthed={handleLocalAuthed}
          onEnterOfflineVault={enterBrowserOfflineMode}
        />
      </>
    );
  }

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#111419] border-r border-[#252B36]">
      <div className="h-14 px-5 flex items-center justify-between border-b border-[#1E232C]">
        <div className="inline-flex items-center gap-2.5 min-w-0">
          <img
            src="/src/assets/images/cache_logo_vaultbox_1798660808572.jpg"
            alt="Cache Open Vault Crate logo"
            referrerPolicy="no-referrer"
            className="w-8 h-8 rounded-lg object-cover bg-[#101417] shrink-0"
          />
          <span className="font-display text-lg font-bold tracking-tight text-[#F1F3F5] whitespace-nowrap">
            Cache
          </span>
        </div>
        <button
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Close navigation"
          className="lg:hidden p-1.5 text-[#98A2B3] hover:text-[#F1F3F5]"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-6">
        <div className="space-y-1">
          <p className="px-3 pb-1 text-[11px] font-medium text-[#667085]">Collections</p>
          {visibleCollectionNav.map(({ id, label, icon: Icon }) => {
            const active = activeSection === id;
            return (
              <button
                key={id}
                onClick={() => {
                  setActiveSection(id);
                  setMobileMenuOpen(false);
                }}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#1C212A] text-[#F1F3F5] font-medium'
                    : 'text-[#98A2B3] hover:text-[#F1F3F5] hover:bg-[#151920]'
                }`}
              >
                <span className="inline-flex items-center gap-2.5 truncate">
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#D99B26]' : ''}`} />
                  <span className="truncate">{label}</span>
                </span>
                <span className="font-mono tabular-nums text-xs text-[#667085]">
                  {collectionCounts[id] ?? 0}
                </span>
              </button>
            );
          })}
        </div>

        <div className="space-y-1">
          <p className="px-3 pb-1 text-[11px] font-medium text-[#667085]">Manage</p>
          {MGMT_NAV.map(({ id, label, icon: Icon }) => {
            const active = activeSection === id;
            return (
              <button
                key={id}
                onClick={() => {
                  setActiveSection(id);
                  setMobileMenuOpen(false);
                }}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#1C212A] text-[#F1F3F5] font-medium'
                    : 'text-[#98A2B3] hover:text-[#F1F3F5] hover:bg-[#151920]'
                }`}
              >
                <span className="inline-flex items-center gap-2.5 truncate">
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#D99B26]' : ''}`} />
                  <span className="truncate">{label}</span>
                </span>
                {id === 'wishlist' && collectionCounts.wishlist > 0 && (
                  <span className="font-mono tabular-nums text-xs text-[#D99B26]">
                    {collectionCounts.wishlist}
                  </span>
                )}
                {id === 'loans' && collectionCounts.loans > 0 && (
                  <span className="font-mono tabular-nums text-xs text-[#D99B26]">
                    {collectionCounts.loans}
                  </span>
                )}
                {id === 'sales' && collectionCounts.sales > 0 && (
                  <span className="font-mono tabular-nums text-xs text-[#98A2B3]">
                    {collectionCounts.sales}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>

      <div className="p-3 border-t border-[#1E232C] space-y-2.5">
        <PWAInstallButton />
        <div className="px-2 py-1.5 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-medium text-[#F1F3F5] truncate">
              {profile?.displayName || 'Collector'}
            </p>
            <p className="text-[11px] text-[#667085] truncate">
              {familyName} · {isSqlMode ? (sqlEngine === 'mariadb' ? 'MariaDB' : 'SQLite') : 'Local'}
            </p>
          </div>
          <button
            onClick={handleSignOut}
            title="Sign out"
            aria-label="Sign out"
            className="p-1.5 rounded-lg text-[#98A2B3] hover:text-[#F1F3F5] hover:bg-[#1C212A] shrink-0 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <MetadataSyncProvider
      items={visibleItems}
      canEdit={canEdit}
      sessionActive={true}
      isSqlMode={isSqlMode}
      onSaveItem={handleSaveItem}
      onRefreshVault={loadSqlVault}
    >
    <div className="min-h-screen bg-[#0D0F12] text-[#F1F3F5] flex">
      <aside className="hidden lg:block w-[248px] shrink-0 h-screen sticky top-0 print:hidden">
        {sidebarContent}
      </aside>

      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex bg-black/70" onClick={() => setMobileMenuOpen(false)}>
          <div className="w-[268px] h-full" onClick={(e) => e.stopPropagation()}>
            {sidebarContent}
          </div>
        </div>
      )}

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-14 sticky top-0 z-30 bg-[#0D0F12]/90 backdrop-blur border-b border-[#252B36] px-4 sm:px-6 flex items-center justify-between gap-4 print:hidden">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open menu"
              className="lg:hidden p-1.5 rounded-lg text-[#98A2B3] hover:text-[#F1F3F5]"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="font-display text-base sm:text-lg font-semibold text-[#F1F3F5] truncate whitespace-nowrap">
              {sectionHeading}
            </h1>
          </div>

          {canEdit && (
            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={() => setBatchAddOpen(true)}
                title="Batch add items by scanning or pasting ISBNs and UPCs"
                aria-label="Batch add items by scanning or pasting ISBNs and UPCs"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#151920] border border-[#252B36] text-xs font-medium text-[#F1F3F5] hover:border-[#D99B26] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ListPlus className="w-4 h-4 text-[#D99B26]" />
                <span className="hidden md:inline">Batch Add</span>
              </button>
              <button
                onClick={() => setScannerOpen(true)}
                title="Scan barcode or identify item from a photo"
                aria-label="Scan barcode or identify item from a photo"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#151920] border border-[#252B36] text-xs font-medium text-[#F1F3F5] hover:border-[#D99B26] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ScanSearch className="w-4 h-4 text-[#D99B26]" />
                <span className="hidden sm:inline">Scan / Photo</span>
              </button>
              <button
                onClick={() => {
                  setEditingItem({
                    collectionType: currentCollectionType,
                    status: activeSection === 'wishlist' ? 'wishlist' : 'owned',
                  });
                  setFormOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#D99B26] text-[#0D0F12] text-xs font-semibold hover:bg-[#E6AC3C] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                {activeSection === 'wishlist' ? 'Add Wishlist Item' : 'Add Item'}
              </button>
            </div>
          )}
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto print:p-0 print:max-w-none">
          {!isOnline && (
            <div className="mb-5 flex items-center gap-2 rounded-lg bg-[#D99B26]/10 border border-[#D99B26]/30 px-4 py-2.5 text-xs text-[#E6AC3C]">
              <WifiOff className="w-4 h-4 shrink-0" />
              Offline mode active. Showing your AES-GCM encrypted local vault cache.
            </div>
          )}

          {checklistNotice && (
            <div className="mb-5 flex items-center justify-between gap-3 rounded-lg bg-emerald-500/10 border border-emerald-500/35 px-4 py-2.5 text-xs text-emerald-300">
              <span className="inline-flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                {checklistNotice}
              </span>
              <button
                type="button"
                onClick={() => setChecklistNotice('')}
                aria-label="Dismiss checklist notice"
                className="text-emerald-300/80 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <BackgroundSyncBar
            visible={activeSection !== 'settings'}
            onOpenSettings={() => setActiveSection('settings')}
          />

          {activeSection === 'loans' ? (
            <LoansView
              items={items}
              loans={loans}
              canEdit={canEdit}
              onCreateLoan={handleCreateLoan}
              onReturnLoan={handleReturnLoanRecord}
            />
          ) : activeSection === 'sales' ? (
            <SalesView
              sales={sales}
              currency={activeCurrency}
              canEdit={canEdit}
              onStartSale={() => setSellModalItems([])}
              onDeleteSale={handleDeleteSale}
            />
          ) : activeSection === 'reports' ? (
            <ReportsView
              items={visibleItems}
              enabledCollections={enabledCollections}
              currency={activeCurrency}
              isSqlMode={isSqlMode}
              onExportCsv={() => exportItemsToCsv(items)}
              onExportCollectionClzCsv={(type) => exportCollectionClzCsv(type, items)}
              onExportJson={() => exportVaultToJson(items, customFieldDefs)}
              onViewLocation={(loc) => {
                setActiveSection('all');
                setIncomingLocationNav({ id: Date.now(), location: loc });
              }}
              onOpenLocationQr={(loc) => setQrModalLocation(loc)}
            />
          ) : activeSection === 'locations' ? (
            <LocationsView
              items={visibleItems}
              currency={activeCurrency}
              onViewLocationContents={(loc) => {
                setActiveSection('all');
                setIncomingLocationNav({ id: Date.now(), location: loc });
              }}
              onOpenLocationQr={(loc) => setQrModalLocation(loc)}
              onOpenScanner={() => setScannerOpen(true)}
              suppressPrintSheet={Boolean(qrModalLocation)}
            />
          ) : activeSection === 'family' ? (
            isSqlMode ? (
              <LocalUsersView
                engine={sqlEngine}
                familyName={familyName}
                myUid={activeUid}
                myRole={myRole}
                users={sqlUsers}
                onRenameFamily={async (name) => {
                  await renameLocalFamily(name);
                  setFamilyName(name);
                }}
                onCreateUser={async (payload) => {
                  const created = await createLocalUser(payload);
                  setSqlUsers((prev) => [...prev, created]);
                }}
                onUpdateUser={async (uid, updates) => {
                  const updated = await updateLocalUser(uid, updates);
                  setSqlUsers((prev) => prev.map((u) => (u.uid === uid ? updated : u)));
                }}
                onDeleteUser={async (uid) => {
                  await deleteLocalUser(uid);
                  setSqlUsers((prev) => prev.filter((u) => u.uid !== uid));
                }}
                onChangeOwnPassword={changeOwnPassword}
              />
            ) : (
              <div className="max-w-xl rounded-xl bg-[#151920] border border-[#252B36] p-6 space-y-3">
                <h2 className="font-display text-base font-semibold text-[#F1F3F5]">
                  Self-Hosted Family Accounts
                </h2>
                <p className="text-xs text-[#98A2B3] leading-relaxed">
                  You are currently using Cache in browser encrypted vault mode. Sign out and sign in with a Local SQL account (SQLite or MariaDB) to manage multiple family users and Owner, Editor, or Viewer permissions.
                </p>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#D99B26] text-[#0D0F12] text-xs font-semibold hover:bg-[#E6AC3C] cursor-pointer"
                >
                  Switch to Local SQL Account
                </button>
              </div>
            )
          ) : activeSection === 'settings' ? (
            <SettingsView
              storageModeLabel={storageModeLabel}
              canManageProviderKeys={isSqlMode && myRole === 'owner'}
              databasePanel={
                <DatabaseConfigPanel
                  status={storageStatus}
                  canConfigure={!isSqlMode || myRole === 'owner'}
                  onStatusChange={async (next) => {
                    setStorageStatus(next);
                    setSqlEngine(next.activeEngine);
                    // Switching SQL engine drops active SQL session so user signs in against the target database
                    if (isSqlMode) {
                      await handleSignOut();
                    }
                  }}
                />
              }
              displayName={profile?.displayName || 'Collector'}
              currency={activeCurrency}
              defaultView={viewLayout}
              backupSchedule={profile?.backupSchedule || 'realtime'}
              lastBackupAt={lastBackupAt}
              encryptionEnabled={profile?.encryptionEnabled ?? true}
              enabledCollections={enabledCollections}
              hasCustomPassphrase={Boolean(sessionPassphrase)}
              customFieldDefs={customFieldDefs}
              existingItems={items}
              canEdit={canEdit}
              familyId={activeFamilyId}
              ownerId={activeUid}
              onUpdatePreferences={handleUpdatePreferences}
              onRunBackupNow={handleRunBackupNow}
              onSetPassphrase={setSessionPassphrase}
              onAddCustomField={handleAddCustomField}
              onDeleteCustomField={handleDeleteCustomField}
              onExportCsv={() => exportItemsToCsv(items)}
              onExportCollectionClzCsv={(type) => exportCollectionClzCsv(type, items)}
              onExportJson={() => exportVaultToJson(items, customFieldDefs)}
              onImportItems={handleImportItems}
              onSaveItem={handleSaveItem}
              onClearCollection={handleClearCollection}
            />
          ) : (
            <CollectionBrowser
              items={visibleItems}
              activeCollection={activeSection === 'wishlist' ? 'all' : activeSection}
              enabledCollections={enabledCollections}
              wishlistOnly={activeSection === 'wishlist'}
              currency={activeCurrency}
              viewLayout={viewLayout}
              canEdit={canEdit}
              isSeeding={isSeeding}
              familyId={activeFamilyId}
              ownerId={activeUid}
              isSqlMode={isSqlMode}
              onViewLayoutChange={(layout) => {
                setViewLayout(layout);
                handleUpdatePreferences({ defaultView: layout });
              }}
              onSelectItem={setSelectedItem}
              onSaveItem={handleSaveItem}
              onBulkSaveItems={async (newItems) => {
                await handleImportItems(newItems);
              }}
              onOpenAdd={() => {
                setEditingItem({
                  collectionType: currentCollectionType,
                  status: activeSection === 'wishlist' ? 'wishlist' : 'owned',
                });
                setFormOpen(true);
              }}
              onOpenScanner={() => setScannerOpen(true)}
              onOpenBatchAdd={() => setBatchAddOpen(true)}
              onLoadSamples={handleLoadSamples}
              onBulkDeleteItems={handleBulkDeleteItems}
              onSellItems={(chosen) => setSellModalItems(chosen)}
              onClearCollection={handleClearCollection}
              checklistRevision={checklistRevision}
              incomingTcdbChecklist={incomingTcdbChecklist}
              onConsumedIncomingChecklist={() => setIncomingTcdbChecklist(null)}
              incomingSeriesNav={incomingSeriesNav}
              onConsumedSeriesNav={() => setIncomingSeriesNav(null)}
              incomingMusicNav={incomingMusicNav}
              onConsumedMusicNav={() => setIncomingMusicNav(null)}
              incomingTagNav={incomingTagNav}
              onConsumedTagNav={() => setIncomingTagNav(null)}
              incomingLocationNav={incomingLocationNav}
              onConsumedLocationNav={() => setIncomingLocationNav(null)}
              onOpenLocationQr={(loc) => setQrModalLocation(loc)}
            />
          )}
        </main>
      </div>

      <BarcodeScannerModal
        open={scannerOpen}
        defaultType={currentCollectionType}
        enabledCollections={enabledCollections}
        onClose={() => setScannerOpen(false)}
        onSelectCandidate={(candidate: MetadataCandidate, colType: CollectionType) => {
          setScannerOpen(false);
          setEditingItem({
            collectionType: colType,
            title: candidate.title,
            subtitle: candidate.subtitle,
            creator: candidate.creator,
            publisher: candidate.publisher,
            releaseYear: candidate.releaseYear,
            barcode: candidate.barcode,
            format: candidate.format,
            genre: candidate.genre,
            coverUrl: candidate.coverUrl,
            currentValue: candidate.estimatedValue ?? 0,
            notes: candidate.notes,
            metadataSource: candidate.metadataSource,
            condition: 'near_mint',
            status: activeSection === 'wishlist' ? 'wishlist' : 'owned',
            quantity: 1,
          });
          setFormOpen(true);
        }}
        onUseManualBarcode={(code, colType) => {
          setScannerOpen(false);
          setEditingItem({
            collectionType: colType,
            barcode: code,
            condition: 'near_mint',
            status: activeSection === 'wishlist' ? 'wishlist' : 'owned',
            quantity: 1,
          });
          setFormOpen(true);
        }}
        onScanLocation={(loc) => {
          setScannerOpen(false);
          setActiveSection('all');
          setIncomingLocationNav({ id: Date.now(), location: loc });
        }}
      />

      <LocationQrModal
        location={qrModalLocation}
        items={visibleItems}
        currency={activeCurrency}
        onClose={() => setQrModalLocation(null)}
        onViewContents={(loc) => {
          setActiveSection('all');
          setIncomingLocationNav({ id: Date.now(), location: loc });
        }}
      />

      <BatchAddModal
        open={batchAddOpen}
        defaultType={currentCollectionType}
        defaultStatus={activeSection === 'wishlist' ? 'wishlist' : 'owned'}
        enabledCollections={enabledCollections}
        existingItems={items}
        familyId={activeFamilyId}
        ownerId={activeUid}
        onClose={() => setBatchAddOpen(false)}
        onImportItems={async (batchItems) => {
          await handleImportItems(batchItems);
          if (batchItems.length > 0) {
            const label = COLLECTION_META[batchItems[0].collectionType].label;
            setChecklistNotice(
              `Added ${batchItems.length} item${batchItems.length === 1 ? '' : 's'} to ${label}.`
            );
          }
        }}
      />

      <ImportMatchModal
        open={Boolean(pendingAppMatchPrompt)}
        incoming={
          pendingAppMatchPrompt
            ? pendingAppMatchPrompt.kind === 'card'
              ? {
                  title: pendingAppMatchPrompt.card.title || pendingAppMatchPrompt.card.player || 'Trading Card',
                  collectionType: 'cards',
                  releaseYear: pendingAppMatchPrompt.card.releaseYear,
                  creator: pendingAppMatchPrompt.card.player,
                  series: pendingAppMatchPrompt.card.series,
                  cardNumber: pendingAppMatchPrompt.card.cardNumber,
                  format: pendingAppMatchPrompt.card.format,
                  coverUrl: pendingAppMatchPrompt.card.frontImageUrl,
                  sourceLabel: 'TCDB Auto-Importer',
                }
              : {
                  title: pendingAppMatchPrompt.item.title,
                  collectionType: pendingAppMatchPrompt.item.collectionType,
                  releaseYear: pendingAppMatchPrompt.item.releaseYear,
                  creator: pendingAppMatchPrompt.item.creator,
                  series: pendingAppMatchPrompt.item.series,
                  issueNumber: pendingAppMatchPrompt.item.issueNumber,
                  format: pendingAppMatchPrompt.item.format,
                  platform: pendingAppMatchPrompt.item.platform,
                  barcode: pendingAppMatchPrompt.item.barcode,
                  coverUrl: pendingAppMatchPrompt.item.coverUrl,
                  sourceLabel: pendingAppMatchPrompt.item.metadataSource,
                }
            : null
        }
        candidates={pendingAppMatchPrompt?.candidates || []}
        onSelectExisting={(existing, reason) => {
          if (!pendingAppMatchPrompt) return;
          const prompt = pendingAppMatchPrompt;
          setPendingAppMatchPrompt(null);
          setActiveSection(existing.collectionType);
          setMatchedExistingOnOpen(true);
          setMatchedReasonLabel(reason);
          setSkipAutoMatchOnOpen(false);
          if (prompt.kind === 'card') {
            setEditingItem(existing);
            setFormOpen(true);
            setIncomingTcdbCard({ id: prompt.id, card: prompt.card });
          } else {
            setEditingItem(buildPartialItemFromImport(prompt.item, existing));
            setFormOpen(true);
            setIncomingImportedItem({ id: prompt.id, item: prompt.item });
          }
        }}
        onCreateNew={() => {
          if (!pendingAppMatchPrompt) return;
          const prompt = pendingAppMatchPrompt;
          setPendingAppMatchPrompt(null);
          setMatchedExistingOnOpen(false);
          setMatchedReasonLabel('');
          setSkipAutoMatchOnOpen(true);
          if (prompt.kind === 'card') {
            setActiveSection('cards');
            setEditingItem({ collectionType: 'cards', status: 'owned' });
            setFormOpen(true);
            setIncomingTcdbCard({ id: prompt.id, card: prompt.card });
          } else {
            setActiveSection(prompt.item.collectionType);
            setEditingItem(buildPartialItemFromImport(prompt.item, null));
            setFormOpen(true);
            setIncomingImportedItem({ id: prompt.id, item: prompt.item });
          }
        }}
        onCancel={() => setPendingAppMatchPrompt(null)}
      />

      <ItemFormModal
        open={formOpen}
        initialItem={editingItem}
        existingItems={items}
        matchedExistingOnOpen={matchedExistingOnOpen}
        matchedReasonLabel={matchedReasonLabel}
        skipAutoMatchOnOpen={skipAutoMatchOnOpen}
        defaultType={currentCollectionType}
        enabledCollections={enabledCollections}
        familyId={activeFamilyId}
        ownerId={activeUid}
        currency={activeCurrency}
        customFieldDefs={customFieldDefs}
        encryptionPassphrase={sessionPassphrase || undefined}
        isSqlMode={isSqlMode}
        onClose={() => {
          setFormOpen(false);
          setEditingItem(null);
          setMatchedExistingOnOpen(false);
          setMatchedReasonLabel('');
          setSkipAutoMatchOnOpen(false);
        }}
        onSave={handleSaveItem}
        incomingTcdbCard={incomingTcdbCard}
        onConsumedIncomingCard={() => setIncomingTcdbCard(null)}
        incomingImportedItem={incomingImportedItem}
        onConsumedIncomingImportedItem={() => setIncomingImportedItem(null)}
      />

      <ItemDetailDrawer
        item={selectedItem}
        currency={activeCurrency}
        customFieldDefs={customFieldDefs}
        canEdit={canEdit}
        encryptionPassphrase={sessionPassphrase || undefined}
        valuationHistory={selectedItemHistory}
        valuationHistoryLoading={selectedItemHistoryLoading}
        loans={loans}
        locationOptions={existingLocations}
        onClose={() => setSelectedItem(null)}
        onEdit={(item) => {
          setSelectedItem(null);
          setEditingItem(item);
          setFormOpen(true);
        }}
        onDelete={handleDeleteItem}
        onSellItem={(item) => setSellModalItems([item])}
        onLoanItem={handleCreateLoan}
        onReturnLoan={handleReturnByItem}
        onSyncSave={(updated, valuationSource) => handleSaveItem(updated, false, valuationSource)}
        onOpenSeries={(collectionType, series, fromWishlist, mode) => {
          setSelectedItem(null);
          setActiveSection(collectionType);
          setIncomingSeriesNav({
            id: Date.now(),
            collectionType,
            series,
            fromWishlist,
            mode,
          });
        }}
        onOpenMusicGroup={(mode, key, fromWishlist) => {
          setSelectedItem(null);
          setActiveSection('music');
          setIncomingMusicNav({
            id: Date.now(),
            mode,
            key,
            fromWishlist,
          });
        }}
        onOpenTag={(tag, collectionType, fromWishlist) => {
          setSelectedItem(null);
          setActiveSection(fromWishlist ? 'wishlist' : collectionType);
          setIncomingTagNav({
            id: Date.now(),
            tag,
          });
        }}
        onOpenLocation={(loc) => {
          setSelectedItem(null);
          setActiveSection('all');
          setIncomingLocationNav({ id: Date.now(), location: loc });
        }}
        onOpenLocationQr={(loc) => setQrModalLocation(loc)}
      />

      <SellItemsModal
        open={sellModalItems !== null}
        initialItems={sellModalItems || []}
        allItems={items.filter((i) => i.status !== 'wishlist')}
        existingPlatforms={existingSalePlatforms}
        currency={activeCurrency}
        onClose={() => setSellModalItems(null)}
        onConfirmSale={handleRecordSale}
      />
    </div>
    </MetadataSyncProvider>
  );
}
