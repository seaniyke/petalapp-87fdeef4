"""Install the owned runtime only for wrapper sources; retain existing native delegates."""
import json, os, re, shutil, subprocess, plistlib
import xml.etree.ElementTree as ET
from pathlib import Path
cfg = json.loads(Path('capacitor.config.json').read_text())
extra = json.loads(Path('petal.native.json').read_text())
from urllib.parse import urlsplit
url = urlsplit(cfg['server']['url'])
config = {'origin': url.scheme + '://' + url.netloc.lower(), 'features': extra.get('features', []), 'backgroundColor': cfg.get('backgroundColor', '#FFFFFF'), 'statusBarTheme': extra.get('statusBarTheme', 'auto'), 'linkHosts': extra.get('linkHosts', []), 'linkSchemes': extra.get('linkSchemes', []), 'allowedHosts': cfg.get('server', {}).get('allowNavigation', []), 'appName': cfg.get('appName', ''), 'startURL': cfg['server']['url'], 'pushConfigured': 'push' in extra.get('features', []) and (os.environ['PETAL_PLATFORM'] == 'ios' or Path('google-services.json').exists())}
platform = os.environ['PETAL_PLATFORM']
if 'purchases' in config['features']:
    purchase = extra.get('purchases', {})
    test_store = purchase.get('mode') == 'test_store'
    if test_store and (platform != 'android' or extra.get('delivery') != 'preview' or extra.get('watermark') is not True or os.environ.get('DEV54_PURCHASE_TEST_ALLOWED') != '1'):
        raise SystemExit('Test Store purchases are restricted to the Android preview workflow')
    key = purchase.get('testApiKey' if test_store else ('iosApiKey' if platform == 'ios' else 'androidApiKey'), '')
    prefix = 'test_' if test_store else ('appl_' if platform == 'ios' else 'goog_')
    if not re.fullmatch(prefix + r'[A-Za-z0-9]{8,200}', key):
        raise SystemExit('Purchases requires a public RevenueCat SDK key for this platform')
    config['purchases'] = {'apiKey': key, **({'mode': 'test_store'} if test_store else {})}
if platform == 'android':
    activity = next(Path('android/app/src/main/java').rglob('MainActivity.java'))
    package = re.search(r'package\s+([\w.]+);', activity.read_text()).group(1)
    (activity.parent / 'Dev54Runtime.java').write_text(Path('native/Dev54Runtime.java').read_text().replace('__PACKAGE__', package))
    source = activity.read_text()
    if 'registerPlugin(Dev54Runtime.class)' not in source:
        source = source.replace('super.onCreate(savedInstanceState);', 'registerPlugin(Dev54Runtime.class);\n        super.onCreate(savedInstanceState);', 1)
        if 'registerPlugin(Dev54Runtime.class)' not in source:
            hook = '\n    @Override public void onCreate(android.os.Bundle savedInstanceState) {\n        registerPlugin(Dev54Runtime.class);\n        super.onCreate(savedInstanceState);\n    }\n'
            source, count = re.subn(r'(class\s+MainActivity\s+extends\s+BridgeActivity\s*\{)', lambda m: m.group(1) + hook, source, count=1)
            if count != 1: raise SystemExit('Could not register Dev54 runtime')
        activity.write_text(source)
    assets = Path('android/app/src/main/assets')
    assets.mkdir(parents=True, exist_ok=True)
    (assets / 'dev54-config.json').write_text(json.dumps(config))
    shutil.copy('native/dev54-bridge.js', assets / 'dev54-bridge.js')
    gradle = Path('android/app/build.gradle')
    gradle.write_text(gradle.read_text() + '\ndependencies { implementation "androidx.webkit:webkit:1.14.0"; implementation "androidx.biometric:biometric:1.1.0"; implementation "androidx.browser:browser:1.8.0"; implementation "com.google.android.play:review:2.0.2" }\n')
    manifest = Path('android/app/src/main/AndroidManifest.xml')
    if manifest.exists():
        tree = ET.parse(manifest); root = tree.getroot(); ns = '{http://schemas.android.com/apk/res/android}'
        ET.register_namespace('android', ns[1:-1])
        if not any(n.get(ns + 'name') == 'android.permission.ACCESS_NETWORK_STATE' for n in root.findall('uses-permission')):
            ET.SubElement(root, 'uses-permission', {ns + 'name': 'android.permission.ACCESS_NETWORK_STATE'})
        app = root.find('application')
        if app is None: raise SystemExit('Android application declaration missing')
        authority = cfg['appId'] + '.dev54.files'
        if not any(n.get(ns + 'authorities') == authority for n in app.findall('provider')):
            provider = ET.SubElement(app, 'provider', {ns + 'name': 'androidx.core.content.FileProvider', ns + 'authorities': authority, ns + 'exported': 'false', ns + 'grantUriPermissions': 'true'})
            ET.SubElement(provider, 'meta-data', {ns + 'name': 'android.support.FILE_PROVIDER_PATHS', ns + 'resource': '@xml/dev54_file_paths'})
        tree.write(manifest, encoding='utf-8', xml_declaration=True)
    res = Path('android/app/src/main/res')
    (res / 'xml').mkdir(parents=True, exist_ok=True)
    (res / 'xml/dev54_file_paths.xml').write_text('<paths><cache-path name="exports" path="dev54-exports/"/></paths>')
    (res / 'drawable').mkdir(exist_ok=True)
    (res / 'drawable/dev54_splash.xml').write_text('<layer-list xmlns:android="http://schemas.android.com/apk/res/android"><item android:drawable="@color/petal_launch_bg"/><item><bitmap android:gravity="center" android:src="@mipmap/ic_launcher"/></item></layer-list>')
    styles = res / 'values/styles.xml'
    source = styles.read_text().replace('<item name="android:background">@color/petal_launch_bg</item>', '<item name="android:background">@drawable/dev54_splash</item>')
    source = source.replace('<item name="windowSplashScreenBackground">@color/petal_launch_bg</item>', '<item name="windowSplashScreenBackground">@color/petal_launch_bg</item><item name="windowSplashScreenAnimatedIcon">@mipmap/ic_launcher</item>')
    styles.write_text(source)
    # The shared app-settings step creates this when a color was supplied; wrapper defaults are explicit here too.
    (res / 'values/petal_launch.xml').write_text('<resources><color name="petal_launch_bg">' + config['backgroundColor'] + '</color></resources>')
else:
    app = Path('ios/App/App')
    shutil.copy('native/Dev54ViewController.swift', app / 'Dev54ViewController.swift')
    shutil.copy('native/Dev54Navigation.swift', app / 'Dev54Navigation.swift')
    shutil.copy('native/dev54-bridge.js', app / 'dev54-bridge.js')
    (app / 'dev54-config.json').write_text(json.dumps(config))
    storyboard = app / 'Base.lproj/Main.storyboard'
    tree = ET.parse(storyboard)
    controllers = [node for node in tree.iter('viewController') if node.get('customClass') in ('CAPBridgeViewController', 'Dev54ViewController')]
    if len(controllers) != 1: raise SystemExit('Could not configure Dev54 view controller')
    controllers[0].set('customClass', 'Dev54ViewController')
    controllers[0].set('customModule', 'App')
    controllers[0].set('customModuleProvider', 'target')
    tree.write(storyboard, encoding='utf-8', xml_declaration=True)
    ruby = """require 'xcodeproj'
pr = Xcodeproj::Project.open('ios/App/App.xcodeproj'); t = pr.targets.find { |x| x.name == 'App' }; g = pr.main_group['App']
['Dev54ViewController.swift','Dev54Navigation.swift','dev54-bridge.js','dev54-config.json'].each do |name|
  ref = g.files.find { |f| f.path == name } || g.new_reference(name)
  phase = name.end_with?('.swift') ? t.source_build_phase : t.resources_build_phase
  phase.add_file_reference(ref) unless phase.files_references.include?(ref)
end
pr.save
"""
    subprocess.run(['ruby', '-e', ruby], check=True)
    plist = app / 'Info.plist'
    info = plistlib.loads(plist.read_bytes()); info['UIViewControllerBasedStatusBarAppearance'] = True
    plist.write_bytes(plistlib.dumps(info))
    # LaunchScreen uses the same background and centered icon; no website DOM overlay.
    color = config['backgroundColor'].lstrip('#')
    rgb = [str(int(color[n:n+2], 16) / 255) for n in (0, 2, 4)]
    splash = app / 'Base.lproj/LaunchScreen.storyboard'
    if splash.exists():
        text = splash.read_text()
        text = re.sub(r'<color key="backgroundColor"[^>]*/>', '<color key="backgroundColor" red="'+rgb[0]+'" green="'+rgb[1]+'" blue="'+rgb[2]+'" alpha="1" colorSpace="custom" customColorSpace="sRGB"/>', text)
        splash.write_text(text)
    icons = list((app / 'Assets.xcassets/AppIcon.appiconset').glob('*.png'))
    splash_images = app / 'Assets.xcassets/Splash.imageset'
    if icons and splash_images.exists():
        for image in splash_images.glob('*.png'):
            subprocess.run(['sips', '-z', '256', '256', str(icons[0]), '--out', str(image)], check=True, capture_output=True)
print('Dev54 native runtime installed:', platform)
