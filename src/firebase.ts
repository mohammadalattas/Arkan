import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  setPersistence,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  User,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore, initializeFirestore } from 'firebase/firestore';

interface FirebaseAppletConfig {
  apiKey?: string;
  authDomain?: string;
  projectId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId?: string;
  measurementId?: string;
  firestoreDatabaseId?: string;
}

const localConfigModules = import.meta.glob<{ default: FirebaseAppletConfig }>(
  '../firebase-applet-config.json',
  { eager: true },
);
const localConfig: FirebaseAppletConfig =
  Object.values(localConfigModules)[0]?.default ?? {};

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || localConfig.apiKey || '',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || localConfig.authDomain || '',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || localConfig.projectId || '',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || localConfig.storageBucket || '',
  messagingSenderId:
    import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || localConfig.messagingSenderId || '',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || localConfig.appId || '',
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || localConfig.measurementId || '',
};

export const firestoreDatabaseId =
  import.meta.env.VITE_FIREBASE_DATABASE_ID || localConfig.firestoreDatabaseId || '(default)';

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId,
);

const app = initializeApp(firebaseConfig);

function createFirestoreDb() {
  try {
    // Long-polling avoids silent WebChannel stalls inside iframes, Safari, VPNs, and proxies
    return initializeFirestore(
      app,
      {
        experimentalForceLongPolling: true,
        ignoreUndefinedProperties: true,
      },
      firestoreDatabaseId,
    );
  } catch {
    return getFirestore(app, firestoreDatabaseId);
  }
}

export const db = createFirestoreDb();
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const ADMIN_EMAIL = 'mohammad.attas@gmail.com';

async function testConnection(): Promise<void> {
  if (!isFirebaseConfigured) {
    console.error(
      'Firebase configuration is missing. If hosted on GitHub Pages, configure VITE_FIREBASE_* secrets (including VITE_FIREBASE_DATABASE_ID).',
    );
    return;
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

const READ_QUOTA_COOLDOWN_KEY = 'arkan_firestore_read_quota_until_v2';
const WRITE_QUOTA_COOLDOWN_KEY = 'arkan_firestore_write_quota_until_v2';
const READ_QUOTA_COOLDOWN_MS = 15 * 60 * 1000;

function getNextPacificMidnightMs(nowMs = Date.now()): number {
  try {
    // Determine current date/time parts in America/Los_Angeles (Pacific)
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Los_Angeles',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(new Date(nowMs));
    const map = Object.fromEntries(parts.map((p) => [p.type, Number(p.value)]));
    const hour = map.hour === 24 ? 0 : map.hour;
    const elapsedTodayMs = ((hour * 60 + map.minute) * 60 + map.second) * 1000;
    const msUntilMidnight = Math.max(60_000, 24 * 60 * 60 * 1000 - elapsedTodayMs + 60_000);
    return nowMs + msUntilMidnight;
  } catch {
    return nowMs + 60 * 60 * 1000;
  }
}

export function isQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return (
    msg.includes('resource-exhausted') ||
    msg.includes('Quota limit exceeded') ||
    msg.includes('Quota exceeded') ||
    msg.includes('Free daily read units') ||
    msg.includes('Free daily write units')
  );
}

function readCooldownFlag(key: string): boolean {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return false;
    const until = Number(raw);
    if (!Number.isFinite(until) || Date.now() > until) {
      localStorage.removeItem(key);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function writeCooldownFlag(key: string, untilMs: number): void {
  try {
    localStorage.setItem(key, String(untilMs));
  } catch {
    // Ignore storage issues
  }
}

function clearCooldownFlag(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // Ignore storage issues
  }
}

export function isFirestoreReadQuotaExceeded(): boolean {
  return readCooldownFlag(READ_QUOTA_COOLDOWN_KEY);
}

export function isFirestoreWriteQuotaExceeded(): boolean {
  return readCooldownFlag(WRITE_QUOTA_COOLDOWN_KEY);
}

export function markFirestoreReadQuotaExceeded(): void {
  writeCooldownFlag(READ_QUOTA_COOLDOWN_KEY, Date.now() + READ_QUOTA_COOLDOWN_MS);
}

export function markFirestoreWriteQuotaExceeded(): void {
  writeCooldownFlag(WRITE_QUOTA_COOLDOWN_KEY, getNextPacificMidnightMs());
}

export function clearFirestoreReadQuotaExceeded(): void {
  clearCooldownFlag(READ_QUOTA_COOLDOWN_KEY);
}

export function clearFirestoreWriteQuotaExceeded(): void {
  clearCooldownFlag(WRITE_QUOTA_COOLDOWN_KEY);
}

export function markFirestoreQuotaExceededFromError(err: unknown): void {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  const isWrite = msg.includes('Free daily write units') || msg.includes('write units');
  const isRead = msg.includes('Free daily read units') || msg.includes('read units');
  if (isWrite) {
    markFirestoreWriteQuotaExceeded();
  } else if (isRead) {
    markFirestoreReadQuotaExceeded();
  } else {
    markFirestoreReadQuotaExceeded();
    markFirestoreWriteQuotaExceeded();
  }
}

export function markFirestoreQuotaExceeded(): void {
  markFirestoreReadQuotaExceeded();
  markFirestoreWriteQuotaExceeded();
}

export function clearFirestoreQuotaExceeded(): void {
  // Only clear read cooldown on successful reads; never clear write cooldown from a read
  clearFirestoreReadQuotaExceeded();
}

export function isFirestoreQuotaExceeded(): boolean {
  return isFirestoreReadQuotaExceeded() || isFirestoreWriteQuotaExceeded();
}

export function isAdminUser(user: User | null): boolean {
  if (!user || !user.email || !user.emailVerified) return false;
  return user.email.trim().toLowerCase() === ADMIN_EMAIL.toLowerCase();
}

function formatAuthError(err: unknown): Error {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';

  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return new Error('Google sign-in popup was closed before completing.');
  }
  if (code === 'auth/unauthorized-domain') {
    const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
    return new Error(
      `Domain "${host}" is not authorized in Firebase Authentication > Settings > Authorized domains.`,
    );
  }
  if (code === 'auth/operation-not-allowed') {
    return new Error('Google Sign-In is not enabled in Firebase Authentication.');
  }
  if (code === 'auth/network-request-failed') {
    return new Error('Network error during Google sign-in. Check your connection and try again.');
  }
  return err instanceof Error ? err : new Error('Google sign-in failed.');
}

export function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s.`));
    }, ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

export async function resolvePendingRedirectSignIn(): Promise<{
  user: User | null;
  errorMessage: string | null;
}> {
  try {
    const result = await withTimeout(getRedirectResult(auth), 8000, 'Redirect sign-in check');
    if (result?.user) {
      if (!result.user.emailVerified) {
        await withTimeout(result.user.reload(), 5000, 'Account reload').catch(() => {});
      }
      await withTimeout(result.user.getIdToken(true), 6000, 'Token refresh').catch(() => {});
    }
    return { user: result?.user ?? null, errorMessage: null };
  } catch (err) {
    return { user: null, errorMessage: formatAuthError(err).message };
  }
}

export async function signInWithGoogle(): Promise<User | null> {
  if (!isFirebaseConfigured) {
    throw new Error(
      'Firebase database/auth config is missing for this host. Add your VITE_FIREBASE_* and VITE_FIREBASE_DATABASE_ID secrets or play via the Cloud Run URL.',
    );
  }
  try {
    await setPersistence(auth, browserLocalPersistence).catch(() => {});
    const result = await signInWithPopup(auth, googleProvider);
    if (result.user && !result.user.emailVerified) {
      await withTimeout(result.user.reload(), 5000, 'Account reload').catch(() => {});
    }
    if (result.user) {
      await withTimeout(result.user.getIdToken(true), 6000, 'Token refresh').catch(() => {});
    }
    return result.user;
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';

    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment'
    ) {
      await signInWithRedirect(auth, googleProvider);
      return null;
    }
    throw formatAuthError(err);
  }
}

export async function signOutUser(): Promise<void> {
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
  path: string | null,
): never {
  if (isQuotaError(error)) {
    markFirestoreQuotaExceededFromError(error);
  }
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
  console.error('Firestore Error:', JSON.stringify(errInfo));
  if (isQuotaError(error)) {
    throw new Error('Firebase free-tier daily quota reached (resets midnight Pacific; no Firebase billing required).');
  }
  throw new Error(JSON.stringify(errInfo));
}

