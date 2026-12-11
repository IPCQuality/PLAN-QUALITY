import { initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  User,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
// Connect strictly to the named "plan-quality" Firestore database
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export const ADMIN_EMAIL = 'suryadi.k94@gmail.com';
export const DEFAULT_MANPOWER_EMAIL = 'widiaoktaf23@gmail.com';

export function isAdminUser(user: User | null | undefined): boolean {
  if (!user) return false;
  return Boolean(
    user.emailVerified &&
      user.email &&
      user.email.trim().toLowerCase() === ADMIN_EMAIL
  );
}

export function usesDefaultFactoryManpower(user: User | null | undefined): boolean {
  if (!user?.email) return false;
  return user.email.trim().toLowerCase() === DEFAULT_MANPOWER_EMAIL;
}

export function isGoogleAuthUser(user: User | null | undefined): boolean {
  if (!user) return false;
  return Boolean(
    user.emailVerified &&
      user.providerData?.some((p) => p.providerId === 'google.com')
  );
}

export function mapFirebaseAuthError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : '';

  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Email atau kata sandi salah. Periksa kembali lalu coba lagi.';
    case 'auth/email-already-in-use':
      return 'Email ini sudah terdaftar. Silakan masuk atau gunakan Lupa Kata Sandi.';
    case 'auth/invalid-email':
      return 'Format alamat email tidak valid.';
    case 'auth/weak-password':
      return 'Kata sandi minimal 6 karakter.';
    case 'auth/too-many-requests':
      return 'Terlalu banyak percobaan login. Tunggu beberapa saat sebelum mencoba lagi.';
    case 'auth/operation-not-allowed':
      return 'Login Email & Kata Sandi belum diaktifkan di Firebase Console (Authentication → Sign-in method → Email/Password).';
    case 'auth/popup-closed-by-user':
      return 'Jendela login Google ditutup sebelum selesai.';
    case 'auth/popup-blocked':
      return 'Popup login diblokir oleh browser. Izinkan popup atau coba lagi.';
    case 'auth/network-request-failed':
      return 'Koneksi internet bermasalah. Periksa jaringan Anda lalu coba lagi.';
    case 'auth/user-disabled':
      return 'Akun ini telah dinonaktifkan. Hubungi admin.';
    default:
      return error instanceof Error && error.message
        ? error.message
        : 'Terjadi kendala saat autentikasi. Silakan coba lagi.';
  }
}

export const GOOGLE_SHEETS_SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive.file',
];

// Strictly in-memory OAuth token cache (never written to localStorage/sessionStorage)
let cachedGoogleAccessToken: string | null = null;
let cachedTokenExpiresAt = 0;

export function getCachedGoogleAccessToken(): string | null {
  if (!cachedGoogleAccessToken) return null;
  if (Date.now() > cachedTokenExpiresAt - 30_000) {
    cachedGoogleAccessToken = null;
    cachedTokenExpiresAt = 0;
    return null;
  }
  return cachedGoogleAccessToken;
}

export function clearCachedGoogleAccessToken(): void {
  cachedGoogleAccessToken = null;
  cachedTokenExpiresAt = 0;
}

export function buildGoogleProvider(includeSheetsScopes = true): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  if (includeSheetsScopes) {
    GOOGLE_SHEETS_SCOPES.forEach((scope) => provider.addScope(scope));
  }
  provider.setCustomParameters({
    prompt: 'select_account',
  });
  return provider;
}

export async function signInWithGoogle(requestSheetsScopes = true): Promise<{
  user: User;
  accessToken: string | null;
}> {
  const provider = buildGoogleProvider(requestSheetsScopes);
  const result = await signInWithPopup(auth, provider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  const token = credential?.accessToken || null;
  if (token) {
    cachedGoogleAccessToken = token;
    cachedTokenExpiresAt = Date.now() + 50 * 60 * 1000;
  }
  return {
    user: result.user,
    accessToken: token,
  };
}

export async function signInWithEmail(
  email: string,
  password: string
): Promise<User> {
  clearCachedGoogleAccessToken();
  const normalizedEmail = email.trim().toLowerCase();
  const result = await signInWithEmailAndPassword(auth, normalizedEmail, password);
  return result.user;
}

export async function registerWithEmail(
  email: string,
  password: string,
  displayName: string
): Promise<User> {
  clearCachedGoogleAccessToken();
  const normalizedEmail = email.trim().toLowerCase();
  const cleanName = displayName.trim().slice(0, 160);
  const result = await createUserWithEmailAndPassword(auth, normalizedEmail, password);
  if (cleanName) {
    await updateProfile(result.user, { displayName: cleanName });
  }
  return result.user;
}

export async function resetPasswordByEmail(email: string): Promise<void> {
  const normalizedEmail = email.trim().toLowerCase();
  await sendPasswordResetEmail(auth, normalizedEmail);
}

export async function refreshGoogleSheetsToken(): Promise<string> {
  const provider = new GoogleAuthProvider();
  GOOGLE_SHEETS_SCOPES.forEach((scope) => provider.addScope(scope));
  if (auth.currentUser?.email) {
    provider.setCustomParameters({
      login_hint: auth.currentUser.email,
      prompt: 'consent',
    });
  }
  const result = await signInWithPopup(auth, provider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  const token = credential?.accessToken || null;
  if (!token) {
    throw new Error('Token akses Google Sheets tidak diterima. Silakan izinkan akses Drive/Sheets.');
  }
  cachedGoogleAccessToken = token;
  cachedTokenExpiresAt = Date.now() + 50 * 60 * 1000;
  return token;
}

export async function signOutGoogle(): Promise<void> {
  clearCachedGoogleAccessToken();
  await signOut(auth);
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();
