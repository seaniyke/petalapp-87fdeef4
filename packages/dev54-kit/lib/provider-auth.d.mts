export interface AppleCredentials { issuerId: string; keyId: string; privateKey: string }
export interface GoogleCredentials { client_email: string; private_key: string }
export function signedJwt(privateKey: string, header: Record<string, unknown>, claims: Record<string, unknown>, algorithm: 'ES256' | 'RS256'): Promise<string>;
export function appleToken(credentials: AppleCredentials, now?: number): Promise<string>;
export function googleToken(credentials: GoogleCredentials, scope: string, fetcher?: typeof fetch, now?: number): Promise<string>;