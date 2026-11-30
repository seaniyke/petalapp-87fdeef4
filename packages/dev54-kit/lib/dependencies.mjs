// Exact versions; the runner commits its generated lockfile with build evidence.
export const nativeDependencies = {
  '@capacitor/core': '8.6.3', '@capacitor/cli': '8.6.3',
  '@capacitor/android': '8.6.3', '@capacitor/ios': '8.6.3',
  '@capacitor/app': '8.1.2', '@capacitor/haptics': '8.0.2',
  '@capacitor/share': '8.0.3', '@capacitor/browser': '8.0.5',
  '@capacitor/preferences': '8.0.1', '@aparajita/capacitor-biometric-auth': '10.0.0',
  '@capacitor/camera': '8.2.7', '@capacitor/push-notifications': '8.1.3',
  'appsflyer-capacitor-plugin': '7.0.4', '@appsflyer-sdk/js-core-plugin': '7.1.0',
  esbuild: '0.28.2',
};
export function dependenciesFor(platform, config) {
  const names = ['@capacitor/core', '@capacitor/cli', `@capacitor/${platform}`, '@capacitor/app',
    '@capacitor/haptics', '@capacitor/share', '@capacitor/browser', '@capacitor/preferences',
    '@aparajita/capacitor-biometric-auth', 'esbuild'];
  if (config.camera) names.push('@capacitor/camera');
  if (config.push) names.push('@capacitor/push-notifications');
  if (config.appsFlyer) names.push('appsflyer-capacitor-plugin', '@appsflyer-sdk/js-core-plugin');
  return Object.fromEntries(names.map(name => [name, nativeDependencies[name]]));
}