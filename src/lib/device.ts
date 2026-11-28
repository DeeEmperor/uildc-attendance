const DEVICE_ID_KEY = 'uidc_device_id'
const IDB_NAME = 'uidc_device_db'
const IDB_STORE = 'meta'
const IDB_KEY = 'device_id'

function generateFallbackUuid(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
    const rand = Math.floor(Math.random() * 16)
    const value = char === 'x' ? rand : (rand & 0x3) | 0x8
    return value.toString(16)
  })
}

export function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return generateFallbackUuid()
}

function readLocalStorageId(): string | null {
  try {
    const val = localStorage.getItem(DEVICE_ID_KEY)
    return val && val.trim().length > 0 ? val.trim() : null
  } catch {
    return null
  }
}

function writeLocalStorageId(id: string): void {
  try {
    localStorage.setItem(DEVICE_ID_KEY, id)
  } catch {
    // Ignore storage quota / private mode errors
  }
}

function readCookieId(): string | null {
  if (typeof document === 'undefined') return null
  try {
    const match = document.cookie
      .split('; ')
      .find((part) => part.startsWith(`${DEVICE_ID_KEY}=`))
    if (!match) return null
    const val = decodeURIComponent(match.slice(DEVICE_ID_KEY.length + 1)).trim()
    return val.length > 0 ? val : null
  } catch {
    return null
  }
}

function writeCookieId(id: string): void {
  if (typeof document === 'undefined') return
  try {
    const secure =
      typeof window !== 'undefined' && window.location.protocol === 'https:'
        ? '; Secure'
        : ''
    document.cookie = `${DEVICE_ID_KEY}=${encodeURIComponent(id)}; Max-Age=31536000; Path=/; SameSite=Lax${secure}`
  } catch {
    // Ignore cookie errors
  }
}

function openIdb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null)
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(IDB_NAME, 1)
      request.onupgradeneeded = () => {
        const db = request.result
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE)
        }
      }
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
}

async function readIdbId(): Promise<string | null> {
  const db = await openIdb()
  if (!db) return null
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly')
      const req = tx.objectStore(IDB_STORE).get(IDB_KEY)
      req.onsuccess = () => {
        const val = typeof req.result === 'string' ? req.result.trim() : ''
        db.close()
        resolve(val.length > 0 ? val : null)
      }
      req.onerror = () => {
        db.close()
        resolve(null)
      }
    } catch {
      db.close()
      resolve(null)
    }
  })
}

async function writeIdbId(id: string): Promise<void> {
  const db = await openIdb()
  if (!db) return
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite')
      tx.objectStore(IDB_STORE).put(id, IDB_KEY)
      tx.oncomplete = () => {
        db.close()
        resolve()
      }
      tx.onerror = () => {
        db.close()
        resolve()
      }
    } catch {
      db.close()
      resolve()
    }
  })
}

/**
 * Mirrors uidc_device_id across localStorage, Cookie, and IndexedDB.
 * If any one store survives a partial cache clear, the original device_id
 * is restored back into all three stores.
 */
export async function getPersistentDeviceId(): Promise<string> {
  const lsId = readLocalStorageId()
  const cookieId = readCookieId()
  const idbId = await readIdbId()

  const resolved = lsId || cookieId || idbId || generateUuid()

  if (lsId !== resolved) writeLocalStorageId(resolved)
  if (cookieId !== resolved) writeCookieId(resolved)
  if (idbId !== resolved) await writeIdbId(resolved)

  return resolved
}

export function getOrCreateDeviceId(): string {
  const existing = readLocalStorageId() || readCookieId()
  const resolved = existing || generateUuid()
  writeLocalStorageId(resolved)
  writeCookieId(resolved)
  void writeIdbId(resolved)
  return resolved
}
