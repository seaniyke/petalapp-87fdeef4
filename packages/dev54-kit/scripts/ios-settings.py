"""Runs on the macOS runner after cap add and before the final cap sync."""
import json, os, pathlib, plistlib, shutil, subprocess
root = pathlib.Path('build-shell')
cfg = json.loads((root / 'dev54.generated.json').read_text())
app = root / 'ios/App/App'
shutil.copyfile('shell/native/Dev54ViewController.swift', app / 'Dev54ViewController.swift')
for name in ['dev54.generated.json', 'native/dev54-native.js']:
    shutil.copyfile(root / name, app / pathlib.Path(name).name)
plist_path = app / 'Info.plist'
with plist_path.open('rb') as f: info = plistlib.load(f)
purposes = cfg.get('permissionDescriptions', {})
for feature, key, purpose in [
    ('microphone', 'NSMicrophoneUsageDescription', 'Uses the microphone for voice calls.'),
    ('camera', 'NSCameraUsageDescription', 'Uses the camera to take a photo you choose to share.'),
    ('camera', 'NSPhotoLibraryUsageDescription', 'Lets you choose a photo to share.'),
    ('biometrics', 'NSFaceIDUsageDescription', 'Uses Face ID to unlock this app on your phone.'),
]:
    if cfg.get(feature): info[key] = purposes.get(key, purpose)
info['ITSAppUsesNonExemptEncryption'] = False  # OS encryption/HTTPS; review if customers add other encryption.
with plist_path.open('wb') as f: plistlib.dump(info, f)
# Only declare our actual required-reason API use. Each SDK ships its own manifest.
privacy = {'NSPrivacyTracking': False, 'NSPrivacyTrackingDomains': [],
           'NSPrivacyAccessedAPITypes': [{'NSPrivacyAccessedAPIType': 'NSPrivacyAccessedAPICategoryUserDefaults',
                                       'NSPrivacyAccessedAPITypeReasons': ['CA92.1']}]}
with (app / 'PrivacyInfo.xcprivacy').open('wb') as f: plistlib.dump(privacy, f)
entitlements = {'aps-environment': 'production'} if cfg.get('push') else {}
with (app / 'Dev54.entitlements').open('wb') as f: plistlib.dump(entitlements, f)
storyboard = app / 'Base.lproj/Main.storyboard'
text = storyboard.read_text()
if 'customClass="CAPBridgeViewController"' not in text: raise SystemExit('Unknown iOS storyboard template')
text = text.replace('customClass="CAPBridgeViewController" customModule="Capacitor"',
                    'customClass="Dev54ViewController" customModule="App" customModuleProvider="target"')
storyboard.write_text(text)
delegate = app / 'AppDelegate.swift'
text = delegate.read_text()
if cfg.get('push') and 'didRegisterForRemoteNotificationsWithDeviceToken' not in text:
    index = text.rfind('}')
    text = text[:index] + '''
    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        NotificationCenter.default.post(name: .capacitorDidRegisterForRemoteNotifications, object: deviceToken)
    }
    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        NotificationCenter.default.post(name: .capacitorDidFailToRegisterForRemoteNotifications, object: error)
    }
''' + text[index:]
delegate.write_text(text)
if cfg.get('appsFlyer'):
    text = delegate.read_text().replace('import Capacitor', 'import Capacitor\nimport AppsflyerCapacitorPlugin')
    text = text.replace('// Override point for customization after application launch.',
                        'AppsFlyerAttribution.shared.handleLaunchOptions(launchOptions)')
    delegate.write_text(text)
    podfile = root / 'ios/App/Podfile'
    text = podfile.read_text()
    podfile.write_text('$AppsFlyerStrictMode = true\n' + text)
ruby = '''require 'xcodeproj'
pr = Xcodeproj::Project.open('build-shell/ios/App/App.xcodeproj')
t = pr.targets.find { |x| x.name == 'App' }; abort('Missing App target') unless t
g = pr.main_group['App']; abort('Missing App group') unless g
['Dev54ViewController.swift', 'dev54-native.js', 'dev54.generated.json', 'PrivacyInfo.xcprivacy'].each do |name|
  f = g.files.find { |x| x.path == name } || g.new_reference(name)
  phase = name.end_with?('.swift') ? t.source_build_phase : t.resources_build_phase
  phase.add_file_reference(f) unless phase.files_references.include?(f)
end
t.build_configurations.each do |bc|
  bc.build_settings['CODE_SIGN_ENTITLEMENTS'] = 'App/Dev54.entitlements'
end
pr.save
'''
if os.environ.get('DEV54_DRY_RUN') != 'true': subprocess.run(['ruby', '-e', ruby], check=True)
print('iOS native bridge, scoped capture, privacy, lock and selected capabilities prepared')