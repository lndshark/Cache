import { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { collection, limit, onSnapshot, query } from 'firebase/firestore';
import {
  ArrowLeftRight,
  BarChart3,
  BookOpen,
  Disc3,
  Film,
  Gamepad2,
  Heart,
  Layers,
  LayoutGrid,
  LogOut,
  Menu,
  Plus,
  ScanSearch,
  Settings,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import {
  AppSection,
  BackupSchedule,
  COLLECTION_META,
  CollectionItem,
  CollectionType,
  CurrencyCode,
  CustomFieldDef,
  FamilyInvite,
  FamilyMember,
  FamilyRole,
  LoanRecord,
  MetadataCandidate,
  UserProfile,
  ViewLayout,
  makeSafeId,
} from './types';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  signInWithGoogle,
  signOutUser,
  testConnection,
} from './lib/firebase';
import {
  acceptFamilyInviteByCode,
  batchImportItems,
  batchSeedItems,
  bulkRemoveCollectionItems,
  clearCollectionInFirestore,
  createFamilyInvite,
  createLoan,
  deleteCustomFieldDef,
  ensureUserAndFamily,
  loadFamilyInvites,
  loadFamilyMembers,
  mapItemDoc,
  markLoanReturned,
  removeCollectionItem,
  removeFamilyMember,
  renameFamilyVault,
  revokeFamilyInvite,
  saveCollectionItem,
  saveCustomFieldDef,
  updateMemberRole,
  updateUserPreferences,
} from './lib/vaultService';
import {
  bulkDeleteLocalSqlItems,
  bulkImportLocalSqlItems,
  changeOwnPassword,
  createLocalSqlLoan,
  createLocalUser,
  deleteLocalSqlCollection,
  deleteLocalSqlCustomField,
  deleteLocalSqlItem,
  deleteLocalUser,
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
  getLastBackupTimestamp,
  loadEncryptedSnapshot,
  saveEncryptedSnapshot,
  saveLastBackupTimestamp,
} from './lib/offlineCache';
import { exportCollectionClzCsv, exportItemsToCsv, exportVaultToJson } from './lib/exportImport';
import { buildSampleCustomFields, buildSampleItems } from './lib/seedData';
import { useOnlineStatus } from './hooks/usePWA';
import { AuthGate } from './components/AuthGate';
import { CollectionBrowser } from './components/CollectionBrowser';
import { BarcodeScannerModal } from './components/BarcodeScannerModal';
import { ItemFormModal } from './components/ItemFormModal';
import { ItemDetailDrawer } from './components/ItemDetailDrawer';
import { LoansView } from './components/LoansView';
import { ReportsView } from './components/ReportsView';
import { FamilyView } from './components/FamilyView';
import { LocalUsersView } from './components/LocalUsersView';
import { DatabaseConfigPanel } from './components/DatabaseConfigPanel';
import { SettingsView } from './components/SettingsView';
import { PWAInstallButton } from './components/PWAInstallButton';
import { MetadataSyncProvider } from './components/MetadataSyncContext';
import { BackgroundSyncBar } from './components/BackgroundSyncBar';

type RuntimeMode = 'none' | 'cloud' | 'sql' | 'browser';

const LOCAL_SCOPE = 'local_guest_vault';
const LOCAL_FAMILY_ID = 'local_vault';
const LOCAL_UID = 'local_owner';

const COLLECTION_NAV: { id: AppSection; label: string; icon: typeof BookOpen }[] = [
  { id: 'all', label: 'All Items', icon: LayoutGrid },
  { id: 'books', label: 'Books', icon: BookOpen },
  { id: 'movies', label: 'Movies', icon: Film },
  { id: 'comics', label: 'Comics', icon: Layers },
  { id: 'music', label: 'Music', icon: Disc3 },
  { id: 'games', label: 'Video Games', icon: Gamepad2 },
];

const MGMT_NAV: { id: AppSection; label: string; icon: typeof Users }[] = [
  { id: 'wishlist', label: 'Wishlist', icon: Heart },
  { id: 'loans', label: 'Loans', icon: ArrowLeftRight },
  { id: 'reports', label: 'Reports', icon: BarChart3 },
  { id: 'family', label: 'Users & Family', icon: Users },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export default function App() {
  const isOnline = useOnlineStatus();

  const [authReady, setAuthReady] = useState(false);
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [runtimeMode, setRuntimeMode] = useState<RuntimeMode>('none');
  const [storageStatus, setStorageStatus] = useState<StorageStatus | null>(null);
  const [sqlEngine, setSqlEngine] = useState<SqlEngine>('sqlite');
  const [sqlUsers, setSqlUsers] = useState<LocalAccount[]>([]);
  const [authError, setAuthError] = useState('');
  const [signingIn, setSigningIn] = useState(false);

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [familyName, setFamilyName] = useState('Personal Vault');
  const [myRole, setMyRole] = useState<FamilyRole>('owner');
  const [members, setMembers] = useState<FamilyMember[]>([]);
  const [invites, setInvites] = useState<FamilyInvite[]>([]);

  const [items, setItems] = useState<CollectionItem[]>([]);
  const [customFieldDefs, setCustomFieldDefs] = useState<CustomFieldDef[]>([]);
  const [loans, setLoans] = useState<LoanRecord[]>([]);

  const [activeSection, setActiveSection] = useState<AppSection>('all');
  const [viewLayout, setViewLayout] = useState<ViewLayout>('grid');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [scannerOpen, setScannerOpen] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<Partial<CollectionItem> | null>(null);
  const [selectedItem, setSelectedItem] = useState<CollectionItem | null>(null);
  const [isSeeding, setIsSeeding] = useState(false);
  const [sessionPassphrase, setSessionPassphrase] = useState('');
  const [lastBackupAt, setLastBackupAt] = useState<string | null>(null);

  const isCloudMode = runtimeMode === 'cloud' && Boolean(authUser && profile);
  const isSqlMode = runtimeMode === 'sql' && Boolean(profile);
  const activeFamilyId = profile?.familyId || LOCAL_FAMILY_ID;
  const activeUid = profile?.uid || LOCAL_UID;
  const activeCurrency: CurrencyCode = profile?.currency || 'USD';
  const canEdit = runtimeMode === 'browser' || myRole === 'owner' || myRole === 'editor';
  const cacheScope = isCloudMode
    ? `cloud_${activeFamilyId}`
    : isSqlMode
    ? `sql_${sqlEngine}_${activeFamilyId}`
    : LOCAL_SCOPE;

  const loadSqlVault = useCallback(async () => {
    const data = await fetchLocalVault();
    setFamilyName(data.familyName);
    setItems(data.items);
    setCustomFieldDefs(data.customFieldDefs);
    setLoans(data.loans);
    setSqlUsers(data.users);
    setSqlEngine(data.engine);
  }, []);

  // Boot: check SQL storage status + Firebase auth state
  useEffect(() => {
    fetchStorageStatus()
      .then((s) => {
        setStorageStatus(s);
        setSqlEngine(s.activeEngine);
      })
      .catch(() => {});

    testConnection();
    const unsub = onAuthStateChanged(auth, async (user) => {
      setAuthUser(user);
      if (user) {
        try {
          const boot = await ensureUserAndFamily({
            uid: user.uid,
            email: user.email,
            displayName: user.displayName,
          });
          setProfile(boot.profile);
          setFamilyName(boot.familyName);
          setMyRole(boot.role);
          setViewLayout(boot.profile.defaultView || 'grid');
          setLastBackupAt(
            boot.profile.lastBackupAt || getLastBackupTimestamp(`cloud_${boot.profile.familyId}`)
          );
          setRuntimeMode('cloud');
          const cached = await loadEncryptedSnapshot(`cloud_${boot.profile.familyId}`);
          if (cached) {
            setItems(cached.items || []);
            setCustomFieldDefs(cached.customFieldDefs || []);
            setLoans(cached.loans || []);
          }
        } catch {
          setAuthError('Unable to initialize your cloud vault right now.');
        }
      } else {
        setRuntimeMode((prev) => (prev === 'cloud' ? 'none' : prev));
        setMembers([]);
        setInvites([]);
      }
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Live Firestore listeners in Cloud Mode
  useEffect(() => {
    if (!authReady || !isCloudMode || !profile) return;
    const fid = profile.familyId;

    const unsubItems = onSnapshot(
      query(collection(db, 'families', fid, 'items'), limit(5000)),
      (snap) => {
        setItems(snap.docs.map((d) => mapItemDoc(d.id, d.data())));
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, `families/${fid}/items`);
      }
    );

    const unsubFields = onSnapshot(
      query(collection(db, 'families', fid, 'customFieldDefs'), limit(50)),
      (snap) => {
        setCustomFieldDefs(
          snap.docs.map((d) => {
            const x = d.data();
            return {
              id: d.id,
              familyId: String(x.familyId),
              ownerId: String(x.ownerId),
              collectionType: x.collectionType,
              label: String(x.label),
              fieldKey: String(x.fieldKey),
              fieldType: x.fieldType,
              options: Array.isArray(x.options) ? x.options.map(String) : [],
            };
          })
        );
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, `families/${fid}/customFieldDefs`);
      }
    );

    const unsubLoans = onSnapshot(
      query(collection(db, 'families', fid, 'loans'), limit(150)),
      (snap) => {
        setLoans(
          snap.docs.map((d) => {
            const x = d.data();
            return {
              id: d.id,
              familyId: String(x.familyId),
              ownerId: String(x.ownerId),
              itemId: String(x.itemId),
              itemTitle: String(x.itemTitle),
              collectionType: x.collectionType,
              borrowerName: String(x.borrowerName),
              borrowerContact: String(x.borrowerContact || ''),
              loanDate: String(x.loanDate || ''),
              dueDate: String(x.dueDate || ''),
              returnedDate: String(x.returnedDate || ''),
              status: x.status === 'returned' ? 'returned' : 'active',
              notes: String(x.notes || ''),
            };
          })
        );
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, `families/${fid}/loans`);
      }
    );

    loadFamilyMembers(fid).then(setMembers).catch(() => {});
    if (myRole === 'owner') {
      loadFamilyInvites(fid).then(setInvites).catch(() => {});
    }

    return () => {
      unsubItems();
      unsubFields();
      unsubLoans();
    };
  }, [authReady, isCloudMode, profile?.familyId, myRole]);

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
          profile,
          savedAt: nowIso,
        },
        sessionPassphrase || undefined
      );
      saveLastBackupTimestamp(cacheScope, nowIso);
      setLastBackupAt(nowIso);
    }, 1200);

    return () => clearTimeout(timer);
  }, [items, customFieldDefs, loans, profile, cacheScope, activeFamilyId, runtimeMode, authReady, sessionPassphrase]);

  const enterBrowserOfflineMode = useCallback(async () => {
    setRuntimeMode('browser');
    const cached = await loadEncryptedSnapshot(LOCAL_SCOPE);
    if (cached) {
      setItems(cached.items || []);
      setCustomFieldDefs(cached.customFieldDefs || []);
      setLoans(cached.loans || []);
      setProfile(cached.profile);
      setLastBackupAt(cached.savedAt);
    } else {
      setItems([]);
      setCustomFieldDefs([]);
      setLoans([]);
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
      });
      setViewLayout((payload.user.defaultView as ViewLayout) || 'grid');
      setFamilyName(payload.familyName);
      setMyRole(payload.user.role);
      setSqlEngine(payload.engine);
      setRuntimeMode('sql');
      await loadSqlVault();
      const s = await fetchStorageStatus().catch(() => null);
      if (s) setStorageStatus(s);
    },
    [loadSqlVault]
  );

  const handleGoogleSignIn = async () => {
    setAuthError('');
    setSigningIn(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setAuthError(
        err instanceof Error && err.message.includes('popup-closed')
          ? 'Sign-in popup was closed before completing.'
          : 'Unable to sign in with Google right now.'
      );
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    if (isCloudMode) {
      await signOutUser();
    } else if (isSqlMode) {
      await logoutLocalAccount();
    }
    setRuntimeMode('none');
    setProfile(null);
    setItems([]);
    setCustomFieldDefs([]);
    setLoans([]);
    setSqlUsers([]);
    setActiveSection('all');
    const s = await fetchStorageStatus().catch(() => null);
    if (s) setStorageStatus(s);
  };

  const handleSaveItem = async (item: CollectionItem, isNew: boolean) => {
    if (isCloudMode) {
      await saveCollectionItem(activeFamilyId, activeUid, item, isNew);
    } else if (isSqlMode) {
      const saved = await saveLocalSqlItem(item, isNew);
      setItems((prev) => (isNew ? [saved, ...prev] : prev.map((x) => (x.id === saved.id ? saved : x))));
      if (selectedItem?.id === saved.id) setSelectedItem(saved);
      return;
    } else {
      setItems((prev) => (isNew ? [item, ...prev] : prev.map((x) => (x.id === item.id ? item : x))));
    }
    if (selectedItem?.id === item.id) setSelectedItem(item);
  };

  const handleDeleteItem = async (item: CollectionItem) => {
    if (isCloudMode) {
      await removeCollectionItem(activeFamilyId, item.id);
    } else if (isSqlMode) {
      await deleteLocalSqlItem(item.id);
      setItems((prev) => prev.filter((x) => x.id !== item.id));
      setLoans((prev) => prev.filter((l) => l.itemId !== item.id));
    } else {
      setItems((prev) => prev.filter((x) => x.id !== item.id));
    }
    setSelectedItem(null);
  };

  const handleBulkDeleteItems = async (ids: string[]) => {
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    const linkedLoanIds = loans.filter((l) => idSet.has(l.itemId)).map((l) => l.id);

    if (isCloudMode) {
      await bulkRemoveCollectionItems(activeFamilyId, ids, linkedLoanIds);
    } else if (isSqlMode) {
      await bulkDeleteLocalSqlItems(ids);
      setItems((prev) => prev.filter((x) => !idSet.has(x.id)));
      setLoans((prev) => prev.filter((l) => !idSet.has(l.itemId)));
    } else {
      setItems((prev) => prev.filter((x) => !idSet.has(x.id)));
      setLoans((prev) => prev.filter((l) => !idSet.has(l.itemId)));
    }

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
    const targetFieldIds = includeCustomFields
      ? customFieldDefs
          .filter((f) => scope === 'all' || f.collectionType === scope)
          .map((f) => f.id)
      : [];
    const targetFieldSet = new Set(targetFieldIds);

    if (isCloudMode) {
      await clearCollectionInFirestore(
        activeFamilyId,
        targetItemIds,
        targetLoanIds,
        targetFieldIds
      );
    } else if (isSqlMode) {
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
      if (isCloudMode) {
        await batchSeedItems(activeFamilyId, activeUid, sampleItems, sampleFields);
      } else if (isSqlMode) {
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

    if (isCloudMode) {
      await createLoan(activeFamilyId, activeUid, loan);
    } else if (isSqlMode) {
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
    if (isCloudMode) {
      await markLoanReturned(activeFamilyId, loan);
    } else if (isSqlMode) {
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
    } else if (!isCloudMode) {
      setItems((prev) =>
        prev.map((x) => (x.id === item.id ? { ...x, loanedTo: '', loanDate: '', loanDueDate: '' } : x))
      );
      setSelectedItem({ ...item, loanedTo: '', loanDate: '', loanDueDate: '' });
    }
  };

  const handleUpdatePreferences = async (updates: {
    displayName?: string;
    currency?: CurrencyCode;
    defaultView?: ViewLayout;
    backupSchedule?: BackupSchedule;
    encryptionEnabled?: boolean;
  }) => {
    if (updates.defaultView) setViewLayout(updates.defaultView);
    setProfile((prev) => (prev ? { ...prev, ...updates } : prev));
    if (isCloudMode && authUser) {
      await updateUserPreferences(authUser.uid, updates);
    } else if (isSqlMode) {
      await updateLocalProfile(updates);
      setSqlUsers((prev) =>
        prev.map((u) => (u.uid === activeUid && updates.displayName ? { ...u, displayName: updates.displayName } : u))
      );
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
        profile,
        savedAt: nowIso,
      },
      sessionPassphrase || undefined
    );
    saveLastBackupTimestamp(cacheScope, nowIso);
    setLastBackupAt(nowIso);
    if (isCloudMode && authUser) {
      await updateUserPreferences(authUser.uid, { lastBackupAt: nowIso });
    } else if (isSqlMode) {
      await updateLocalProfile({ lastBackupAt: nowIso });
    }
  };

  const handleAddCustomField = async (def: CustomFieldDef) => {
    if (isCloudMode) {
      await saveCustomFieldDef(activeFamilyId, activeUid, def, true);
    } else if (isSqlMode) {
      const saved = await saveLocalSqlCustomField(def);
      setCustomFieldDefs((prev) => [...prev, saved]);
    } else {
      setCustomFieldDefs((prev) => [...prev, def]);
    }
  };

  const handleDeleteCustomField = async (fieldId: string) => {
    if (isCloudMode) {
      await deleteCustomFieldDef(activeFamilyId, fieldId);
    } else if (isSqlMode) {
      await deleteLocalSqlCustomField(fieldId);
      setCustomFieldDefs((prev) => prev.filter((d) => d.id !== fieldId));
    } else {
      setCustomFieldDefs((prev) => prev.filter((d) => d.id !== fieldId));
    }
  };

  const handleImportItems = async (
    imported: CollectionItem[],
    incomingFieldDefs: CustomFieldDef[] = [],
    onProgress?: (done: number, total: number) => void
  ) => {
    if (isCloudMode) {
      await batchImportItems(
        activeFamilyId,
        activeUid,
        imported,
        incomingFieldDefs,
        customFieldDefs,
        onProgress
      );
    } else if (isSqlMode) {
      const chunkSize = 150;
      for (let i = 0; i < imported.length; i += chunkSize) {
        const chunk = imported.slice(i, i + chunkSize);
        await bulkImportLocalSqlItems(chunk, i === 0 ? incomingFieldDefs : []);
        onProgress?.(Math.min(i + chunk.length, imported.length), imported.length);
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
      setItems((prev) => [...imported, ...prev]);
      onProgress?.(imported.length, imported.length);
    }
  };

  const collectionCounts = useMemo(() => {
    const counts: Record<string, number> = {
      all: items.length,
      books: 0,
      movies: 0,
      comics: 0,
      music: 0,
      games: 0,
      wishlist: items.filter((i) => i.status === 'wishlist').length,
      loans: loans.filter((l) => l.status === 'active').length,
    };
    items.forEach((i) => {
      counts[i.collectionType] = (counts[i.collectionType] || 0) + 1;
    });
    return counts;
  }, [items, loans]);

  const currentCollectionType: CollectionType =
    activeSection === 'books' ||
    activeSection === 'movies' ||
    activeSection === 'comics' ||
    activeSection === 'music' ||
    activeSection === 'games'
      ? activeSection
      : 'books';

  const sectionHeading = (() => {
    if (activeSection === 'all') return 'All Collections';
    if (activeSection === 'wishlist') return 'Wishlist';
    if (activeSection === 'loans') return 'Loans';
    if (activeSection === 'reports') return 'Reports';
    if (activeSection === 'family') return isSqlMode ? 'Users & Family' : 'Family Sharing';
    if (activeSection === 'settings') return 'Settings';
    return COLLECTION_META[activeSection].label;
  })();

  const storageModeLabel = isSqlMode
    ? sqlEngine === 'mariadb'
      ? 'External MariaDB active.'
      : 'Local SQLite active.'
    : isCloudMode
    ? 'Cloud Firestore sync active.'
    : 'Browser encrypted vault active.';

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#0D0F12] flex items-center justify-center">
        <p className="text-sm text-[#98A2B3]">Opening Cache…</p>
      </div>
    );
  }

  if (runtimeMode === 'none') {
    return (
      <AuthGate
        storageStatus={storageStatus}
        cloudError={authError}
        signingInCloud={signingIn}
        onStorageStatusChange={(next) => {
          setStorageStatus(next);
          setSqlEngine(next.activeEngine);
        }}
        onLocalAuthed={handleLocalAuthed}
        onGoogleSignIn={handleGoogleSignIn}
        onEnterOfflineVault={enterBrowserOfflineMode}
      />
    );
  }

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#111419] border-r border-[#252B36]">
      <div className="h-14 px-5 flex items-center justify-between border-b border-[#1E232C]">
        <span className="font-display text-lg font-bold tracking-tight text-[#F1F3F5] whitespace-nowrap">
          Cache
        </span>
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
          {COLLECTION_NAV.map(({ id, label, icon: Icon }) => {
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
              {familyName} · {isSqlMode ? (sqlEngine === 'mariadb' ? 'MariaDB' : 'SQLite') : isCloudMode ? 'Cloud' : 'Local'}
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
      items={items}
      canEdit={canEdit}
      sessionActive={true}
      onSaveItem={handleSaveItem}
    >
    <div className="min-h-screen bg-[#0D0F12] text-[#F1F3F5] flex">
      <aside className="hidden lg:block w-[248px] shrink-0 h-screen sticky top-0">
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

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {!isOnline && (
            <div className="mb-5 flex items-center gap-2 rounded-lg bg-[#D99B26]/10 border border-[#D99B26]/30 px-4 py-2.5 text-xs text-[#E6AC3C]">
              <WifiOff className="w-4 h-4 shrink-0" />
              Offline mode active. Showing your AES-GCM encrypted local vault cache.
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
          ) : activeSection === 'reports' ? (
            <ReportsView
              items={items}
              currency={activeCurrency}
              onExportCsv={() => exportItemsToCsv(items)}
              onExportCollectionClzCsv={(type) => exportCollectionClzCsv(type, items)}
              onExportJson={() => exportVaultToJson(items, customFieldDefs)}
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
              <FamilyView
                isCloudMode={isCloudMode}
                familyId={activeFamilyId}
                familyName={familyName}
                myUid={activeUid}
                myRole={myRole}
                members={members}
                invites={invites}
                onRenameFamily={async (name) => {
                  await renameFamilyVault(activeFamilyId, name);
                  setFamilyName(name);
                }}
                onCreateInvite={async (email, role) => {
                  const inv = await createFamilyInvite(activeFamilyId, familyName, activeUid, email, role);
                  setInvites((prev) => [inv, ...prev]);
                  return inv;
                }}
                onRevokeInvite={async (inviteId) => {
                  await revokeFamilyInvite(activeFamilyId, inviteId);
                  setInvites((prev) =>
                    prev.map((x) => (x.id === inviteId ? { ...x, status: 'revoked' } : x))
                  );
                }}
                onAcceptInviteCode={async (code) => {
                  if (!authUser || !profile) return;
                  const joined = await acceptFamilyInviteByCode(code, {
                    uid: authUser.uid,
                    displayName: profile.displayName,
                    email: profile.email,
                  });
                  setProfile({ ...profile, familyId: joined.familyId });
                  setFamilyName(joined.familyName);
                  setMyRole(joined.role);
                }}
                onChangeMemberRole={async (uid, role) => {
                  await updateMemberRole(activeFamilyId, uid, role);
                  setMembers((prev) => prev.map((m) => (m.uid === uid ? { ...m, role } : m)));
                }}
                onRemoveMember={async (uid) => {
                  await removeFamilyMember(activeFamilyId, uid);
                  setMembers((prev) => prev.filter((m) => m.uid !== uid));
                }}
                onSignIn={handleGoogleSignIn}
              />
            )
          ) : activeSection === 'settings' ? (
            <SettingsView
              isCloudMode={isCloudMode}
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
              items={items}
              activeCollection={activeSection === 'wishlist' ? 'all' : activeSection}
              wishlistOnly={activeSection === 'wishlist'}
              currency={activeCurrency}
              viewLayout={viewLayout}
              canEdit={canEdit}
              isSeeding={isSeeding}
              onViewLayoutChange={(layout) => {
                setViewLayout(layout);
                handleUpdatePreferences({ defaultView: layout });
              }}
              onSelectItem={setSelectedItem}
              onOpenAdd={() => {
                setEditingItem({
                  collectionType: currentCollectionType,
                  status: activeSection === 'wishlist' ? 'wishlist' : 'owned',
                });
                setFormOpen(true);
              }}
              onOpenScanner={() => setScannerOpen(true)}
              onLoadSamples={handleLoadSamples}
              onBulkDeleteItems={handleBulkDeleteItems}
              onClearCollection={handleClearCollection}
            />
          )}
        </main>
      </div>

      <BarcodeScannerModal
        open={scannerOpen}
        defaultType={currentCollectionType}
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
      />

      <ItemFormModal
        open={formOpen}
        initialItem={editingItem}
        defaultType={currentCollectionType}
        familyId={activeFamilyId}
        ownerId={activeUid}
        currency={activeCurrency}
        customFieldDefs={customFieldDefs}
        encryptionPassphrase={sessionPassphrase || undefined}
        onClose={() => {
          setFormOpen(false);
          setEditingItem(null);
        }}
        onSave={handleSaveItem}
      />

      <ItemDetailDrawer
        item={selectedItem}
        currency={activeCurrency}
        customFieldDefs={customFieldDefs}
        canEdit={canEdit}
        encryptionPassphrase={sessionPassphrase || undefined}
        onClose={() => setSelectedItem(null)}
        onEdit={(item) => {
          setSelectedItem(null);
          setEditingItem(item);
          setFormOpen(true);
        }}
        onDelete={handleDeleteItem}
        onLoanItem={handleCreateLoan}
        onReturnLoan={handleReturnByItem}
        onSyncSave={(updated) => handleSaveItem(updated, false)}
      />
    </div>
    </MetadataSyncProvider>
  );
}
