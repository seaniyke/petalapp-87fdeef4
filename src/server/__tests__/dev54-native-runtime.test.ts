import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import vm from 'node:vm';
import { WrapperBuildSchema, buildWrapperSource } from '../mobile-wrapper.server';
import { parseSigningEvidence } from '../mobile-runtime';
import { CODEMAGIC_YAML } from '../mobile-codemagic-template.server';
import { codemagicProvider } from '../mobile-service.server';
const base = { appName: 'Dev54 Test', bundleId: 'dev.dev54.test', url: 'https://customerapp.com', platform: 'android' };
const source = readFileSync('src/server/mobile-runtime/dev54-bridge.js', 'utf8');
const temp: string[] = [];
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); for (const dir of temp.splice(0)) rmSync(dir, { recursive: true, force: true }); });
function shell(features = ['haptics', 'biometrics', 'sharing'], origin = 'https://customerapp.com', child = false, extra: Record<string, unknown> = {}, capacitor?: unknown) {
  const sent: Array<{ id: string; action: string; options: Record<string, unknown> }> = [];
  const values = new Map<string, string>(), callbacks: Array<() => void> = [];
  const ctx: any = { URL, Capacitor: capacitor, sessionStorage: { getItem: vi.fn(() => null), setItem: vi.fn() }, location: { origin, href: origin, assign: vi.fn() }, document: {
    documentElement: { style: { setProperty: (key: string, value: string) => values.set(key, value) } },
    querySelector: vi.fn(() => null), addEventListener: vi.fn(),
  }, MutationObserver: class { constructor(callback: () => void) { callbacks.push(callback); } observe() {} disconnect() {} },
    CustomEvent: class { constructor(public type: string, public options: unknown) {} },
    setTimeout: vi.fn(() => 1), clearTimeout: vi.fn(), addEventListener: vi.fn(), dispatchEvent: vi.fn(),
    __DEV54_NATIVE_CONFIG__: { origin: 'https://customerapp.com', platform: 'android', features, backgroundColor: '#FFFFFF', statusBarTheme: 'auto', insets: { top: 48, bottom: 34, left: 0, right: 0, keyboard: 0 }, ...extra },
    Dev54Channel: { postMessage: (message: string) => sent.push(JSON.parse(message)) },
  };
  ctx.window = ctx; ctx.self = ctx; ctx.top = child ? {} : ctx;
  vm.runInNewContext(source, ctx);
  const complete = (action: string, result: unknown, error: unknown = null) => { const message = [...sent].reverse().find(m => m.action === action); if (!message) throw new Error('No native call: ' + action); ctx.__dev54Reply(message.id, result, error); };
  return { ctx, sent, values, callbacks, complete };
}
describe('Dev54 native runtime contract', () => {
  it('accepts explicit light/dark and defaults to automatic status-bar brightness', () => {
    expect(WrapperBuildSchema.parse(base).statusBarTheme).toBe('auto');
    for (const statusBarTheme of ['light', 'dark']) expect(WrapperBuildSchema.parse({ ...base, statusBarTheme }).statusBarTheme).toBe(statusBarTheme);
    expect(WrapperBuildSchema.safeParse({ ...base, statusBarTheme: 'blue' }).success).toBe(false);
  });
  it('ships the same owned native runtime in the signed source and forwards configuration', () => {
    const files = buildWrapperSource({ ...WrapperBuildSchema.parse({ ...base, statusBarTheme: 'dark' }) }).files;
    expect(files.find(f => f.path === 'native/dev54-bridge.js')?.content).toBe(source);
    const native = files.find(f => f.path === 'petal.native.json'); if (!native) throw new Error('Missing native settings');
    expect(JSON.parse(native.content).statusBarTheme).toBe('dark');
  });
  it('publishes initial measured CSS values and keeps keyboard height separate', () => {
    const { ctx, values } = shell();
    expect(values.get('--dev54-safe-top')).toBe('48px'); expect(values.get('--dev54-safe-bottom')).toBe('34px');
    ctx.__dev54Insets({ top: 0, bottom: 21, left: 44, right: 0, keyboard: 320 });
    expect(values.get('--dev54-safe-left')).toBe('44px'); expect(values.get('--dev54-safe-bottom')).toBe('21px'); expect(values.get('--dev54-keyboard-height')).toBe('320px');
  });
  it('does not expose privileged APIs in a child frame', () => { expect(shell(undefined, undefined, true).ctx.dev54).toBeUndefined(); });
  it('does not expose privileged APIs on another origin', () => { expect(shell(undefined, 'https://untrusted.example').ctx.dev54).toBeUndefined(); });
  it('routes sharing and biometrics through promises with native responses', async () => {
    const s = shell();
    const share = s.ctx.dev54.share({ text: 'Hello', url: 'https://customerapp.com/item' }); s.complete('share', { success: true }); expect(await share).toEqual({ success: true });
    const available = s.ctx.dev54.biometrics.isAvailable(); s.complete('biometricsAvailable', { available: true }); expect(await available).toBe(true);
    const authentication = s.ctx.dev54.biometrics.authenticate({ reason: 'Unlock account' }); s.complete('authenticate', { success: false, error: 'biometrics_canceled_or_unavailable' }); expect((await authentication).success).toBe(false);
  });
  it('refuses disabled feature calls before contacting native code', async () => {
    const s = shell([]); await expect(s.ctx.dev54.share({ text: 'Hello' })).rejects.toMatchObject({ code: 'feature_disabled' });
    expect(s.sent.some(m => m.action === 'share')).toBe(false);
  });
  it('transports clipboard values and preserves native error codes', async () => {
    const s = shell(); const read = s.ctx.dev54.clipboard.readText(); s.complete('clipboardRead', { text: 'Example' }); expect(await read).toBe('Example');
    const write = s.ctx.dev54.clipboard.writeText('Example'); s.complete('clipboardWrite', null, { code: 'native_operation_failed', message: 'Native operation could not complete' }); await expect(write).rejects.toMatchObject({ code: 'native_operation_failed' });
  });
  it('follows theme-color updates until an explicit status-bar override', async () => {
    const s = shell(); expect(s.sent.find(m => m.action === 'statusBar')?.options['style']).toBe('dark');
    s.ctx.document.querySelector.mockReturnValue({ content: '#000000' }); s.callbacks.forEach(fn => fn());
    expect([...s.sent].reverse().find(m => m.action === 'statusBar')?.options['style']).toBe('light');
    const change = s.ctx.dev54.statusBar.setStyle({ style: 'dark', backgroundColor: '#FFFFFF' }); s.complete('statusBar', {}); await change;
    const count = s.sent.length; s.callbacks.forEach(fn => fn()); expect(s.sent.length).toBe(count);
  });
  it('rejects malformed status-bar colors', () => { expect(() => shell().ctx.dev54.statusBar.setStyle({ style: 'light', backgroundColor: 'javascript:bad' })).toThrow(); });
  it('opens verified cold/warm links at the canonical origin and preserves path/query/fragment', async () => {
    let listener: ((value: unknown) => void) | undefined;
    const cap = { nativeCallback: (_p: string, _m: string, _o: unknown, cb: (value: unknown) => void) => { listener = cb; }, nativePromise: async () => ({ url: 'https://customerapp.com/offers?ref=campaign#details' }) };
    const s = shell(undefined, undefined, false, { linkHosts: ['customerapp.com', 'app.customerapp.com'], linkSchemes: ['customerapp'] }, cap);
    await Promise.resolve();
    expect(s.ctx.location.assign).toHaveBeenCalledWith('https://customerapp.com/offers?ref=campaign#details');
    listener?.({ url: 'customerapp://orders/42?tab=receipt' });
    expect(s.ctx.location.assign).toHaveBeenCalledWith('https://customerapp.com/orders/42?tab=receipt');
    const count = s.ctx.location.assign.mock.calls.length;
    listener?.({ url: 'https://untrusted.example/steal' }); expect(s.ctx.location.assign.mock.calls.length).toBe(count);
  });
  it('does not replay a launch link after later full-page navigation', async () => {
    const cap = { nativeCallback: vi.fn(), nativePromise: async () => ({ url: 'https://customerapp.com/initial' }) };
    const s = shell(undefined, undefined, false, { linkHosts: ['customerapp.com'] }, cap);
    s.ctx.sessionStorage.getItem.mockReturnValue('1'); await Promise.resolve();
    expect(s.ctx.location.assign).not.toHaveBeenCalled();
  });
  it('normalizes short hexadecimal theme-color values before native control', () => {
    const s = shell(); s.ctx.document.querySelector.mockReturnValue({ content: '#000' }); s.callbacks.forEach(fn => fn());
    expect([...s.sent].reverse().find(m => m.action === 'statusBar')?.options['backgroundColor']).toBe('#000000');
  });
  it('round-trips exactly 32 certificate bytes, with key role and no extra provider data', () => {
    const fingerprint = Array(32).fill('AB').join(':');
    expect(parseSigningEvidence({ android: { certificateSha256Fingerprint: fingerprint, certificateKind: 'upload', bundleId: base.bundleId, privateKey: 'must-not-escape' } })).toEqual({ android: { certificateSha256Fingerprint: fingerprint, certificateKind: 'upload', bundleId: base.bundleId } });
    expect(parseSigningEvidence({ android: { certificateSha256Fingerprint: 'AB:CD', certificateKind: 'upload', bundleId: base.bundleId } })).toBeNull();
  });
});
function directory() { const dir = mkdtempSync(join(tmpdir(), 'dev54-runtime-')); temp.push(dir); return dir; }
function put(dir: string, name: string, value: string) { const file = join(dir, name); mkdirSync(join(file, '..'), { recursive: true }); writeFileSync(file, value); }
function settingsPython() {
  const match = /- name: Apply app settings[\s\S]*?python3 - <<'PY'\n([\s\S]*?)\n          PY/.exec(CODEMAGIC_YAML);
  if (!match?.[1]) throw new Error('Missing app settings script'); return match[1].replace(/^ {10}/gm, '');
}
describe('native runner generation', () => {
  it('merges iPhone associated domains with existing entitlements, preserving push and Apple login', () => {
    const dir = directory();
    put(dir, 'capacitor.config.json', JSON.stringify({ appId: base.bundleId }));
    put(dir, 'petal.native.json', JSON.stringify({ features: ['push', 'apple-signin'], linkHosts: ['customerapp.com', 'app.customerapp.com'] }));
    put(dir, 'ios/App/App/App.entitlements', '<plist version="1.0"><dict><key>existing-capability</key><true/></dict></plist>');
    put(dir, 'ios/App/App.xcodeproj/project.pbxproj', 'INFOPLIST_FILE = App/Info.plist;');
    // Replace platform tools only; execute the actual plist merge and project mutation.
    const py = settingsPython().replace("pb = lambda c: subprocess.run(['/usr/libexec/PlistBuddy', '-c', c, pl], capture_output=True)", 'pb = lambda c: None').replace("if subprocess.run(['ruby', '-e', rb]).returncode != 0:", 'if False:');
    const run = spawnSync('python3', ['-c', py], { cwd: dir, env: { ...process.env, PETAL_PLATFORM: 'ios' }, encoding: 'utf8' }); expect(run.status, run.stderr).toBe(0);
    const parsed = spawnSync('python3', ['-c', "import plistlib,json;print(json.dumps(plistlib.load(open('ios/App/App/App.entitlements','rb'))))"], { cwd: dir, encoding: 'utf8' });
    expect(JSON.parse(parsed.stdout)).toEqual({ 'existing-capability': true, 'aps-environment': 'production', 'com.apple.developer.applesignin': ['Default'], 'com.apple.developer.associated-domains': ['applinks:customerapp.com', 'applinks:app.customerapp.com'] });
  });
  it('installs Android plugin source, channel assets and per-app configuration', () => {
    const dir = directory();
    const cfg = WrapperBuildSchema.parse({ ...base, statusBarTheme: 'light', backgroundColor: '#006B68' });
    for (const file of buildWrapperSource(cfg).files) put(dir, file.path, file.content);
    put(dir, 'android/app/src/main/java/dev/dev54/test/MainActivity.java', 'package dev.dev54.test; public class MainActivity { public void onCreate() { super.onCreate(savedInstanceState); } }');
    put(dir, 'android/app/build.gradle', 'dependencies {}'); put(dir, 'android/app/src/main/res/values/styles.xml', '<resources/>');
    const run = spawnSync('python3', ['native/dev54-install.py'], { cwd: dir, env: { ...process.env, PETAL_PLATFORM: 'android' }, encoding: 'utf8' }); expect(run.status, run.stderr).toBe(0);
    const config = JSON.parse(readFileSync(join(dir, 'android/app/src/main/assets/dev54-config.json'), 'utf8'));
    expect(config.origin).toBe(base.url); expect(config.statusBarTheme).toBe('light'); expect(config.backgroundColor).toBe('#006B68');
    expect(readFileSync(join(dir, 'android/app/src/main/assets/dev54-bridge.js'), 'utf8')).toBe(source);
  });
  it('registers the iPhone controller without duplicating the existing Capacitor module attribute', () => {
    const dir = directory();
    for (const file of buildWrapperSource(WrapperBuildSchema.parse({ ...base, backgroundColor: '#006B68' })).files) put(dir, file.path, file.content);
    put(dir, 'ios/App/App/Base.lproj/Main.storyboard', '<document><scenes><scene><viewController customClass="CAPBridgeViewController" customModule="Capacitor" id="root"><view id="main"/></viewController></scene></scenes></document>');
    put(dir, 'ios/App/App/Info.plist', '<plist version="1.0"><dict/></plist>');
    put(dir, 'tools/ruby', '#!/bin/sh\nexit 0\n'); spawnSync('chmod', ['+x', join(dir, 'tools/ruby')]);
    const run = spawnSync('python3', ['native/dev54-install.py'], { cwd: dir, env: { ...process.env, PETAL_PLATFORM: 'ios', PATH: join(dir, 'tools') + ':' + process.env['PATH'] }, encoding: 'utf8' }); expect(run.status, run.stderr).toBe(0);
    const parsed = spawnSync('python3', ['-c', "import json,xml.etree.ElementTree as E;root=E.parse('ios/App/App/Base.lproj/Main.storyboard');print(json.dumps(next(root.iter('viewController')).attrib))"], { cwd: dir, encoding: 'utf8' });
    expect(JSON.parse(parsed.stdout)).toEqual({ customClass: 'Dev54ViewController', customModule: 'App', customModuleProvider: 'target', id: 'root' });
    const cfg = JSON.parse(readFileSync(join(dir, 'ios/App/App/dev54-config.json'), 'utf8')); expect(cfg.origin).toBe(base.url);
  });
  it('parses keytool output into public AAB upload-certificate evidence', () => {
    // Runner tool execution is isolated; this test verifies parser/role with deterministic tool output.
    const dir = directory(); put(dir, 'capacitor.config.json', JSON.stringify({ appId: base.bundleId })); put(dir, 'petal-release.aab', 'fixture');
    put(dir, 'tools/keytool', '#!/bin/sh\nprintf "SHA256: ' + Array(32).fill('CD').join(':') + '\\n"\n');
    spawnSync('chmod', ['+x', join(dir, 'tools/keytool')]);
    const run = spawnSync('python3', [join(process.cwd(), 'src/server/mobile-runtime/dev54-signing.py')], { cwd: dir, env: { ...process.env, PETAL_PLATFORM: 'android', PATH: join(dir, 'tools') + ':' + process.env['PATH'] }, encoding: 'utf8' }); expect(run.status, run.stderr).toBe(0);
    const evidence = parseSigningEvidence(JSON.parse(readFileSync(join(dir, 'petal-signing.json'), 'utf8'))); expect(evidence?.android.certificateKind).toBe('upload'); expect(evidence?.android.certificateSha256Fingerprint).toBe(Array(32).fill('CD').join(':'));
  });
  it('keeps the committed runner YAML equal to the canonical workflow', () => { expect(readFileSync('codemagic.yaml', 'utf8')).toBe(CODEMAGIC_YAML); });
});

describe('certificate evidence retrieval', () => {
  it('returns allow-listed public certificate evidence from the runner artifact', async () => {
    vi.stubEnv('CODEMAGIC_API_TOKEN', 'test-token');
    const fetcher = vi.fn().mockResolvedValueOnce(Response.json({ build: { status: 'finished', artefacts: [{ name: 'petal-release.aab', url: 'https://api.codemagic.io/artifacts/aab' }, { name: 'petal-signing.json', url: 'https://api.codemagic.io/artifacts/evidence' }] } })).mockResolvedValueOnce(Response.json({ android: { certificateSha256Fingerprint: Array(32).fill('AB').join(':'), certificateKind: 'upload', bundleId: base.bundleId, secret: 'not-public' } }));
    vi.stubGlobal('fetch', fetcher);
    const result = await codemagicProvider.getBuild('test-build');
    expect(result.signing?.android.certificateKind).toBe('upload');
    expect(JSON.stringify(result.signing)).not.toContain('not-public');
    expect(fetcher.mock.calls[1]?.[1]?.redirect).toBe('manual');
  });
  it('never sends the runner token to an untrusted artifact host', async () => {
    vi.stubEnv('CODEMAGIC_API_TOKEN', 'test-token');
    const fetcher = vi.fn().mockResolvedValue(Response.json({ build: { status: 'finished', artefacts: [{ name: 'petal-signing.json', url: 'https://attacker.example/artifacts/evidence' }] } }));
    vi.stubGlobal('fetch', fetcher);
    expect((await codemagicProvider.getBuild('test-build')).signing).toBeNull(); expect(fetcher).toHaveBeenCalledOnce();
  });
  it('does not report certificate evidence for a failed build', async () => {
    vi.stubEnv('CODEMAGIC_API_TOKEN', 'test-token');
    const fetcher = vi.fn().mockResolvedValue(Response.json({ build: { status: 'failed', artefacts: [{ name: 'petal-signing.json', url: 'https://api.codemagic.io/artifacts/evidence' }] } }));
    vi.stubGlobal('fetch', fetcher);
    expect((await codemagicProvider.getBuild('test-build')).signing).toBeNull(); expect(fetcher).toHaveBeenCalledOnce();
  });
});
