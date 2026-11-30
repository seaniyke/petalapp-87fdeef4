export function trustedOrigin(raw) {
  const url = new URL(raw);
  if (url.protocol !== 'https:' || url.username || url.password || url.port ||
      !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(url.hostname) ||
      /(?:^|\.)(localhost|local|internal|test|invalid)$/.test(url.hostname) ||
      /^\d+(\.\d+){3}$/.test(url.hostname)) throw new Error('A public HTTPS origin is required');
  return url.origin;
}

export function validateConfig(input) {
  if (!/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2,}$/.test(input.appId ?? '')) throw new Error('Invalid app identifier');
  if (typeof input.appName !== 'string' || !input.appName.trim() || input.appName.length > 60) throw new Error('Invalid app name');
  if (!/^#[0-9a-f]{6}$/i.test(input.backgroundColor ?? '')) throw new Error('Invalid background colour');
  for (const feature of ['microphone', 'camera', 'push', 'biometrics', 'preventScreenshots']) {
    if (input[feature] !== undefined && typeof input[feature] !== 'boolean') throw new Error(`${feature} must be a boolean`);
  }
  const origin = trustedOrigin(input.webUrl);
  const microphoneOrigins = (input.microphoneOrigins ?? []).map(trustedOrigin);
  for (const raw of input.microphoneOrigins ?? []) {
    if (new URL(raw).origin !== raw) throw new Error('Microphone trust entries must be exact origins');
  }
  if (input.microphone && (!microphoneOrigins.length || !microphoneOrigins.includes(origin))) throw new Error('Approve the app origin for microphone capture');
  if (input.appsFlyer) {
    if (typeof input.appsFlyer !== 'object' || typeof input.appsFlyer.devKey !== 'string' || !/^[a-zA-Z0-9_-]{8,128}$/.test(input.appsFlyer.devKey)) throw new Error('AppsFlyer requires a valid SDK dev key');
    if (input.appsFlyer.appleAppId !== undefined && !/^\d{5,20}$/.test(input.appsFlyer.appleAppId)) throw new Error('AppsFlyer Apple app ID must be the numeric App Store ID');
  }
  if (input.permissionDescriptions !== undefined && (typeof input.permissionDescriptions !== 'object' || input.permissionDescriptions === null)) throw new Error('Invalid permission descriptions');
  for (const value of Object.values(input.permissionDescriptions ?? {})) {
    if (typeof value !== 'string' || !value.trim() || value.length > 250) throw new Error('Permission purposes must be nonempty text, up to 250 characters');
  }
  // Only public native settings enter the binary. Never spread unknown credential fields.
  const keys = ['appId','appName','backgroundColor','biometrics','microphone','camera','push','preventScreenshots'];
  const clean = Object.fromEntries(keys.filter(key => input[key] !== undefined).map(key => [key,input[key]]));
  if (input.appsFlyer) clean.appsFlyer = {devKey:input.appsFlyer.devKey,...(input.appsFlyer.appleAppId ? {appleAppId:input.appsFlyer.appleAppId} : {})};
  const purposes = ['NSMicrophoneUsageDescription','NSCameraUsageDescription','NSPhotoLibraryUsageDescription','NSFaceIDUsageDescription'];
  if (input.permissionDescriptions) clean.permissionDescriptions = Object.fromEntries(purposes.filter(key=>input.permissionDescriptions[key]!==undefined).map(key=>[key,input.permissionDescriptions[key]]));
  return { ...clean, webUrl: new URL(input.webUrl).href, origin, microphoneOrigins };
}

export function audioResources(config, requestOrigin, topOrigin, requested, osGranted) {
  if (!config.microphone || !osGranted || !config.microphoneOrigins.includes(requestOrigin) || topOrigin !== config.origin) return [];
  return requested.includes('android.webkit.resource.AUDIO_CAPTURE') ? ['android.webkit.resource.AUDIO_CAPTURE'] : [];
}