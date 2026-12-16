# Security Specification: Waymark Location History

## 1. Data Invariants
1. Every `/locations/{locationId}` document belongs exclusively to a single verified user (`ownerId == request.auth.uid`).
2. `ownerId` and `createdAt` are immutable after document creation.
3. All coordinates must fall within valid geographic ranges (`-90 <= lat <= 90`, `-180 <= lng <= 180`), and `accuracy >= 0`.
4. All strings and arrays have strict upper bounds (`title <= 120`, `address <= 300`, `notes <= 2000`, `tags.size() <= 10`).
5. `createdAt` and `updatedAt` must match `request.time` (server timestamps).
6. Unauthenticated users or users without `email_verified == true` cannot read or write any Firestore documents.
7. List queries must explicitly evaluate `resource.data.ownerId == request.auth.uid` so no cross-user data scraping is possible.

## 2. Dirty Dozen Adversarial Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated Create**: Create `/locations/loc1` with `request.auth == null`.
2. **Unverified Email Write**: Create `/locations/loc1` with `request.auth.token.email_verified == false`.
3. **Identity Spoofing on Create**: Create `/locations/loc1` with `ownerId: "victim-uid"` while signed in as `"attacker-uid"`.
4. **Shadow Field Injection**: Create `/locations/loc1` including an extra undeclared key `isAdmin: true`.
5. **ID Poisoning**: Create `/locations/<150-char-invalid-id!@#>` violating `isValidId()`.
6. **Out-of-Bounds Coordinates**: Create `/locations/loc1` with `lat: 125.0`.
7. **Unbounded Notes Payload**: Create `/locations/loc1` with `notes` of length 2500 chars (> 2000 limit).
8. **Tag Array Overflow**: Create `/locations/loc1` with 11 tags (> 10 limit) or a non-string tag `[123]`.
9. **Client-Forged Timestamp**: Create `/locations/loc1` with `createdAt` set to a past client timestamp instead of `request.time`.
10. **Cross-User Read/List**: Signed in as User B, attempt `get(/locations/userA_loc1)` or `list(/locations)` without `where('ownerId', '==', userB)`.
11. **Owner Mutation on Update**: Signed in as User A, update `/locations/loc1` attempting to reassign `ownerId` or alter `createdAt`.
12. **Value Poisoning on Update**: Signed in as User A, update `/locations/loc1` setting `title: ""` (empty) or `isPinned: "yes"` (wrong type).
