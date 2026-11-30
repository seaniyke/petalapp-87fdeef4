import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { validateConfig } from '../lib/config.mjs';
import { dependenciesFor } from '../lib/dependencies.mjs';
const platform = process.argv[2];
if (!['android','ios'].includes(platform)) throw new Error('Choose android or ios');
const config = { ...validateConfig(JSON.parse(process.env['DEV54_CONFIG_JSON'] ?? fs.readFileSync('config.json', 'utf8'))), preview: process.env['DEV54_PREVIEW'] === 'true' };
if (platform === 'ios' && process.env['DEV54_BUNDLE_ID'] && process.env['DEV54_BUNDLE_ID'] !== config.appId) throw new Error('Apple bundle ID must match the app configuration');
if (platform === 'ios' && config.appsFlyer && !config.appsFlyer.appleAppId) throw new Error('AppsFlyer on iOS requires the numeric Apple app ID');
const output = path.resolve('build-shell');
fs.mkdirSync(path.join(output,'native'),{recursive:true});
fs.mkdirSync(path.join(output,'dist'),{recursive:true});
fs.writeFileSync(path.join(output,'dev54.generated.json'),JSON.stringify(config));
fs.writeFileSync(path.join(output,'package.json'),JSON.stringify({ name:'dev54-customer-shell',version:'1.0.0',private:true, dependencies: dependenciesFor(platform, config) }));
fs.writeFileSync(path.join(output,'dist/index.html'), '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>App</title></head><body>Connecting…</body></html>');
fs.writeFileSync(path.join(output,'capacitor.config.json'),JSON.stringify({appId:config.appId,appName:config.appName,webDir:'dist',server:{url:config.webUrl,androidScheme:'https',allowNavigation:[new URL(config.origin).hostname]},appendUserAgent:'Dev54Native',backgroundColor:config.backgroundColor,android:{allowMixedContent:false}}));
fs.copyFileSync('shell/native/bridge.js',path.join(output,'native/bridge.js'));
fs.copyFileSync('shell/native/integrations.mjs',path.join(output,'native/integrations.mjs'));
const imports = [
  "import { Capacitor, registerPlugin } from '@capacitor/core';",
  ...['App','Haptics','Share','Browser','Preferences'].map(name => `import { ${name} } from '@capacitor/${name.toLowerCase()}';`),
  "import { BiometricAuth } from '@aparajita/capacitor-biometric-auth';",
  "import { createIntegrations } from './integrations.mjs';",
  ...(config.camera ? ["import { Camera } from '@capacitor/camera';"] : []),
  ...(config.push ? ["import { PushNotifications } from '@capacitor/push-notifications';"] : []),
  ...(config.appsFlyer ? ["import { AppsFlyer } from 'appsflyer-capacitor-plugin';"] : []),
];
const plugins = ['App','Haptics','Share','Browser','Preferences','BiometricAuth',
  ...(config.camera ? ['Camera'] : []), ...(config.push ? ['PushNotifications'] : []), ...(config.appsFlyer ? ['AppsFlyer'] : [])];
const entry = `${imports.join('\n')}\nif (!window.__dev54Native && window.top === window.self && location.origin === ${JSON.stringify(config.origin)}) {\n` +
  `window.__DEV54_CONFIG__=${JSON.stringify({...config, platform})};\n` +
  `window.__DEV54_PLUGINS__={${plugins.join(',')}, Dev54Device:registerPlugin('Dev54Device')};\n` +
  `window.__DEV54_INTEGRATIONS__=createIntegrations(window.__DEV54_CONFIG__,window.__DEV54_PLUGINS__,(name,value)=>window.dispatchEvent(new CustomEvent('dev54:'+name,{detail:value})));\n` +
  fs.readFileSync('shell/native/bridge.js','utf8') + '\n}\n';
fs.writeFileSync(path.join(output,'native/sdk-entry.js'),entry);
fs.copyFileSync('shell/native/patch.cjs',path.join(output,'native/patch.cjs'));
if(process.env['DEV54_DRY_RUN'] === 'true') {
  // Dry-run source is deliberately not an installable native bundle.
  fs.writeFileSync(path.join(output,'native/dev54-native.js'),entry);
  console.log('Configuration generated without compiling'); process.exit(0);
}
function run(cmd,args){execFileSync(cmd,args,{cwd:output,stdio:'inherit'});}
run('npm',['install','--no-audit','--no-fund']);
run('npx',['esbuild','native/sdk-entry.js','--bundle','--format=iife','--platform=browser','--target=es2020','--outfile=native/dev54-native.js']);
run('npx',['cap','add',platform,...(platform === 'ios' ? ['--packagemanager','CocoaPods'] : [])]);
if (platform === 'ios') execFileSync('python3',['scripts/ios-settings.py'],{stdio:'inherit'});
if (platform === 'android' && config.push) {
  const raw = process.env['DEV54_GOOGLE_SERVICES_JSON'];
  if (!raw) throw new Error('Android push requires this app’s Firebase google-services.json in its encrypted runner group');
  const google = JSON.parse(raw);
  if (!google.client?.some(client => client.client_info?.android_client_info?.package_name === config.appId)) throw new Error('Firebase Android package does not match this app');
  fs.writeFileSync(path.join(output,'android/app/google-services.json'),raw,{mode:0o600});
}
run('npx',['cap','sync',platform]);
if(platform === 'android') run('node',['native/patch.cjs']);
console.log('Native shell prepared');
