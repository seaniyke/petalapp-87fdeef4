import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { validateConfig } from '../lib/config.mjs';
const platform = process.argv[2];
if (!['android','ios'].includes(platform)) throw new Error('Choose android or ios');
const config = { ...validateConfig(JSON.parse(process.env['DEV54_CONFIG_JSON'] ?? fs.readFileSync('config.json', 'utf8'))), preview: process.env['DEV54_PREVIEW'] === 'true' };
if (platform === 'ios' && process.env['DEV54_BUNDLE_ID'] && process.env['DEV54_BUNDLE_ID'] !== config.appId) throw new Error('Apple bundle ID must match the app configuration');
// Native iOS capture needs WKUIDelegate integration and physical-device validation.
// Fail closed instead of relying on a usage description as permission enforcement.
if (platform === 'ios' && (config.microphone || config.biometrics)) throw new Error('iOS microphone and automatic biometric injection need platform implementation and validation');
const output = path.resolve('build-shell');
fs.mkdirSync(path.join(output,'native'),{recursive:true});
fs.mkdirSync(path.join(output,'dist'),{recursive:true});
fs.writeFileSync(path.join(output,'dev54.generated.json'),JSON.stringify(config));
fs.writeFileSync(path.join(output,'package.json'),JSON.stringify({ name:'dev54-customer-shell',version:'1.0.0',private:true }));
fs.writeFileSync(path.join(output,'dist/index.html'), '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>App</title></head><body>Connecting…</body></html>');
fs.writeFileSync(path.join(output,'capacitor.config.json'),JSON.stringify({appId:config.appId,appName:config.appName,webDir:'dist',server:{url:config.webUrl,androidScheme:'https',allowNavigation:[new URL(config.origin).hostname]},appendUserAgent:'Dev54Native',backgroundColor:config.backgroundColor,android:{allowMixedContent:false}}));
const bridge = `window.__DEV54_CONFIG__=${JSON.stringify(config)};\n` + fs.readFileSync('shell/native/bridge.js','utf8');
fs.writeFileSync(path.join(output,'native/dev54-native.js'),bridge);
fs.copyFileSync('shell/native/patch.cjs',path.join(output,'native/patch.cjs'));
if(process.env['DEV54_DRY_RUN'] === 'true') { console.log('Configuration generated without compiling'); process.exit(0); }
function run(cmd,args){execFileSync(cmd,args,{cwd:output,stdio:'inherit'});}
run('npm',['install','--no-audit','--no-fund','@capacitor/core@8','@capacitor/cli@8',`@capacitor/${platform}@8`,'@capacitor/app@8','@capacitor/haptics@8','@capacitor/share@8','@capacitor/browser@8','@capacitor/preferences@8','@aparajita/capacitor-biometric-auth@10']);
run('npx',['cap','add',platform]);
run('npx',['cap','sync',platform]);
if(platform === 'android') run('node',['native/patch.cjs']);
console.log('Native shell prepared');
