# Security Specification — PLAN LIQUID 3 (`plan-quality` Firestore Database)

## 1. Data Invariants
1. **Strict Per-User Isolation**: Every document across `/users/{userId}`, `/users/{userId}/workspace/{workspaceId}`, `/users/{userId}/manpower/{category}`, `/users/{userId}/plannings/{planningId}`, and `/users/{userId}/ai_learning/{learningId}` is strictly owned by `userId == request.auth.uid` with verified authorization (`isBootstrapAdmin()`, `isGoogleUser()`, or approved `access_requests/{uid}`). Users can never read, list, create, update, or delete another user's documents.
2. **Admin-Only Canonical Master Data (`/master_data/*`)**: Non-PII factory layout and canonical baselines live in `/master_data/{masterId}` (`map`, `manpower_core`, `manpower_non_core`, `ai_learning`).
   - Only `isBootstrapAdmin()` (`suryadi.k94@gmail.com` with `email_verified == true`) may `create` or `update` `/master_data/*` documents.
   - Regular authorized users (`Pengawas`) only have read-only `get` access to those canonical baseline documents; `list` and `delete` are forbidden for all users.
   - Any personal map layout modifications made by a `Pengawas` user are isolated strictly inside their own `/users/{userId}/workspace/main.customMapNodes` field (`machines`, `cqis`, `labels`, `lines`).
3. **Separated Per-User Manpower (`/users/{userId}/manpower/{category}`)**:
   - `core`: Active Core, OT, and WW roster (`core`, `ot`, `ww`).
   - `non_core`: Active Non-Core and special role assignments (`nonCore`, `qcPassed`, `nclsCount`, `milStd`, `supportFg`).
   - `roster`: Personal custom manpower personnel added by that user (`core`, `nonCore`).
4. **Parent Existence & Ownership Integrity**: Subcollection `create` writes verify that `/users/{userId}` exists (`exists()` or `existsAfter()` for atomic initial batching), while `get`, `list`, `update`, and `delete` enforce `isOwner(userId)` and `existing().userId == request.auth.uid` without redundant parent reads.
5. **Immutable Ownership, Roles & Timestamps**: `userId`, `masterId`, `category`, and `createdAt` can never be mutated after creation; `role` in `/users/{userId}` cannot be mutated by non-admin users; `email` must match `request.auth.token.email`; `createdAt == request.time` on creation and `updatedAt == request.time` on creation and update.
6. **No Shadow Fields & Bounded Volumes**: Every entity requires exact keys (`hasAll` + `hasOnly`), bounded string `.size()` limits, bounded list `.size()` limits with element type checks, valid ID regex (`^[a-zA-Z0-9_\-]+$`), and native Maps/Lists.
7. **Action-Scoped Updates**: Every `update` block checks `isValid[Entity](incoming())` and `affectedKeys().hasOnly(...)` for targeted partial updates.

## 2. The "Dirty Dozen" Payloads (All MUST fail with `PERMISSION_DENIED`)
1. **Unauthenticated Read/Write**: Reading `/master_data/ai_learning` or `/users/uidA` when `request.auth == null`.
2. **Unverified Email Write / Non-Admin Master Write**: Non-admin `Pengawas` user attempting to `create` or `update` `/master_data/map` or `/master_data/manpower_core`.
3. **Cross-Tenant Profile/Manpower Read (PII Leak)**: `uidB` attempting `get(/users/uidA)` or `get(/users/uidA/manpower/core)`.
4. **Cross-Tenant Planning/Learning List**: `uidB` attempting `list(/users/uidA/plannings)` without `uidA == request.auth.uid`.
5. **Identity Spoofing on Create**: `uidA` writing `/users/uidA/manpower/core` with `userId: "uidB"`, or `/users/uidA` with someone else's email.
6. **Shadow / Ghost Field Injection**: `uidA` creating `/users/uidA/workspace/main` with an extra key inside `customMapNodes` or top-level `{ isAdmin: true }`.
7. **ID Poisoning & Unauthorized Master Doc / Legacy Write**: `uidA` creating `/users/uidA/plannings/bad$id`, `/master_data/evilDoc`, or writing to legacy `/master_data/manpower`.
8. **Immutable Field / Role Escalation Tampering**: `uidA` updating `/users/uidA` to change `role` to `'Admin'`, or updating `/users/uidA/manpower/core` to alter `category` or `createdAt`.
9. **Client-Forged Timestamp**: `uidA` creating `/users/uidA/ai_learning/entry1` with a past `createdAt` instead of `request.time`.
10. **Denial-of-Wallet Oversized String**: `uidA` writing `textOutput` exceeding `20000` bytes or `email` exceeding `320` bytes.
11. **Unbounded Array / Invalid Element Poisoning**: Admin writing `master_data/ai_learning.entries` with `> 250` elements or non-map element `[12345]`.
12. **Orphaned Subcollection Write / Master Delete**: `uidA` creating `/users/uidA/manpower/core` before parent `/users/uidA` exists, or attempting `delete(/master_data/ai_learning)`.
