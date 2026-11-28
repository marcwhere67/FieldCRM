// Tiny dependency-free IndexedDB wrapper for the offline outbox.
//
// One database, one object store keyed by record id. Kept deliberately small:
// the outbox is the only writer, so we don't need a general ORM — just
// promise-wrapped get/put/getAll/delete over a single store.

export const DB_NAME = 'fieldcrm-offline'
export const DB_VERSION = 1
export const OUTBOX_STORE = 'outbox'

let dbPromise: Promise<IDBDatabase> | null = null

/** Opens (and lazily migrates) the database. Cached for the page lifetime. */
export function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not available in this environment'))
      return
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(OUTBOX_STORE)) {
        const store = db.createObjectStore(OUTBOX_STORE, { keyPath: 'id' })
        store.createIndex('by_createdAt', 'createdAt')
        store.createIndex('by_status', 'status')
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  return dbPromise
}

/** Runs one request inside a transaction and resolves with its result. */
function run<T>(
  store: string,
  mode: IDBTransactionMode,
  op: (s: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return openDb().then(
    db =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(store, mode)
        const request = op(tx.objectStore(store))
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      }),
  )
}

export function idbPut<T>(store: string, value: T): Promise<IDBValidKey> {
  return run(store, 'readwrite', s => s.put(value))
}

export function idbGet<T>(store: string, key: IDBValidKey): Promise<T | undefined> {
  return run<T | undefined>(store, 'readonly', s => s.get(key) as IDBRequest<T | undefined>)
}

export function idbGetAll<T>(store: string): Promise<T[]> {
  return run<T[]>(store, 'readonly', s => s.getAll() as IDBRequest<T[]>)
}

export function idbDelete(store: string, key: IDBValidKey): Promise<undefined> {
  return run(store, 'readwrite', s => s.delete(key))
}

export function idbClear(store: string): Promise<undefined> {
  return run(store, 'readwrite', s => s.clear())
}

/** Test hook: drop the cached connection so the next openDb() reopens fresh. */
export function __resetDbConnection(): void {
  dbPromise = null
}
