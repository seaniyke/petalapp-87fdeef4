function encode(bytes) { return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
function decode(s) { return Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - s.length % 4) % 4)), c => c.charCodeAt(0)); }
async function key(master, appId) {
  const bytes = decode(master);
  if (bytes.length !== 32 || !appId) throw new Error('A 32-byte master key and app identity are required');
  const root = await crypto.subtle.importKey('raw', bytes, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new TextEncoder().encode('dev54.credentials.v1'), info: new TextEncoder().encode(appId) }, root, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
export async function seal(master, appId, kind, plaintext) {
  if (!kind || typeof plaintext !== 'string') throw new Error('Credential type and text are required');
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(`${appId}:${kind}`) }, await key(master, appId), new TextEncoder().encode(plaintext));
  return `v1.${encode(iv)}.${encode(new Uint8Array(data))}`;
}
export async function open(master, appId, kind, ciphertext) {
  const parts = ciphertext.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') throw new Error('Invalid credential envelope');
  const iv = decode(parts[1]);
  if (iv.length !== 12) throw new Error('Invalid nonce');
  const data = await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(`${appId}:${kind}`) }, await key(master, appId), decode(parts[2]));
  return new TextDecoder().decode(data);
}