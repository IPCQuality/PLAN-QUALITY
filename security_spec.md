# Security Specification — PLAN LIQUID 3 (`plan-quality` Firestore Database)

## 1. Data Invariants
1. **Strict Per-User Isolation**: Every document across `/users/{userId}`, `/users/{userId}/workspace/{workspaceId}`, `/users/{userId}/manpower/{category}`, `/users/{userId}/plannings/{planningId}`, and `/users/{userId}/ai_learning/{learningId}` is strictly owned by `userId == request.auth.uid` with `email_verified == true`.
2. **Separated Shared Factory Master Data (`/master_data/*`)**: Non-PII factory layout and canonical baselines live in `/master_data/{masterId}`:
   - `map`: Factory floor map layout (`machines`, `cqis`, `labels`, `lines`).
   - `manpower_core`: Separated CORE manpower master roster (`core`).
   - `manpower_non_core`: Separated NON CORE & Longshift manpower master roster (`nonCore`, `longShift`).
   - `ai_learning`: Canonical AI learning baseline (`priorityRule`, `maxCoreMachines: 4`, `maxWithNonCore: 6`, `entries`) enforcing Priority 1 Core = max 4 machines for identical first-time experience across all users.
   - `manpower`: Legacy combined roster document, strictly read-only (`get` only) for one-time migration fallback; writes/deletes forbidden.
   Only verified signed-in users may `get`, `create`, or `update` active master documents; `list` and `delete` are forbidden, and `updatedBy == request.auth.uid` is enforced on every write.
3. **Separated Per-User Manpower (`/users/{userId}/manpower/{category}`)**:
   - `core`: Active Core, OT, and WW roster (`core`, `ot`, `ww`).
   - `non_core`: Active Non-Core and special role assignments (`nonCore`, `qcPassed`, `nclsCount`, `milStd`, `supportFg`).
4. **Master Gate Integrity**: Subcollection reads (`get`) and writes (`create`, `update`, `delete`) under `/users/{userId}` verify that the parent `/users/{userId}` document exists and its `userId` matches `request.auth.uid`.
5. **Immutable Ownership & Timestamps**: `userId`, `masterId`, `category`, and `createdAt` can never be mutated after creation; `createdAt == request.time` on creation and `updatedAt == request.time` on creation and update.
6. **No Shadow Fields & Bounded Volumes**: Every entity requires exact keys (`hasAll` + `hasOnly`), bounded string `.size()` limits, bounded list `.size()` limits with element type checks, valid ID regex (`^[a-zA-Z0-9_\-]+$`), and native Maps/Lists (no serialized JSON strings).
7. **Action-Scoped Updates**: Every `update` block splits into explicit action branches guarded by `affectedKeys().hasOnly(...)` after `isValid[Entity](incoming())`.

## 2. The "Dirty Dozen" Payloads (All MUST fail with `PERMISSION_DENIED`)
1. **Unauthenticated Read/Write**: Reading `/master_data/map`, `/master_data/manpower_core`, `/master_data/ai_learning`, or `/users/uidA` when `request.auth == null`.
2. **Unverified Email Write**: Creating `/users/uidA` or `/master_data/manpower_core` when `request.auth.token.email_verified == false`.
3. **Cross-Tenant Profile/Manpower Read (PII Leak)**: `uidB` attempting `get(/users/uidA)` or `get(/users/uidA/manpower/core)`.
4. **Cross-Tenant Planning/Learning List**: `uidB` attempting `list(/users/uidA/plannings)` without `uidA == request.auth.uid`.
5. **Identity Spoofing on Create**: `uidA` writing `/users/uidA/manpower/core` with `userId: "uidB"`, or `/master_data/ai_learning` with `updatedBy: "uidB"`.
6. **Shadow / Ghost Field Injection**: `uidA` creating `/users/uidA` or `/master_data/manpower_core` with an extra field `{ isAdmin: true }`.
7. **ID Poisoning & Unauthorized Master Doc / Legacy Write**: `uidA` creating `/users/uidA/plannings/bad$id`, `/master_data/evilDoc`, or writing to legacy `/master_data/manpower`.
8. **Immutable Field Tampering**: `uidA` updating `/users/uidA/manpower/core` or `/master_data/ai_learning` trying to alter `createdAt`, `userId`, `category`, or `masterId`.
9. **Client-Forged Timestamp**: `uidA` creating `/users/uidA/ai_learning/entry1` with a past `createdAt` instead of `request.time`.
10. **Denial-of-Wallet Oversized String**: `uidA` writing `textOutput` exceeding `20000` bytes or `email` exceeding `320` bytes.
11. **Unbounded Array / Invalid Element Poisoning**: `uidA` writing `master_data/ai_learning.entries` with `> 250` elements or `master_data/manpower_core.core` with non-map element `[123]`.
12. **Orphaned Subcollection Write / Master Delete**: `uidA` creating `/users/uidA/manpower/core` before parent `/users/uidA` exists, or attempting `delete(/master_data/ai_learning)`.
