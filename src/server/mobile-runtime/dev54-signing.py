"""Extract public certificate evidence from the finished artifact, never from request secrets."""
import os, json, re, subprocess
from pathlib import Path
if os.environ['PETAL_PLATFORM'] != 'android': raise SystemExit(0)
aab = Path('petal-release.aab'); apk = Path('petal-preview.apk')
if aab.exists():
    output = subprocess.run(['keytool', '-J-Duser.language=en', '-printcert', '-jarfile', str(aab)], capture_output=True, text=True, check=True).stdout
    match = re.search(r'SHA256:\s*([0-9A-Fa-f:]{95})', output)
    kind = 'upload'
else:
    tools = Path(os.environ.get('ANDROID_HOME') or os.environ['ANDROID_SDK_ROOT']) / 'build-tools'
    signer = sorted(tools.glob('*/apksigner'))[-1]
    output = subprocess.run([str(signer), 'verify', '--print-certs', str(apk)], capture_output=True, text=True, check=True).stdout
    match = re.search(r'Signer #1 certificate SHA-256 digest:\s*([0-9a-fA-F]{64})', output)
    kind = 'installed-apk'
if not match: raise SystemExit('Could not verify Android signing certificate')
hex_value = match.group(1).replace(':', '').upper()
fingerprint = ':'.join(hex_value[n:n+2] for n in range(0, 64, 2))
bundle = json.loads(Path('capacitor.config.json').read_text())['appId']
Path('petal-signing.json').write_text(json.dumps({'android': {'certificateSha256Fingerprint': fingerprint, 'certificateKind': kind, 'bundleId': bundle}}))
print('Android public signing certificate metadata extracted')
