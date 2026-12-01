"""Install the owned runtime only for wrapper sources; retain existing native delegates."""
import json, os, re, shutil, subprocess, plistlib
import xml.etree.ElementTree as ET
from pathlib import Path
cfg = json.loads(Path('capacitor.config.json').read_text())
extra = json.loads(Path('petal.native.json').read_text())
from urllib.parse import urlsplit
url = urlsplit(cfg['server']['url'])
config = {'origin': url.scheme + '://' + url.netloc.lower(), 'features': extra.get('features', []), 'backgroundColor': cfg.get('backgroundColor', '#FFFFFF'), 'statusBarTheme': extra.get('statusBarTheme', 'auto'), 'linkHosts': extra.get('linkHosts', []), 'linkSchemes': extra.get('linkSchemes', [])}
platform = os.environ['PETAL_PLATFORM']
if platform == 'android':
    activity = next(Path('android/app/src/main/java').rglob('MainActivity.java'))
    package = re.search(r'package\s+([\w.]+);', activity.read_text()).group(1)
    (activity.parent / 'Dev54Runtime.java').write_text(Path('native/Dev54Runtime.java').read_text().replace('__PACKAGE__', package))
    source = activity.read_text()
    if 'registerPlugin(Dev54Runtime.class)' not in source:
        source = source.replace('super.onCreate(savedInstanceState);', 'registerPlugin(Dev54Runtime.class);\n        super.onCreate(savedInstanceState);', 1)
        if 'registerPlugin(Dev54Runtime.class)' not in source: raise SystemExit('Could not register Dev54 runtime')
        activity.write_text(source)
    assets = Path('android/app/src/main/assets')
    assets.mkdir(parents=True, exist_ok=True)
    (assets / 'dev54-config.json').write_text(json.dumps(config))
    shutil.copy('native/dev54-bridge.js', assets / 'dev54-bridge.js')
    gradle = Path('android/app/build.gradle')
    gradle.write_text(gradle.read_text() + '\ndependencies { implementation "androidx.webkit:webkit:1.14.0"; implementation "androidx.biometric:biometric:1.1.0" }\n')
    res = Path('android/app/src/main/res')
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
['Dev54ViewController.swift','dev54-bridge.js','dev54-config.json'].each do |name|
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
