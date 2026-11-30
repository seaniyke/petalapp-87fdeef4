// SDK calls are exposed only by the exact-origin, main-frame injected entrypoint.
export function createIntegrations(config, plugins, emit = () => {}) {
  let pushReady;
  let attributionReady = false;
  let attributionConsent = false;
  let sessionListener;
  let startingSession;
  let readyResolve;
  let readyReject;
  let attributionTail = Promise.resolve();
  const enabled = (feature, plugin) => {
    if (!config[feature] || !plugin) throw new Error(`${feature} is not enabled in this app`);
    return plugin;
  };
  async function listenPush() {
    const push = enabled('push', plugins.PushNotifications);
    if (!pushReady) pushReady = (async () => {
      for (const [native, event] of [
        ['registration', 'push-registration'], ['registrationError', 'push-error'],
        ['pushNotificationReceived', 'push-received'], ['pushNotificationActionPerformed', 'push-action'],
      ]) await push.addListener(native, value => emit(event, value));
    })().catch(error => { pushReady = undefined; throw error; });
    return pushReady;
  }
  async function setAttributionConsent(consent) {
    const sdk = enabled('appsFlyer', plugins.AppsFlyer);
    if (typeof consent?.dataUsage !== 'boolean' || typeof consent?.subjectToGDPR !== 'boolean') {
      throw new Error('Explicit data-use and GDPR consent choices are required');
    }
    // No IDFA/advertising identifiers or ad-personalisation in this integration.
    if (!consent.dataUsage) {
      attributionConsent = false;
      attributionReady = false;
      await sdk.stop({ shouldStop: true });
      return { enabled: false };
    }
    await sdk.setDisableAdvertisingIdentifiers({ disable: true });
    if (config.platform === 'ios') {
      await sdk.setDisableIDFVCollection({ disable: true });
      await sdk.setDisableAppleAdsAttribution({ disable: true });
    }
    await sdk.setConsentData({ isUserSubjectToGDPR: consent.subjectToGDPR,
      hasConsentForDataUsage: true, hasConsentForAdsPersonalization: false, hasConsentForAdStorage: false });
    const startSession = () => {
      if (!attributionConsent) return;
      if (!startingSession) startingSession = sdk.start().then(() => {
        if (attributionConsent) { attributionReady = true; readyResolve?.(); }
        else return sdk.stop({ shouldStop: true });
      }).catch(error => { readyReject?.(error); emit('attribution-error', { message: 'Attribution startup failed' }); })
        .finally(() => { startingSession = undefined; });
    };
    // SDK 7 requires session-ready startup, not the old initSDK/startSDK sequence.
    if (!sessionListener) sessionListener = sdk.registerSessionReadyListener(startSession).catch(error => { sessionListener = undefined; throw error; });
    await sessionListener;
    attributionConsent = true;
    attributionReady = false;
    let timer;
    const sessionReady = new Promise((resolve,reject) => {
      readyResolve = resolve; readyReject = reject;
      timer = setTimeout(() => reject(new Error('Attribution session was not ready within 30 seconds')),30000);
    });
    // Prevent an unhandled rejection if init fails before awaiting sessionReady.
    sessionReady.catch(() => {});
    try {
      await sdk.stop({ shouldStop: false });
      await sdk.init({ devKey: config.appsFlyer.devKey, ...(config.appsFlyer.appleAppId ? { appId: config.appsFlyer.appleAppId } : {}) });
      if (!attributionReady && await sdk.isSessionReady()) startSession();
      await sessionReady;
      return { enabled: true };
    } catch (error) {
      attributionConsent = false; attributionReady = false;
      await sdk.stop({ shouldStop: true }).catch(() => {});
      throw error;
    } finally { clearTimeout(timer); readyResolve = undefined; readyReject = undefined; }
  }
  return {
    async takePhoto() {
      const camera = enabled('camera', plugins.Camera);
      const permission = await camera.requestPermissions({ permissions: ['camera'] });
      if (permission.camera !== 'granted') throw new Error('Camera permission was not granted');
      return camera.getPhoto({ source: 'CAMERA', resultType: 'uri', quality: 85, saveToGallery: false });
    },
    async choosePhoto() {
      return enabled('camera', plugins.Camera).getPhoto({ source: 'PHOTOS', resultType: 'uri', quality: 85, saveToGallery: false });
    },
    async requestPushPermission() {
      const push = enabled('push', plugins.PushNotifications);
      await listenPush();
      let status = await push.checkPermissions();
      if (status.receive === 'prompt' || status.receive === 'prompt-with-rationale') status = await push.requestPermissions();
      if (status.receive !== 'granted') return { granted: false };
      await push.register();
      // Token arrives through dev54:push-registration, not register()'s return value.
      return { granted: true };
    },
    async unregisterPush() { await enabled('push', plugins.PushNotifications).unregister(); },
    async getDeliveredNotifications() { return enabled('push', plugins.PushNotifications).getDeliveredNotifications(); },
    setAttributionConsent(consent) {
      // A revocation queues behind any startup so racing calls cannot restart after revocation.
      const pending = attributionTail.then(() => setAttributionConsent(consent));
      attributionTail = pending.catch(() => {});
      return pending;
    },
    async logAttributionEvent(eventName, eventValues = {}) {
      await attributionTail;
      const sdk = enabled('appsFlyer', plugins.AppsFlyer);
      if (!attributionReady) throw new Error('Attribution consent has not been granted');
      if (!/^[a-zA-Z][a-zA-Z0-9_]{0,99}$/.test(eventName)) throw new Error('Invalid event name');
      await sdk.logEvent({ eventName, eventValues });
    },
  };
}