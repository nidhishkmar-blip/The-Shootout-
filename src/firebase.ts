import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  User,
  createUserWithEmailAndPassword,
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import { MatchSummary, ShootoutStats } from './game/types';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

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

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export const EMPTY_CLOUD_STATS: ShootoutStats = {
  totalMatches: 0,
  wins: 0,
  losses: 0,
  totalGoals: 0,
  totalKicks: 0,
  totalSaves: 0,
  bestScore: 0,
  perfectShootouts: 0,
  history: [],
};

const MAX_CLOUD_HISTORY = 12;
const MAX_COUNTER = 1_000_000;

function clampNonNegInt(value: unknown): number {
  const n = typeof value === 'number' ? Math.floor(value) : Number.parseInt(String(value ?? 0), 10);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(n, MAX_COUNTER);
}

function clampString(value: string, maxLen: number, fallback: string): string {
  const trimmed = (value || '').trim();
  if (!trimmed) return fallback;
  return trimmed.slice(0, maxLen);
}

function sanitizeMatchId(rawId: string, playedAt: number): string {
  const cleaned = (rawId || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
  if (cleaned.length >= 1) return cleaned;
  return `m_${Math.max(0, Math.floor(playedAt))}`;
}

export function subscribeToAuth(callback: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, callback);
}

export async function signInWithGooglePopup(): Promise<User> {
  const cred = await signInWithPopup(auth, googleProvider);
  return cred.user;
}

export async function signInWithEmailPassword(email: string, password: string): Promise<User> {
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  return cred.user;
}

export async function createAccountWithEmailPassword(email: string, password: string): Promise<User> {
  const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
  return cred.user;
}

export async function signOutAccount(): Promise<void> {
  await signOut(auth);
}

export async function loadUserCloudStats(uid: string): Promise<ShootoutStats> {
  const currentUid = auth.currentUser?.uid;
  if (!currentUid || currentUid !== uid) {
    return EMPTY_CLOUD_STATS;
  }

  const userPath = `users/${uid}`;
  let userData: Record<string, unknown> | null = null;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (snap.exists()) {
      userData = snap.data() as Record<string, unknown>;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath);
  }

  if (!userData) {
    return EMPTY_CLOUD_STATS;
  }

  const matchesPath = `users/${uid}/matches`;
  const history: MatchSummary[] = [];
  try {
    const q = query(
      collection(db, 'users', uid, 'matches'),
      where('uid', '==', uid),
      limit(25),
    );
    const snap = await getDocs(q);
    snap.forEach((docSnap) => {
      const d = docSnap.data() as Record<string, unknown>;
      const firstShooter = d.firstShooter === 'OPP' ? 'OPP' : 'USER';
      const winner =
        d.winner === 'USER' || d.winner === 'OPP' || d.winner === 'DRAW' ? d.winner : 'DRAW';
      history.push({
        id: typeof d.id === 'string' ? d.id : docSnap.id,
        playedAt: typeof d.playedAt === 'number' ? d.playedAt : 0,
        userTeamId: typeof d.userTeamId === 'string' ? d.userTeamId : '',
        userTeamName: typeof d.userTeamName === 'string' ? d.userTeamName : '',
        userTeamCode: typeof d.userTeamCode === 'string' ? d.userTeamCode : '',
        oppTeamId: typeof d.oppTeamId === 'string' ? d.oppTeamId : '',
        oppTeamName: typeof d.oppTeamName === 'string' ? d.oppTeamName : '',
        oppTeamCode: typeof d.oppTeamCode === 'string' ? d.oppTeamCode : '',
        firstShooter,
        userGoals: clampNonNegInt(d.userGoals),
        oppGoals: clampNonNegInt(d.oppGoals),
        userSaves: clampNonNegInt(d.userSaves),
        roundsPlayed: clampNonNegInt(d.roundsPlayed),
        winner,
        kicks: [],
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, matchesPath);
  }

  history.sort((a, b) => b.playedAt - a.playedAt);

  return {
    totalMatches: clampNonNegInt(userData.totalMatches),
    wins: clampNonNegInt(userData.wins),
    losses: clampNonNegInt(userData.losses),
    totalGoals: clampNonNegInt(userData.totalGoals),
    totalKicks: clampNonNegInt(userData.totalKicks),
    totalSaves: clampNonNegInt(userData.totalSaves),
    bestScore: clampNonNegInt(userData.bestScore),
    perfectShootouts: clampNonNegInt(userData.perfectShootouts),
    history: history.slice(0, MAX_CLOUD_HISTORY),
  };
}

export async function saveCloudMatchResult(
  uid: string,
  summary: MatchSummary,
): Promise<ShootoutStats> {
  const currentUid = auth.currentUser?.uid;
  if (!currentUid || currentUid !== uid) {
    return EMPTY_CLOUD_STATS;
  }

  const userPath = `users/${uid}`;
  const userRef = doc(db, 'users', uid);

  let existingExists = false;
  let base: ShootoutStats = EMPTY_CLOUD_STATS;
  try {
    const snap = await getDoc(userRef);
    if (snap.exists()) {
      existingExists = true;
      const d = snap.data() as Record<string, unknown>;
      base = {
        totalMatches: clampNonNegInt(d.totalMatches),
        wins: clampNonNegInt(d.wins),
        losses: clampNonNegInt(d.losses),
        totalGoals: clampNonNegInt(d.totalGoals),
        totalKicks: clampNonNegInt(d.totalKicks),
        totalSaves: clampNonNegInt(d.totalSaves),
        bestScore: clampNonNegInt(d.bestScore),
        perfectShootouts: clampNonNegInt(d.perfectShootouts),
        history: [],
      };
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath);
  }

  const userKicksTaken = clampNonNegInt(summary.kicks.filter((k) => k.side === 'USER').length);
  const regGoals = Math.min(clampNonNegInt(summary.userGoals), 5);
  const playedAt = Math.max(0, Math.floor(summary.playedAt || Date.now()));
  const matchId = sanitizeMatchId(summary.id, playedAt);

  const nextTotals = {
    totalMatches: clampNonNegInt(base.totalMatches + 1),
    wins: clampNonNegInt(base.wins + (summary.winner === 'USER' ? 1 : 0)),
    losses: clampNonNegInt(base.losses + (summary.winner === 'OPP' ? 1 : 0)),
    totalGoals: clampNonNegInt(base.totalGoals + clampNonNegInt(summary.userGoals)),
    totalKicks: clampNonNegInt(base.totalKicks + userKicksTaken),
    totalSaves: clampNonNegInt(base.totalSaves + clampNonNegInt(summary.userSaves)),
    bestScore: clampNonNegInt(Math.max(base.bestScore, clampNonNegInt(summary.userGoals))),
    perfectShootouts: clampNonNegInt(
      base.perfectShootouts + (summary.roundsPlayed === 5 && regGoals === 5 ? 1 : 0),
    ),
  };

  // Fetch existing match docs so we can prune old entries beyond MAX_CLOUD_HISTORY
  const matchesPath = `users/${uid}/matches`;
  let existingDocs: { id: string; playedAt: number }[] = [];
  if (existingExists) {
    try {
      const q = query(collection(db, 'users', uid, 'matches'), where('uid', '==', uid), limit(25));
      const snap = await getDocs(q);
      existingDocs = snap.docs.map((d) => ({
        id: d.id,
        playedAt: typeof d.data().playedAt === 'number' ? (d.data().playedAt as number) : 0,
      }));
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, matchesPath);
    }
  }

  const batch = writeBatch(db);
  if (existingExists) {
    batch.update(userRef, {
      ...nextTotals,
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.set(userRef, {
      uid,
      ...nextTotals,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const matchRef = doc(db, 'users', uid, 'matches', matchId);
  batch.set(matchRef, {
    uid,
    id: matchId,
    playedAt,
    userTeamId: clampString(summary.userTeamId, 40, 'team'),
    userTeamName: clampString(summary.userTeamName, 80, 'Your Team'),
    userTeamCode: clampString(summary.userTeamCode, 12, 'YOU'),
    oppTeamId: clampString(summary.oppTeamId, 40, 'opp'),
    oppTeamName: clampString(summary.oppTeamName, 80, 'Opponent'),
    oppTeamCode: clampString(summary.oppTeamCode, 12, 'OPP'),
    firstShooter: summary.firstShooter === 'OPP' ? 'OPP' : 'USER',
    userGoals: clampNonNegInt(summary.userGoals),
    oppGoals: clampNonNegInt(summary.oppGoals),
    userSaves: clampNonNegInt(summary.userSaves),
    roundsPlayed: clampNonNegInt(summary.roundsPlayed),
    userKicksTaken,
    winner:
      summary.winner === 'USER' || summary.winner === 'OPP' || summary.winner === 'DRAW'
        ? summary.winner
        : 'DRAW',
    createdAt: serverTimestamp(),
  });

  if (existingDocs.length >= MAX_CLOUD_HISTORY) {
    existingDocs.sort((a, b) => b.playedAt - a.playedAt);
    const toDelete = existingDocs
      .filter((d) => d.id !== matchId)
      .slice(MAX_CLOUD_HISTORY - 1);
    for (const oldDoc of toDelete) {
      batch.delete(doc(db, 'users', uid, 'matches', oldDoc.id));
    }
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${userPath} & ${matchesPath}/${matchId}`);
  }

  return loadUserCloudStats(uid);
}

export async function clearCloudStats(uid: string): Promise<ShootoutStats> {
  const currentUid = auth.currentUser?.uid;
  if (!currentUid || currentUid !== uid) {
    return EMPTY_CLOUD_STATS;
  }

  const userPath = `users/${uid}`;
  const matchesPath = `users/${uid}/matches`;
  const userRef = doc(db, 'users', uid);

  let userExists = false;
  try {
    const snap = await getDoc(userRef);
    userExists = snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath);
  }

  let matchDocs: { id: string }[] = [];
  if (userExists) {
    try {
      const q = query(collection(db, 'users', uid, 'matches'), where('uid', '==', uid), limit(50));
      const snap = await getDocs(q);
      matchDocs = snap.docs.map((d) => ({ id: d.id }));
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, matchesPath);
    }
  }

  if (!userExists && matchDocs.length === 0) {
    return EMPTY_CLOUD_STATS;
  }

  const batch = writeBatch(db);
  if (userExists) {
    batch.update(userRef, {
      totalMatches: 0,
      wins: 0,
      losses: 0,
      totalGoals: 0,
      totalKicks: 0,
      totalSaves: 0,
      bestScore: 0,
      perfectShootouts: 0,
      updatedAt: serverTimestamp(),
    });
  }
  for (const m of matchDocs) {
    batch.delete(doc(db, 'users', uid, 'matches', m.id));
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }

  return EMPTY_CLOUD_STATS;
}
