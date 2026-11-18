// Tiny stale-while-revalidate cache. Keys are API paths ("recipes", "recipes/3", "shopping").
// Cached data renders instantly; every mount revalidates (a cheap 304 thanks to ETags).
import { useEffect, useSyncExternalStore } from 'react';
import { api } from './api';

const EMPTY = Object.freeze({ data: undefined, error: null });
const cache = new Map();
const inflight = new Map();
const listeners = new Set();

const emit = () => listeners.forEach((l) => l());
const subscribe = (l) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const entry = (key) => cache.get(key) || EMPTY;

function put(key, value) {
  cache.set(key, value);
  emit();
}

export function load(key) {
  if (inflight.has(key)) return inflight.get(key);
  const p = api
    .get(key)
    .then((data) => put(key, { data, error: null }))
    .catch((error) => put(key, { data: entry(key).data, error }))
    .finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

export function useData(key) {
  const snap = useSyncExternalStore(subscribe, () => (key ? entry(key) : EMPTY));
  useEffect(() => {
    if (key) load(key);
  }, [key]);
  return { data: snap.data, error: snap.error, loading: !!key && snap.data === undefined && !snap.error };
}

/** Change cached data in place (optimistic updates). No-op when nothing is cached yet. */
export function setData(key, update) {
  const e = entry(key);
  if (e.data !== undefined) put(key, { data: update(e.data), error: null });
}

export function setWhere(match, update) {
  for (const key of [...cache.keys()]) if (match(key)) setData(key, update);
}

/** Re-fetch every cached key that matches; stale data stays visible meanwhile. */
export function refresh(match) {
  return Promise.all([...cache.keys()].filter(match).map(load));
}

export function forget(key) {
  cache.delete(key);
  emit();
}

export function resetCache() {
  cache.clear();
  inflight.clear();
  emit();
}
