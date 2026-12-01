/** Owned native sources travel in the signed wrapper-source response, never arbitrary caller scripts. */
import bridge from './mobile-runtime/dev54-bridge.js?raw';
import android from './mobile-runtime/Dev54Runtime.java?raw';
import navigation from './mobile-runtime/Dev54Navigation.swift?raw';
import ios from './mobile-runtime/Dev54ViewController.swift?raw';
import install from './mobile-runtime/dev54-install.py?raw';
import signing from './mobile-runtime/dev54-signing.py?raw';
export function wrapperRuntimeFiles() {
  return [
    { path: 'native/dev54-bridge.js', content: bridge },
    { path: 'native/Dev54Runtime.java', content: android },
    { path: 'native/Dev54ViewController.swift', content: ios },
    { path: 'native/Dev54Navigation.swift', content: navigation },
    { path: 'native/dev54-install.py', content: install },
    { path: 'native/dev54-signing.py', content: signing },
  ];
}
export interface AndroidSigningEvidence {
  android: { certificateSha256Fingerprint: string; certificateKind: 'upload' | 'installed-apk'; bundleId: string };
}
export function parseSigningEvidence(value: unknown): AndroidSigningEvidence | null {
  if (!value || typeof value !== 'object' || !('android' in value)) return null;
  const android = value.android;
  if (!android || typeof android !== 'object') return null;
  if (!('certificateSha256Fingerprint' in android) || typeof android.certificateSha256Fingerprint !== 'string' || !/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(android.certificateSha256Fingerprint)) return null;
  if (!('certificateKind' in android) || (android.certificateKind !== 'upload' && android.certificateKind !== 'installed-apk')) return null;
  if (!('bundleId' in android) || typeof android.bundleId !== 'string' || !/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){1,}$/i.test(android.bundleId)) return null;
  return { android: { certificateSha256Fingerprint: android.certificateSha256Fingerprint, certificateKind: android.certificateKind, bundleId: android.bundleId } };
}
