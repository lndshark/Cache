# Cache Security Specification

## 1. Data Invariants
1. Every document ID across users, families, members, items, custom fields, loans, and invites matches `^[a-zA-Z0-9_\-]+$` and length `<= 128`.
2. Private user PII (`email`, preferences, backup settings) lives exclusively in `/users/{userId}` and is readable/writable only by `request.auth.uid == userId`.
3. Every family subcollection (`/items`, `/customFieldDefs`, `/loans`, `/invites`, `/members`) verifies live membership via the parent family's `/members/{request.auth.uid}` document (Master Gate). Removing a member revokes access synchronously.
4. Family `viewer` members can read vault items, custom fields, and loans, but cannot create, update, or delete records. `editor` members can manage items, custom fields, and loans. Only `owner` members can rename the family, manage invites, or change member roles.
5. `ownerId`, `familyId`, and `createdAt` are immutable after creation; `createdAt` and `updatedAt` must match `request.time`.
6. Every write operation validates `request.auth.token.email_verified == true`, enforces strict key allowlists (`hasAll`/`hasOnly` on create, `affectedKeys().hasOnly()` on update), and enforces type/length/numeric bounds via standalone `isValid*` helpers.
7. Returned loans (`status == 'returned'`) are terminal and cannot be modified by non-owners.
8. Joining a family requires either creating a new vault where the user becomes `owner`, or accepting a pending verified-email invitation atomically.

## 2. Dirty Dozen Adversarial Payloads
1. **Unverified Admin Spoof**: Write `/families/{fid}/items/{iid}` with matching email but `email_verified: false`.
2. **Cross-Family Read**: Signed-in user not in `/families/{fid}/members/{uid}` attempts `list` on `/families/{fid}/items`.
3. **PII Snooping**: Authenticated user B attempts `get` on `/users/{userA}`.
4. **Shadow Field Injection**: Create item including undocumented ghost field `isAdminVerified: true`.
5. **Owner Spoofing**: Create item with `ownerId: "victimUid"` instead of `request.auth.uid`.
6. **Immutable Hijack**: Update item changing `familyId` or `createdAt` to past timestamp.
7. **ID Poisoning**: Create item with 200-character document ID containing special symbols.
8. **Value Poisoning**: Update whitelisted `currentValue` field to a string or negative number.
9. **Viewer Privilege Escalation**: Family `viewer` attempts to create/update/delete an item or change their own role in `/members/{uid}` to `owner`.
10. **Unbounded Array Flood**: Create item with 50 tags in `tags` array.
11. **Terminal State Tampering**: Modify a `LoanRecord` after `status` has reached `'returned'`.
12. **Client Timestamp Forgery**: Create item with client-supplied `createdAt` differing from `request.time`.
