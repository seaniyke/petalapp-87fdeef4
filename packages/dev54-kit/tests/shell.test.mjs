import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const kit = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const input = { appId:'dev.dev54.example', appName:'Example App', webUrl:'https://example.com', backgroundColor:'#006B68', microphone:true, microphoneOrigins:['https://example.com'], preview:false };
function fixture(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'dev54-check-'));
  for (const entry of ['lib','shell','scripts']) fs.cpSync(path.join(kit,entry),path.join(dir,entry),{recursive:true});
  fs.writeFileSync(path.join(dir,'package.json'),'{"type":"module"}');
  try { fn(dir); } finally { fs.rmSync(dir,{recursive:true,force:true}); }
}
function prepare(dir, platform, extra = {}) {
  return spawnSync(process.execPath,['scripts/prepare.mjs',platform],{cwd:dir,env:{...process.env,DEV54_CONFIG_JSON:JSON.stringify(input),DEV54_DRY_RUN:'true',...extra},encoding:'utf8'});
}
test('Android generator uses only the selected origin and OS-mediated audio grants', () => fixture(dir => {
  assert.equal(prepare(dir,'android',{DEV54_PREVIEW:'true'}).status,0);
  const out=path.join(dir,'build-shell');
  const java=path.join(out,'android/app/src/main/java/dev/dev54/example');
  fs.mkdirSync(java,{recursive:true}); fs.writeFileSync(path.join(java,'MainActivity.java'),'');
  fs.writeFileSync(path.join(out,'android/app/src/main/AndroidManifest.xml'),'<manifest></manifest>');
  fs.writeFileSync(path.join(out,'android/app/build.gradle'),'dependencies {}');
  execFileSync(process.execPath,['native/patch.cjs'],{cwd:out});
  const source=fs.readFileSync(path.join(java,'MainActivity.java'),'utf8');
  assert.match(source,/package dev\.dev54\.example;/);
  assert.match(source,/"example.com".equals\(top.getHost\(\)\)/);
  assert.match(source,/if \(trustedTop\(\)\) view.evaluateJavascript\(js, null\)/);
  assert.match(source,/ActivityCompat.requestPermissions/);
  assert.match(source,/r.grant\(new String\[\] \{ PermissionRequest.RESOURCE_AUDIO_CAPTURE \}\)/);
  assert.doesNotMatch(source,/grant\(.*getResources\(/);
  assert.doesNotMatch(source,/getmonex|custardai|endsWith\(/);
  const cfg=JSON.parse(fs.readFileSync(path.join(out,'dev54.generated.json'),'utf8'));
  assert.equal(cfg.preview,true); // runner policy overrides customer-supplied false
  const asset=fs.readFileSync(path.join(out,'native/dev54-native.js'),'utf8');
  assert.doesNotMatch(asset,/history.replaceState\s*=/);
}));
test('iOS prepares microphone and biometrics without an unsupported-feature block', () => fixture(dir => {
  const result=prepare(dir,'ios');
  assert.equal(result.status,0, result.stderr);
  const cfg=JSON.parse(fs.readFileSync(path.join(dir,'build-shell/dev54.generated.json'),'utf8'));
  assert.equal(cfg.microphone,true);
  const pkg=JSON.parse(fs.readFileSync(path.join(dir,'build-shell/package.json'),'utf8'));
  assert.equal(pkg.dependencies['@capacitor/ios'],'8.6.3');
}));
test('iOS signing identity must match configured app identity', () => fixture(dir => {
  const result=prepare(dir,'ios',{DEV54_CONFIG_JSON:JSON.stringify({...input,microphone:false}),DEV54_BUNDLE_ID:'dev.dev54.other'});
  assert.notEqual(result.status,0);
  assert.match(result.stderr,/bundle ID must match/);
}));