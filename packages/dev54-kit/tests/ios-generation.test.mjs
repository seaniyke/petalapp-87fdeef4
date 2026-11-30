import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const kit = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('iOS generated project includes selected privacy permissions, native resources and push entitlement', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dev54-ios-'));
  try {
    for (const name of ['lib','shell','scripts']) fs.cpSync(path.join(kit,name),path.join(dir,name),{ recursive: true });
    fs.writeFileSync(path.join(dir,'package.json'),'{"type":"module"}');
    const config = { appId:'dev.dev54.example', appName:'Example', webUrl:'https://example.com', backgroundColor:'#006B68',
      microphone:true, microphoneOrigins:['https://example.com'], camera:true, push:true, biometrics:true,
      appsFlyer:{ devKey:'test-only-key', appleAppId:'123456789' } };
    const env = { ...process.env, DEV54_CONFIG_JSON:JSON.stringify(config), DEV54_DRY_RUN:'true' };
    execFileSync(process.execPath,['scripts/prepare.mjs','ios'],{cwd:dir,env});
    const app = path.join(dir,'build-shell/ios/App/App');
    fs.mkdirSync(path.join(app,'Base.lproj'),{recursive:true});
    fs.writeFileSync(path.join(app,'Base.lproj/Main.storyboard'),'<viewController customClass="CAPBridgeViewController" customModule="Capacitor"/>');
    fs.writeFileSync(path.join(app,'AppDelegate.swift'),'import Capacitor\nclass AppDelegate {\n// Override point for customization after application launch.\n}\n');
    fs.writeFileSync(path.join(dir,'build-shell/ios/App/Podfile'),"target 'App' do\nend\n");
    execFileSync('python3',['-c',"import plistlib; plistlib.dump({},open('build-shell/ios/App/App/Info.plist','wb'))"],{cwd:dir});
    execFileSync('python3',['scripts/ios-settings.py'],{cwd:dir,env});
    const report = JSON.parse(execFileSync('python3',['-c',
      "import plistlib,json; a='build-shell/ios/App/App/'; print(json.dumps({'permissions':list(plistlib.load(open(a+'Info.plist','rb')).keys()),'entitlements':plistlib.load(open(a+'Dev54.entitlements','rb')),'privacy':plistlib.load(open(a+'PrivacyInfo.xcprivacy','rb'))}))"],{cwd:dir,encoding:'utf8'}));
    for (const key of ['NSMicrophoneUsageDescription','NSCameraUsageDescription','NSPhotoLibraryUsageDescription','NSFaceIDUsageDescription']) {
      assert.equal(report.permissions.includes(key),true, key);
    }
    assert.equal(report.entitlements['aps-environment'],'production');
    assert.equal(report.privacy.NSPrivacyTracking,false);
    assert.equal(fs.existsSync(path.join(app,'Dev54ViewController.swift')),true);
    assert.equal(fs.existsSync(path.join(app,'dev54-native.js')),true);
    assert.match(fs.readFileSync(path.join(dir,'build-shell/ios/App/Podfile'),'utf8'),/^\$AppsFlyerStrictMode = true/);
  } finally { fs.rmSync(dir,{recursive:true,force:true}); }
});