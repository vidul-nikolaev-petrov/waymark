import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from '../firebase';
import { sanitizeLocationInput, type SavedLocation } from '../types/location';

const LOCAL_STORAGE_KEY = 'waymark_local_locations_v1';

function readLocalLocations(): SavedLocation[] {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is SavedLocation =>
        Boolean(item) &&
        typeof item.id === 'string' &&
        typeof item.lat === 'number' &&
        typeof item.lng === 'number'
    );
  } catch {
    return [];
  }
}

function writeLocalLocations(items: SavedLocation[]) {
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

function timestampToMs(value: unknown): number {
  if (value instanceof Timestamp) return value.toMillis();
  if (typeof value === 'number') return value;
  if (value && typeof (value as { toMillis?: () => number }).toMillis === 'function') {
    return (value as { toMillis: () => number }).toMillis();
  }
  return Date.now();
}

export interface CreateLocationPayload {
  title: string;
  address?: string;
  notes?: string;
  tags?: string[];
  lat: number;
  lng: number;
  accuracy?: number;
  isPinned?: boolean;
}

export interface UpdateLocationPayload {
  title?: string;
  address?: string;
  notes?: string;
  tags?: string[];
  isPinned?: boolean;
}

export function useLocations() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [locations, setLocations] = useState<SavedLocation[]>(() => readLocalLocations());
  const [isLoading, setIsLoading] = useState(true);
  const migratedForUidRef = useRef<string | null>(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setLocations(readLocalLocations());
        setIsLoading(false);
      }
    });
    return unsubscribe;
  }, []);

  const uid = user?.uid ?? null;

  // Migrate any local unsynced locations when user signs in
  useEffect(() => {
    if (!authReady || !uid || !user?.emailVerified) return;
    if (migratedForUidRef.current === uid) return;
    migratedForUidRef.current = uid;

    const localItems = readLocalLocations();
    if (localItems.length === 0) return;

    void (async () => {
      try {
        for (const item of localItems.slice(0, 20)) {
          const clean = sanitizeLocationInput(item);
          const id = /^[a-zA-Z0-9_\-]+$/.test(item.id) ? item.id : crypto.randomUUID();
          await setDoc(doc(db, 'locations', id), {
            ownerId: uid,
            title: clean.title,
            address: clean.address,
            notes: clean.notes,
            tags: clean.tags,
            lat: clean.lat,
            lng: clean.lng,
            accuracy: clean.accuracy,
            isPinned: Boolean(item.isPinned),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        writeLocalLocations([]);
      } catch (err) {
        console.error('Local migration failed:', err);
      }
    })();
  }, [authReady, uid, user?.emailVerified]);

  // Live Firestore subscription when signed in
  useEffect(() => {
    if (!authReady || !uid) return;

    setIsLoading(true);
    const collectionPath = 'locations';
    const q = query(collection(db, collectionPath), where('ownerId', '==', uid), limit(100));

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const next: SavedLocation[] = snapshot.docs.map((docSnap) => {
          const data = docSnap.data();
          return {
            id: docSnap.id,
            ownerId: String(data.ownerId ?? uid),
            title: String(data.title ?? 'Saved Spot'),
            address: String(data.address ?? ''),
            notes: String(data.notes ?? ''),
            tags: Array.isArray(data.tags) ? data.tags.map(String) : [],
            lat: Number(data.lat ?? 0),
            lng: Number(data.lng ?? 0),
            accuracy: Number(data.accuracy ?? 0),
            isPinned: Boolean(data.isPinned),
            createdAt: timestampToMs(data.createdAt),
            updatedAt: timestampToMs(data.updatedAt),
          };
        });
        next.sort((a, b) => b.createdAt - a.createdAt);
        setLocations(next);
        setIsLoading(false);
      },
      (error) => {
        setIsLoading(false);
        handleFirestoreError(error, OperationType.LIST, collectionPath);
      }
    );

    return unsubscribe;
  }, [authReady, uid]);

  const signInWithGoogle = useCallback(async () => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to sign in with Google.';
      if (msg.includes('popup-closed-by-user')) {
        return;
      }
      if (msg.includes('auth/unauthorized-domain')) {
        const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
        setAuthError(
          `Sign-in is blocked because "${host}" is not listed in Firebase Authentication → Settings → Authorized domains.`
        );
      } else {
        setAuthError(msg);
      }
    } finally {
      setAuthLoading(false);
    }
  }, []);

  const signOutUser = useCallback(async () => {
    setAuthError(null);
    await signOut(auth);
  }, []);

  const createLocation = useCallback(
    async (payload: CreateLocationPayload): Promise<SavedLocation> => {
      const clean = sanitizeLocationInput(payload);
      const id = crypto.randomUUID();
      const now = Date.now();

      if (uid) {
        const docPath = `locations/${id}`;
        try {
          await setDoc(doc(db, 'locations', id), {
            ownerId: uid,
            title: clean.title,
            address: clean.address,
            notes: clean.notes,
            tags: clean.tags,
            lat: clean.lat,
            lng: clean.lng,
            accuracy: clean.accuracy,
            isPinned: Boolean(payload.isPinned ?? true),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (error) {
          handleFirestoreError(error, OperationType.CREATE, docPath);
        }
      }

      const newLoc: SavedLocation = {
        id,
        ownerId: uid ?? 'local',
        title: clean.title,
        address: clean.address,
        notes: clean.notes,
        tags: clean.tags,
        lat: clean.lat,
        lng: clean.lng,
        accuracy: clean.accuracy,
        isPinned: Boolean(payload.isPinned ?? true),
        createdAt: now,
        updatedAt: now,
      };

      if (!uid) {
        setLocations((prev) => {
          const updated = [newLoc, ...prev];
          writeLocalLocations(updated);
          return updated;
        });
      }

      return newLoc;
    },
    [uid]
  );

  const updateLocation = useCallback(
    async (id: string, updates: UpdateLocationPayload) => {
      const current = locations.find((item) => item.id === id);
      if (!current) return;

      const merged = sanitizeLocationInput({
        title: updates.title ?? current.title,
        address: updates.address ?? current.address,
        notes: updates.notes ?? current.notes,
        tags: updates.tags ?? current.tags,
        lat: current.lat,
        lng: current.lng,
        accuracy: current.accuracy,
      });

      const nextPinned = updates.isPinned !== undefined ? updates.isPinned : current.isPinned;

      if (uid) {
        const docPath = `locations/${id}`;
        try {
          await updateDoc(doc(db, 'locations', id), {
            title: merged.title,
            address: merged.address,
            notes: merged.notes,
            tags: merged.tags,
            isPinned: nextPinned,
            updatedAt: serverTimestamp(),
          });
        } catch (error) {
          handleFirestoreError(error, OperationType.UPDATE, docPath);
        }
      } else {
        setLocations((prev) => {
          const updated = prev.map((item) =>
            item.id === id
              ? {
                  ...item,
                  title: merged.title,
                  address: merged.address,
                  notes: merged.notes,
                  tags: merged.tags,
                  isPinned: nextPinned,
                  updatedAt: Date.now(),
                }
              : item
          );
          writeLocalLocations(updated);
          return updated;
        });
      }
    },
    [locations, uid]
  );

  const togglePinLocation = useCallback(
    async (id: string) => {
      const current = locations.find((item) => item.id === id);
      if (!current) return;
      const nextPinned = !current.isPinned;

      if (uid) {
        const docPath = `locations/${id}`;
        try {
          await updateDoc(doc(db, 'locations', id), {
            isPinned: nextPinned,
            updatedAt: serverTimestamp(),
          });
        } catch (error) {
          handleFirestoreError(error, OperationType.UPDATE, docPath);
        }
      } else {
        setLocations((prev) => {
          const updated = prev.map((item) =>
            item.id === id ? { ...item, isPinned: nextPinned, updatedAt: Date.now() } : item
          );
          writeLocalLocations(updated);
          return updated;
        });
      }
    },
    [locations, uid]
  );

  const deleteLocation = useCallback(
    async (id: string) => {
      if (uid) {
        const docPath = `locations/${id}`;
        try {
          await deleteDoc(doc(db, 'locations', id));
        } catch (error) {
          handleFirestoreError(error, OperationType.DELETE, docPath);
        }
      } else {
        setLocations((prev) => {
          const updated = prev.filter((item) => item.id !== id);
          writeLocalLocations(updated);
          return updated;
        });
      }
    },
    [uid]
  );

  const allTags = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const loc of locations) {
      for (const tag of loc.tags) {
        counts[tag] = (counts[tag] || 0) + 1;
      }
    }
    return Object.entries(counts)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([tag, count]) => ({ tag, count }));
  }, [locations]);

  return {
    user,
    authReady,
    authLoading,
    authError,
    locations,
    allTags,
    isLoading,
    signInWithGoogle,
    signOutUser,
    createLocation,
    updateLocation,
    togglePinLocation,
    deleteLocation,
  };
}
