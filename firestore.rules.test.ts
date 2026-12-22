/**
 * Security Rules Verification Suite (Dirty Dozen Payloads)
 * Designed for @firebase/rules-unit-testing against plan-quality rules.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  actorUid: string | null;
  emailVerified: boolean;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Unauthenticated master_data or profile read',
    operation: 'get',
    path: '/master_data/ai_learning',
    actorUid: null,
    emailVerified: false,
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Non-admin Pengawas write rejected on shared master_data/manpower_core',
    operation: 'create',
    path: '/master_data/manpower_core',
    actorUid: 'userA',
    emailVerified: true,
    payload: {
      masterId: 'manpower_core',
      core: [],
      updatedBy: 'userA',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Cross-tenant user manpower read',
    operation: 'get',
    path: '/users/userA/manpower/core',
    actorUid: 'userB',
    emailVerified: true,
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Cross-tenant planning list',
    operation: 'list',
    path: '/users/userA/plannings',
    actorUid: 'userB',
    emailVerified: true,
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Identity spoofing on user manpower create',
    operation: 'create',
    path: '/users/userA/manpower/core',
    actorUid: 'userA',
    emailVerified: true,
    payload: { userId: 'userB', category: 'core', core: [], ot: [], ww: [] },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Shadow ghost field injection in workspace customMapNodes',
    operation: 'update',
    path: '/users/userA/workspace/main',
    actorUid: 'userA',
    emailVerified: true,
    payload: {
      customMapNodes: { machines: [], evilKey: true },
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Write forbidden on legacy combined master_data/manpower or evilDoc',
    operation: 'create',
    path: '/master_data/manpower',
    actorUid: 'userA',
    emailVerified: true,
    payload: { masterId: 'manpower', updatedBy: 'userA' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Immutable role escalation or category tampering on update',
    operation: 'update',
    path: '/users/userA',
    actorUid: 'userA',
    emailVerified: true,
    payload: { role: 'Admin' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Client-forged timestamp on AI learning',
    operation: 'create',
    path: '/users/userA/ai_learning/s1_m1__cqi1',
    actorUid: 'userA',
    emailVerified: true,
    payload: {
      userId: 'userA',
      shift: 1,
      lastDate: '2026-10-01',
      machineId: 'm1',
      machineName: 'AST 1',
      cqiNum: 1,
      cqiName: 'CQI 1',
      weight: 1,
      createdAt: '2020-01-01T00:00:00Z',
      updatedAt: '2020-01-01T00:00:00Z',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Oversized string Denial-of-Wallet attack',
    operation: 'create',
    path: '/users/userA/plannings/plan2',
    actorUid: 'userA',
    emailVerified: true,
    payload: { textOutput: 'x'.repeat(25000) },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Non-admin Pengawas update rejected on master_data/map',
    operation: 'update',
    path: '/master_data/map',
    actorUid: 'userA',
    emailVerified: true,
    payload: {
      machines: [],
      updatedBy: 'userA',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Delete forbidden on shared master_data',
    operation: 'delete',
    path: '/master_data/ai_learning',
    actorUid: 'userA',
    emailVerified: true,
    expected: 'PERMISSION_DENIED',
  },
];
