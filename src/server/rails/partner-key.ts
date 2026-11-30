/** Shape check only: authorization still requires the exact stored SHA-256 hash. */
export function validPartnerKey(key: string): boolean {
  return /^rk_(test|live)_[A-Za-z0-9]{40}$/.test(key)
    || /^[A-Za-z0-9]{48,128}$/.test(key);
}