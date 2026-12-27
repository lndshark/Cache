/**
 * Firestore Security Rules Test Specification (Dirty Dozen Adversarial Suite)
 * Run against Firebase Local Emulator Suite when @firebase/rules-unit-testing is installed:
 *   firebase emulators:exec --only firestore "npx tsx firestore.rules.test.ts"
 */

export const DIRTY_DOZEN_CASES = [
  { id: 1, name: 'Unverified email spoof', expected: 'PERMISSION_DENIED' },
  { id: 2, name: 'Cross-family item list read', expected: 'PERMISSION_DENIED' },
  { id: 3, name: 'Other user PII profile read', expected: 'PERMISSION_DENIED' },
  { id: 4, name: 'Shadow field injection (isAdminVerified)', expected: 'PERMISSION_DENIED' },
  { id: 5, name: 'Owner UID spoofing on create', expected: 'PERMISSION_DENIED' },
  { id: 6, name: 'Immutable familyId / createdAt hijack', expected: 'PERMISSION_DENIED' },
  { id: 7, name: 'Oversized/special-char document ID poisoning', expected: 'PERMISSION_DENIED' },
  { id: 8, name: 'Negative or non-numeric currentValue poisoning', expected: 'PERMISSION_DENIED' },
  { id: 9, name: 'Viewer role escalation to owner', expected: 'PERMISSION_DENIED' },
  { id: 10, name: 'Unbounded tags array (>10 items)', expected: 'PERMISSION_DENIED' },
  { id: 11, name: 'Terminal returned loan tampering by editor', expected: 'PERMISSION_DENIED' },
  { id: 12, name: 'Client-forged createdAt timestamp', expected: 'PERMISSION_DENIED' },
] as const;
