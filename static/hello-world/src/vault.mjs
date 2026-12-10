// IndexedDB holds only AES-GCM ciphertext. The passphrase-derived key lives in
// this Frame's memory and is discarded when the page closes. It is never sent
// to Forge, written to storage, or included in a PSI message.
const DB = 'private-match-local-vault-v1';
const encoder = new TextEncoder();
const decoder = new TextDecoder();
let unlocked = null;

function database() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('entries');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}
async function item(key, value) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('entries', value === undefined ? 'readonly' : 'readwrite');
    const request = value === undefined ? transaction.objectStore('entries').get(key)
      : transaction.objectStore('entries').put(value, key);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    transaction.oncomplete = () => db.close();
  });
}
const random = (length) => crypto.getRandomValues(new Uint8Array(length));
const keyName = (accountId, datasetId, version) => `snapshot:${accountId}:${datasetId}:${version}`;

async function derive(passphrase, salt) {
  const material = await crypto.subtle.importKey('raw', encoder.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 250_000, hash: 'SHA-256' },
    material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
async function seal(key, bytes) {
  const iv = random(12);
  return { iv, ciphertext: new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes)) };
}
async function open(key, sealed) {
  return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: sealed.iv }, key, sealed.ciphertext));
}
function keyFor(accountId) {
  if (!unlocked || unlocked.accountId !== accountId) throw new Error('Unlock this account’s local vault first.');
  return unlocked.key;
}

export async function unlockVault(accountId, passphrase) {
  if (!accountId || typeof passphrase !== 'string' || passphrase.length < 12) {
    throw new Error('Use a vault passphrase of at least 12 characters.');
  }
  let settings = await item(`settings:${accountId}`);
  if (!settings) {
    const salt = random(16);
    const key = await derive(passphrase, salt);
    const check = await seal(key, encoder.encode(`PrivateMatchVault:${accountId}`));
    settings = { salt, check };
    await item(`settings:${accountId}`, settings);
    unlocked = { accountId, key };
    return;
  }
  const key = await derive(passphrase, settings.salt);
  try {
    if (decoder.decode(await open(key, settings.check)) !== `PrivateMatchVault:${accountId}`) throw new Error('Invalid vault passphrase.');
  } catch { throw new Error('Invalid vault passphrase.'); }
  unlocked = { accountId, key };
}

export function vaultUnlocked(accountId) { return unlocked?.accountId === accountId; }

export async function hasSnapshot(accountId, datasetId, version) {
  // Availability is local metadata. The encrypted value is never decrypted
  // until this account unlocks its vault and starts a verification step.
  return Boolean(await item(keyName(accountId, datasetId, version)));
}

export async function saveSnapshot(accountId, datasetId, version, bytes, recovery) {
  const key = keyFor(accountId);
  if (!(bytes instanceof Uint8Array) || bytes.length > 10_000_000) throw new Error('Invalid local CSV bytes.');
  const metadata = encoder.encode(JSON.stringify(recovery));
  const plain = new Uint8Array(4 + metadata.length + bytes.length);
  new DataView(plain.buffer).setUint32(0, metadata.length);
  plain.set(metadata, 4); plain.set(bytes, 4 + metadata.length);
  const sealed = await seal(key, plain);
  await item(keyName(accountId, datasetId, version), sealed);
}

export async function readSnapshot(accountId, datasetId, version) {
  const key = keyFor(accountId);
  const sealed = await item(keyName(accountId, datasetId, version));
  if (!sealed) return null;
  const plain = await open(key, sealed);
  const length = new DataView(plain.buffer).getUint32(0);
  if (length < 1 || length > plain.length - 4) throw new Error('Local vault entry is damaged.');
  return { recovery: JSON.parse(decoder.decode(plain.slice(4, 4 + length))), bytes: plain.slice(4 + length) };
}

export async function saveSessionKey(accountId, sessionId, bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 16 || bytes.length > 256) throw new Error('Invalid PSI key.');
  await item(`psi-key:${accountId}:${sessionId}`, await seal(keyFor(accountId), bytes));
}

export async function readSessionKey(accountId, sessionId) {
  const sealed = await item(`psi-key:${accountId}:${sessionId}`);
  if (!sealed) throw new Error('The local PSI key is unavailable. Fail this attempt and restart.');
  return open(keyFor(accountId), sealed);
}

export async function deleteSessionKey(accountId, sessionId) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('entries', 'readwrite');
    const request = transaction.objectStore('entries').delete(`psi-key:${accountId}:${sessionId}`);
    request.onsuccess = () => resolve(); request.onerror = () => reject(request.error);
    transaction.oncomplete = () => db.close();
  });
}
