// On-device storage: writes waiting to be sent, and the last data that was loaded.

export interface Operation {
  id: string
  userId: string
  branchId: string
  name: 'record_sale' | 'record_money' | 'save_customer' | 'save_product' | 'adjust_stock' | 'transfer_stock' | 'save_supplier' | 'record_purchase'
  payload: Record<string, unknown>
  createdAt: string
  /** Set when the server refused it. It is kept until someone retries or discards it. */
  error?: string
}

let connection: Promise<IDBDatabase> | null = null

function database() {
  connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('marlontech-quick-pos', 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore('operations', { keyPath: 'id' })
      request.result.createObjectStore('cache')
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  return connection
}

async function run<T>(store: string, mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>) {
  const db = await database()
  return new Promise<T>((resolve, reject) => {
    const transaction = db.transaction(store, mode)
    const request = action(transaction.objectStore(store))
    transaction.oncomplete = () => resolve(request.result)
    transaction.onerror = transaction.onabort = () => reject(transaction.error)
  })
}

const changed = () => window.dispatchEvent(new Event('pos:queue'))

export async function saveOperation(operation: Operation) {
  await run('operations', 'readwrite', (s) => s.put(operation))
  changed()
}

export async function removeOperation(id: string) {
  await run('operations', 'readwrite', (s) => s.delete(id))
  changed()
}

/** Oldest first. Only this person's: a shared till must not send one cashier's work as another's. */
export async function operationsOf(userId: string) {
  const all = await run<Operation[]>('operations', 'readonly', (s) => s.getAll())
  return all.filter((o) => o.userId === userId).sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}

export const readCache = <T>(key: string) => run<T | undefined>('cache', 'readonly', (s) => s.get(key)).catch(() => undefined)
export const writeCache = (key: string, value: unknown) =>
  run('cache', 'readwrite', (s) => s.put(value, key)).then(() => {}, (e) => console.error('Could not save offline data', e))

/** The name of one person's copy of one shop. */
export const shopCache = (userId: string, branchId: string) => `shop:${userId}:${branchId}`
