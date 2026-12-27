import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  Timestamp,
} from 'firebase/firestore';
import {
  BackupSchedule,
  CollectionItem,
  CollectionType,
  CurrencyCode,
  CustomFieldDef,
  FIELD_LIMITS,
  FamilyInvite,
  FamilyMember,
  FamilyRole,
  LoanRecord,
  UserProfile,
  ViewLayout,
  makeSafeId,
} from '../types';
import { db, handleFirestoreError, OperationType } from './firebase';

function tsToIso(val: unknown): string {
  if (!val) return '';
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string') return val;
  if (typeof val === 'object' && val !== null && 'seconds' in val) {
    const s = (val as { seconds: number }).seconds;
    return new Date(s * 1000).toISOString();
  }
  return '';
}

function clampNum(val: unknown, min: number, max: number, fallback = 0): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n * 100) / 100));
}

function cleanStr(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function cleanUrl(val: unknown): string {
  const s = cleanStr(val, 580);
  if (!s) return '';
  if (s.startsWith('/src/assets/') || s.startsWith('/assets/')) return s;
  try {
    const parsed = new URL(s);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return '';
  }
  return '';
}

function sanitizeCustomFields(raw?: Record<string, string | number | boolean>): Record<string, string | number | boolean> {
  if (!raw || typeof raw !== 'object') return {};
  const entries = Object.entries(raw).slice(0, FIELD_LIMITS.customFieldsMax);
  const out: Record<string, string | number | boolean> = {};
  for (const [k, v] of entries) {
    const key = k.replace(/[^a-zA-Z0-9_]/g, '').slice(0, 64);
    if (!key) continue;
    if (typeof v === 'boolean') out[key] = v;
    else if (typeof v === 'number' && Number.isFinite(v)) out[key] = v;
    else out[key] = String(v ?? '').slice(0, 240);
  }
  return out;
}

export function mapItemDoc(id: string, data: Record<string, unknown>): CollectionItem {
  return {
    id,
    familyId: String(data.familyId || ''),
    ownerId: String(data.ownerId || ''),
    collectionType: (data.collectionType as CollectionType) || 'books',
    title: String(data.title || 'Untitled'),
    subtitle: String(data.subtitle || ''),
    creator: String(data.creator || ''),
    publisher: String(data.publisher || ''),
    releaseYear: typeof data.releaseYear === 'number' ? data.releaseYear : undefined,
    barcode: String(data.barcode || ''),
    format: String(data.format || ''),
    genre: String(data.genre || ''),
    condition: (data.condition as CollectionItem['condition']) || 'very_good',
    status: (data.status as CollectionItem['status']) || 'owned',
    location: String(data.location || ''),
    purchasePrice: Number(data.purchasePrice || 0),
    currentValue: Number(data.currentValue || 0),
    purchaseDate: String(data.purchaseDate || ''),
    rating: Number(data.rating || 0),
    coverUrl: String(data.coverUrl || ''),
    notes: String(data.notes || ''),
    quantity: Number(data.quantity || 1),
    tags: Array.isArray(data.tags) ? data.tags.map(String) : [],
    customFields: (data.customFields as Record<string, string | number | boolean>) || {},
    loanedTo: String(data.loanedTo || ''),
    loanDate: String(data.loanDate || ''),
    loanDueDate: String(data.loanDueDate || ''),
    metadataSource: String(data.metadataSource || ''),
    encryptedPrivateNotes: String(data.encryptedPrivateNotes || ''),
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

export async function ensureUserAndFamily(authUser: {
  uid: string;
  email: string | null;
  displayName: string | null;
}): Promise<{ profile: UserProfile; familyName: string; role: FamilyRole }> {
  const userPath = `users/${authUser.uid}`;
  const email = (authUser.email || '').trim().toLowerCase();
  const displayName = cleanStr(authUser.displayName || email.split('@')[0] || 'Collector', 120);

  let existingSnap;
  try {
    existingSnap = await getDoc(doc(db, 'users', authUser.uid));
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, userPath);
  }

  if (existingSnap.exists()) {
    const d = existingSnap.data();
    const profile: UserProfile = {
      uid: authUser.uid,
      displayName: String(d.displayName || displayName),
      email: String(d.email || email),
      familyId: String(d.familyId),
      currency: (d.currency as CurrencyCode) || 'USD',
      backupSchedule: (d.backupSchedule as BackupSchedule) || 'realtime',
      lastBackupAt: String(d.lastBackupAt || ''),
      encryptionEnabled: Boolean(d.encryptionEnabled),
      defaultView: (d.defaultView as ViewLayout) || 'grid',
      preferredMetadataProviders: Array.isArray(d.preferredMetadataProviders)
        ? d.preferredMetadataProviders.map(String)
        : ['openlibrary', 'googlebooks', 'itunes', 'musicbrainz'],
      createdAt: tsToIso(d.createdAt),
      updatedAt: tsToIso(d.updatedAt),
    };

    let familyName = `${profile.displayName}'s Vault`;
    let role: FamilyRole = 'owner';
    try {
      const [famSnap, memSnap] = await Promise.all([
        getDoc(doc(db, 'families', profile.familyId)),
        getDoc(doc(db, 'families', profile.familyId, 'members', authUser.uid)),
      ]);
      if (famSnap.exists()) familyName = String(famSnap.data().name || familyName);
      if (memSnap.exists()) role = (memSnap.data().role as FamilyRole) || 'viewer';
    } catch {
      // Offline or revocable read fallback
    }
    return { profile, familyName, role };
  }

  // First-time user bootstrap: create Family, Founder Member, and User Profile atomically
  const familyId = `vault_${authUser.uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48)}`;
  const familyName = `${displayName}'s Family Vault`.slice(0, 100);
  const now = serverTimestamp();

  const batch = writeBatch(db);
  batch.set(doc(db, 'families', familyId), {
    id: familyId,
    name: familyName,
    ownerId: authUser.uid,
    createdAt: now,
    updatedAt: now,
  });
  batch.set(doc(db, 'families', familyId, 'members', authUser.uid), {
    uid: authUser.uid,
    displayName,
    role: 'owner',
    joinedAt: now,
    updatedAt: now,
  });
  batch.set(doc(db, 'users', authUser.uid), {
    uid: authUser.uid,
    displayName,
    email,
    familyId,
    currency: 'USD',
    backupSchedule: 'realtime',
    lastBackupAt: new Date().toISOString(),
    encryptionEnabled: true,
    defaultView: 'grid',
    preferredMetadataProviders: ['openlibrary', 'googlebooks', 'itunes', 'musicbrainz'],
    createdAt: now,
    updatedAt: now,
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `families/${familyId}`);
  }

  return {
    profile: {
      uid: authUser.uid,
      displayName,
      email,
      familyId,
      currency: 'USD',
      backupSchedule: 'realtime',
      lastBackupAt: new Date().toISOString(),
      encryptionEnabled: true,
      defaultView: 'grid',
      preferredMetadataProviders: ['openlibrary', 'googlebooks', 'itunes', 'musicbrainz'],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    familyName,
    role: 'owner',
  };
}

export async function updateUserPreferences(
  uid: string,
  updates: Partial<Pick<UserProfile, 'displayName' | 'currency' | 'backupSchedule' | 'lastBackupAt' | 'encryptionEnabled' | 'defaultView' | 'preferredMetadataProviders'>>
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function saveCollectionItem(
  familyId: string,
  uid: string,
  item: CollectionItem,
  isNew: boolean
): Promise<void> {
  const itemId = item.id || makeSafeId('item');
  const path = `families/${familyId}/items/${itemId}`;

  const payload = {
    id: itemId,
    familyId,
    ownerId: isNew ? uid : item.ownerId || uid,
    collectionType: item.collectionType,
    title: cleanStr(item.title, FIELD_LIMITS.title) || 'Untitled',
    subtitle: cleanStr(item.subtitle, FIELD_LIMITS.subtitle),
    creator: cleanStr(item.creator, FIELD_LIMITS.creator),
    publisher: cleanStr(item.publisher, FIELD_LIMITS.publisher),
    releaseYear:
      typeof item.releaseYear === 'number' && item.releaseYear >= 0 && item.releaseYear <= 2100
        ? Math.round(item.releaseYear)
        : 0,
    barcode: cleanStr(item.barcode, FIELD_LIMITS.barcode),
    format: cleanStr(item.format, FIELD_LIMITS.format),
    genre: cleanStr(item.genre, FIELD_LIMITS.genre),
    condition: item.condition,
    status: item.status,
    location: cleanStr(item.location, FIELD_LIMITS.location),
    purchasePrice: clampNum(item.purchasePrice, 0, 10000000, 0),
    currentValue: clampNum(item.currentValue, 0, 10000000, 0),
    purchaseDate: cleanStr(item.purchaseDate, 32),
    rating: clampNum(item.rating, 0, 5, 0),
    coverUrl: cleanUrl(item.coverUrl),
    notes: cleanStr(item.notes, FIELD_LIMITS.notes),
    quantity: Math.round(clampNum(item.quantity, 1, 9999, 1)),
    tags: (item.tags || []).map((t) => cleanStr(t, 40)).filter(Boolean).slice(0, FIELD_LIMITS.tagsMax),
    customFields: sanitizeCustomFields(item.customFields),
    loanedTo: cleanStr(item.loanedTo, FIELD_LIMITS.loanedTo),
    loanDate: cleanStr(item.loanDate, 32),
    loanDueDate: cleanStr(item.loanDueDate, 32),
    metadataSource: cleanStr(item.metadataSource, FIELD_LIMITS.metadataSource),
    encryptedPrivateNotes: cleanStr(item.encryptedPrivateNotes, FIELD_LIMITS.encryptedPrivateNotes),
    updatedAt: serverTimestamp(),
  };

  try {
    if (isNew) {
      await setDoc(doc(db, 'families', familyId, 'items', itemId), {
        ...payload,
        createdAt: serverTimestamp(),
      });
    } else {
      const { id: _id, familyId: _fid, ownerId: _oid, ...mutableFields } = payload;
      await updateDoc(doc(db, 'families', familyId, 'items', itemId), mutableFields);
    }
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function removeCollectionItem(familyId: string, itemId: string): Promise<void> {
  const path = `families/${familyId}/items/${itemId}`;
  try {
    await deleteDoc(doc(db, 'families', familyId, 'items', itemId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function bulkRemoveCollectionItems(
  familyId: string,
  itemIds: string[],
  loanIdsToDelete: string[] = []
): Promise<number> {
  const refs = [
    ...itemIds.map((id) => doc(db, 'families', familyId, 'items', id)),
    ...loanIdsToDelete.map((id) => doc(db, 'families', familyId, 'loans', id)),
  ];
  const path = `families/${familyId}/items`;
  try {
    for (let i = 0; i < refs.length; i += 400) {
      const batch = writeBatch(db);
      for (const ref of refs.slice(i, i + 400)) {
        batch.delete(ref);
      }
      await batch.commit();
    }
    return itemIds.length;
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
    return 0;
  }
}

export async function clearCollectionInFirestore(
  familyId: string,
  itemIds: string[],
  loanIds: string[],
  customFieldIds: string[] = []
): Promise<number> {
  const refs = [
    ...itemIds.map((id) => doc(db, 'families', familyId, 'items', id)),
    ...loanIds.map((id) => doc(db, 'families', familyId, 'loans', id)),
    ...customFieldIds.map((id) => doc(db, 'families', familyId, 'customFieldDefs', id)),
  ];
  const path = `families/${familyId}/items`;
  try {
    for (let i = 0; i < refs.length; i += 400) {
      const batch = writeBatch(db);
      for (const ref of refs.slice(i, i + 400)) {
        batch.delete(ref);
      }
      await batch.commit();
    }
    return itemIds.length;
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
    return 0;
  }
}

export async function batchSeedItems(
  familyId: string,
  uid: string,
  items: CollectionItem[],
  fields: CustomFieldDef[]
): Promise<void> {
  const batch = writeBatch(db);
  const now = serverTimestamp();

  for (const field of fields) {
    batch.set(doc(db, 'families', familyId, 'customFieldDefs', field.id), {
      id: field.id,
      familyId,
      ownerId: uid,
      collectionType: field.collectionType,
      label: cleanStr(field.label, 80),
      fieldKey: field.fieldKey,
      fieldType: field.fieldType,
      options: (field.options || []).slice(0, 20),
      createdAt: now,
      updatedAt: now,
    });
  }

  for (const item of items.slice(0, 10)) {
    batch.set(doc(db, 'families', familyId, 'items', item.id), {
      id: item.id,
      familyId,
      ownerId: uid,
      collectionType: item.collectionType,
      title: cleanStr(item.title, FIELD_LIMITS.title),
      subtitle: cleanStr(item.subtitle, FIELD_LIMITS.subtitle),
      creator: cleanStr(item.creator, FIELD_LIMITS.creator),
      publisher: cleanStr(item.publisher, FIELD_LIMITS.publisher),
      releaseYear: item.releaseYear || 0,
      barcode: cleanStr(item.barcode, FIELD_LIMITS.barcode),
      format: cleanStr(item.format, FIELD_LIMITS.format),
      genre: cleanStr(item.genre, FIELD_LIMITS.genre),
      condition: item.condition,
      status: item.status,
      location: cleanStr(item.location, FIELD_LIMITS.location),
      purchasePrice: clampNum(item.purchasePrice, 0, 10000000, 0),
      currentValue: clampNum(item.currentValue, 0, 10000000, 0),
      purchaseDate: cleanStr(item.purchaseDate, 32),
      rating: clampNum(item.rating, 0, 5, 0),
      coverUrl: cleanUrl(item.coverUrl),
      notes: cleanStr(item.notes, FIELD_LIMITS.notes),
      quantity: Math.round(clampNum(item.quantity, 1, 9999, 1)),
      tags: (item.tags || []).slice(0, FIELD_LIMITS.tagsMax),
      customFields: sanitizeCustomFields(item.customFields),
      loanedTo: '',
      loanDate: '',
      loanDueDate: '',
      metadataSource: cleanStr(item.metadataSource, FIELD_LIMITS.metadataSource),
      encryptedPrivateNotes: '',
      createdAt: now,
      updatedAt: now,
    });
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `families/${familyId}/items`);
  }
}

export async function batchImportItems(
  familyId: string,
  uid: string,
  items: CollectionItem[],
  fields: CustomFieldDef[],
  existingFieldDefs: CustomFieldDef[] = [],
  onProgress?: (done: number, total: number) => void
): Promise<void> {
  const existingKeys = new Set(
    existingFieldDefs.map((d) => `${d.collectionType}|${d.fieldKey.toLowerCase()}`)
  );
  const newFields = fields.filter((f) => {
    const key = `${f.collectionType}|${f.fieldKey.toLowerCase()}`;
    if (existingKeys.has(key)) return false;
    existingKeys.add(key);
    return true;
  });

  if (newFields.length > 0) {
    const fieldBatch = writeBatch(db);
    const now = serverTimestamp();
    for (const field of newFields.slice(0, 40)) {
      fieldBatch.set(doc(db, 'families', familyId, 'customFieldDefs', field.id), {
        id: field.id,
        familyId,
        ownerId: uid,
        collectionType: field.collectionType,
        label: cleanStr(field.label, 80),
        fieldKey: field.fieldKey,
        fieldType: field.fieldType,
        options: (field.options || []).slice(0, 20),
        createdAt: now,
        updatedAt: now,
      });
    }
    try {
      await fieldBatch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `families/${familyId}/customFieldDefs`);
    }
  }

  const chunkSize = 350;
  for (let i = 0; i < items.length; i += chunkSize) {
    const chunk = items.slice(i, i + chunkSize);
    const batch = writeBatch(db);
    const now = serverTimestamp();
    for (const item of chunk) {
      const itemId = item.id || makeSafeId('imp');
      batch.set(doc(db, 'families', familyId, 'items', itemId), {
        id: itemId,
        familyId,
        ownerId: uid,
        collectionType: item.collectionType,
        title: cleanStr(item.title, FIELD_LIMITS.title),
        subtitle: cleanStr(item.subtitle, FIELD_LIMITS.subtitle),
        creator: cleanStr(item.creator, FIELD_LIMITS.creator),
        publisher: cleanStr(item.publisher, FIELD_LIMITS.publisher),
        releaseYear:
          typeof item.releaseYear === 'number' && item.releaseYear >= 0 && item.releaseYear <= 2100
            ? Math.round(item.releaseYear)
            : 0,
        barcode: cleanStr(item.barcode, FIELD_LIMITS.barcode),
        format: cleanStr(item.format, FIELD_LIMITS.format),
        genre: cleanStr(item.genre, FIELD_LIMITS.genre),
        condition: item.condition,
        status: item.status,
        location: cleanStr(item.location, FIELD_LIMITS.location),
        purchasePrice: clampNum(item.purchasePrice, 0, 10000000, 0),
        currentValue: clampNum(item.currentValue, 0, 10000000, 0),
        purchaseDate: cleanStr(item.purchaseDate, 32),
        rating: clampNum(item.rating, 0, 5, 0),
        coverUrl: cleanUrl(item.coverUrl),
        notes: cleanStr(item.notes, FIELD_LIMITS.notes),
        quantity: Math.round(clampNum(item.quantity, 1, 9999, 1)),
        tags: (item.tags || []).slice(0, FIELD_LIMITS.tagsMax),
        customFields: sanitizeCustomFields(item.customFields),
        loanedTo: cleanStr(item.loanedTo, FIELD_LIMITS.loanedTo),
        loanDate: cleanStr(item.loanDate, 32),
        loanDueDate: cleanStr(item.loanDueDate, 32),
        metadataSource: cleanStr(item.metadataSource, FIELD_LIMITS.metadataSource),
        encryptedPrivateNotes: cleanStr(item.encryptedPrivateNotes, FIELD_LIMITS.encryptedPrivateNotes),
        createdAt: now,
        updatedAt: now,
      });
    }
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `families/${familyId}/items`);
    }
    onProgress?.(Math.min(i + chunk.length, items.length), items.length);
  }
}

export async function saveCustomFieldDef(
  familyId: string,
  uid: string,
  def: CustomFieldDef,
  isNew: boolean
): Promise<void> {
  const path = `families/${familyId}/customFieldDefs/${def.id}`;
  try {
    if (isNew) {
      await setDoc(doc(db, 'families', familyId, 'customFieldDefs', def.id), {
        id: def.id,
        familyId,
        ownerId: uid,
        collectionType: def.collectionType,
        label: cleanStr(def.label, 80),
        fieldKey: def.fieldKey.replace(/[^a-zA-Z0-9_]/g, '').slice(0, 64),
        fieldType: def.fieldType,
        options: (def.options || []).map((o) => cleanStr(o, 60)).filter(Boolean).slice(0, 20),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'families', familyId, 'customFieldDefs', def.id), {
        collectionType: def.collectionType,
        label: cleanStr(def.label, 80),
        fieldType: def.fieldType,
        options: (def.options || []).map((o) => cleanStr(o, 60)).filter(Boolean).slice(0, 20),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteCustomFieldDef(familyId: string, fieldId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'families', familyId, 'customFieldDefs', fieldId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `families/${familyId}/customFieldDefs/${fieldId}`);
  }
}

export async function createLoan(
  familyId: string,
  uid: string,
  loan: LoanRecord
): Promise<void> {
  const batch = writeBatch(db);
  const now = serverTimestamp();

  batch.set(doc(db, 'families', familyId, 'loans', loan.id), {
    id: loan.id,
    familyId,
    ownerId: uid,
    itemId: loan.itemId,
    itemTitle: cleanStr(loan.itemTitle, 240),
    collectionType: loan.collectionType,
    borrowerName: cleanStr(loan.borrowerName, 120),
    borrowerContact: cleanStr(loan.borrowerContact, 160),
    loanDate: cleanStr(loan.loanDate, 32),
    dueDate: cleanStr(loan.dueDate, 32),
    returnedDate: '',
    status: 'active',
    notes: cleanStr(loan.notes, 500),
    createdAt: now,
    updatedAt: now,
  });

  batch.update(doc(db, 'families', familyId, 'items', loan.itemId), {
    loanedTo: cleanStr(loan.borrowerName, 120),
    loanDate: cleanStr(loan.loanDate, 32),
    loanDueDate: cleanStr(loan.dueDate, 32),
    updatedAt: now,
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `families/${familyId}/loans/${loan.id}`);
  }
}

export async function markLoanReturned(
  familyId: string,
  loan: LoanRecord
): Promise<void> {
  const today = new Date().toISOString().slice(0, 10);
  const batch = writeBatch(db);
  const now = serverTimestamp();

  batch.update(doc(db, 'families', familyId, 'loans', loan.id), {
    status: 'returned',
    returnedDate: today,
    updatedAt: now,
  });

  batch.update(doc(db, 'families', familyId, 'items', loan.itemId), {
    loanedTo: '',
    loanDate: '',
    loanDueDate: '',
    updatedAt: now,
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `families/${familyId}/loans/${loan.id}`);
  }
}

export async function loadFamilyMembers(familyId: string): Promise<FamilyMember[]> {
  try {
    const snap = await getDocs(query(collection(db, 'families', familyId, 'members'), limit(50)));
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        uid: String(data.uid || d.id),
        displayName: String(data.displayName || 'Member'),
        role: (data.role as FamilyRole) || 'viewer',
        inviteId: data.inviteId ? String(data.inviteId) : undefined,
        joinedAt: tsToIso(data.joinedAt),
        updatedAt: tsToIso(data.updatedAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `families/${familyId}/members`);
  }
}

export async function loadFamilyInvites(familyId: string): Promise<FamilyInvite[]> {
  try {
    const snap = await getDocs(query(collection(db, 'families', familyId, 'invites'), limit(50)));
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        familyId: String(data.familyId),
        familyName: String(data.familyName || ''),
        invitedEmail: String(data.invitedEmail || ''),
        role: (data.role as 'editor' | 'viewer') || 'viewer',
        invitedByUid: String(data.invitedByUid || ''),
        status: (data.status as FamilyInvite['status']) || 'pending',
        createdAt: tsToIso(data.createdAt),
        updatedAt: tsToIso(data.updatedAt),
      };
    });
  } catch {
    return [];
  }
}

export async function createFamilyInvite(
  familyId: string,
  familyName: string,
  ownerUid: string,
  invitedEmail: string,
  role: 'editor' | 'viewer'
): Promise<FamilyInvite> {
  const inviteId = makeSafeId('inv');
  const email = invitedEmail.trim().toLowerCase();
  try {
    await setDoc(doc(db, 'families', familyId, 'invites', inviteId), {
      id: inviteId,
      familyId,
      familyName: cleanStr(familyName, 100),
      invitedEmail: email,
      role,
      invitedByUid: ownerUid,
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `families/${familyId}/invites/${inviteId}`);
  }
  return {
    id: inviteId,
    familyId,
    familyName,
    invitedEmail: email,
    role,
    invitedByUid: ownerUid,
    status: 'pending',
    createdAt: new Date().toISOString(),
  };
}

export async function revokeFamilyInvite(familyId: string, inviteId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'families', familyId, 'invites', inviteId), {
      status: 'revoked',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `families/${familyId}/invites/${inviteId}`);
  }
}

export async function acceptFamilyInviteByCode(
  inviteCode: string,
  user: { uid: string; displayName: string; email: string }
): Promise<{ familyId: string; familyName: string; role: FamilyRole }> {
  const [familyId, inviteId] = inviteCode.trim().split(':');
  if (!familyId || !inviteId) {
    throw new Error('Invite code must follow the format vaultId:inviteId.');
  }

  const inviteRef = doc(db, 'families', familyId, 'invites', inviteId);
  let snap;
  try {
    snap = await getDoc(inviteRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `families/${familyId}/invites/${inviteId}`);
  }

  if (!snap.exists()) {
    throw new Error('Invitation not found or does not match your signed-in email address.');
  }

  const data = snap.data();
  if (data.status !== 'pending') {
    throw new Error('This invitation has already been used or revoked.');
  }
  if (String(data.invitedEmail).toLowerCase() !== user.email.toLowerCase()) {
    throw new Error('This invitation was sent to a different email address.');
  }

  const batch = writeBatch(db);
  const now = serverTimestamp();

  batch.update(inviteRef, {
    status: 'accepted',
    updatedAt: now,
  });
  batch.set(doc(db, 'families', familyId, 'members', user.uid), {
    uid: user.uid,
    displayName: cleanStr(user.displayName, 120),
    role: data.role,
    inviteId,
    joinedAt: now,
    updatedAt: now,
  });
  batch.update(doc(db, 'users', user.uid), {
    familyId,
    updatedAt: now,
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `families/${familyId}/members/${user.uid}`);
  }

  return {
    familyId,
    familyName: String(data.familyName || 'Shared Family Vault'),
    role: data.role as FamilyRole,
  };
}

export async function updateMemberRole(
  familyId: string,
  memberUid: string,
  role: 'editor' | 'viewer'
): Promise<void> {
  try {
    await updateDoc(doc(db, 'families', familyId, 'members', memberUid), {
      role,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `families/${familyId}/members/${memberUid}`);
  }
}

export async function removeFamilyMember(familyId: string, memberUid: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'families', familyId, 'members', memberUid));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `families/${familyId}/members/${memberUid}`);
  }
}

export async function renameFamilyVault(familyId: string, name: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'families', familyId), {
      name: cleanStr(name, 100),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `families/${familyId}`);
  }
}
