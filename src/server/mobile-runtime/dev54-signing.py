"""Extract public certificate evidence from the finished artifact, never from request secrets.

Evidence is optional metadata: a failure here must never fail a build whose
artifact already compiled. Tools are tried in order (keytool / apksigner),
then a pure-Python reader of the APK Signature Block (v2/v3) as fallback.
"""
import os, json, re, struct, hashlib, subprocess, sys
from pathlib import Path

def run(cmd):
    try:
        return subprocess.run(cmd, capture_output=True, text=True, timeout=60).stdout or ''
    except Exception:
        return ''

def from_tools(aab, apk):
    if aab.exists():
        m = re.search(r'SHA-?256:\s*([0-9A-Fa-f:]{95})', run(['keytool', '-J-Duser.language=en', '-printcert', '-jarfile', str(aab)]))
        return (m.group(1) if m else None), 'upload'
    home = os.environ.get('ANDROID_HOME') or os.environ.get('ANDROID_SDK_ROOT') or ''
    signers = sorted((Path(home) / 'build-tools').glob('*/apksigner')) if home else []
    for signer in reversed(signers):
        m = re.search(r'Signer #1 certificate SHA-256 digest:\s*([0-9a-fA-F:]{64,95})', run([str(signer), 'verify', '--print-certs', str(apk)]))
        if m: return m.group(1), 'installed-apk'
    m = re.search(r'SHA-?256:\s*([0-9A-Fa-f:]{95})', run(['keytool', '-J-Duser.language=en', '-printcert', '-jarfile', str(apk)]))
    return (m.group(1) if m else None), 'installed-apk'

def from_signing_block(apk):
    data = apk.read_bytes()
    eocd = data.rfind(b'PK\x05\x06')
    if eocd < 0: return None
    cd_offset = struct.unpack('<I', data[eocd + 16:eocd + 20])[0]
    if data[cd_offset - 16:cd_offset] != b'APK Sig Block 42': return None
    size = struct.unpack('<Q', data[cd_offset - 24:cd_offset - 16])[0]
    start = cd_offset - size - 8
    pairs, pos = data[start + 8:cd_offset - 24], 0
    while pos + 12 <= len(pairs):
        length = struct.unpack('<Q', pairs[pos:pos + 8])[0]
        pid = struct.unpack('<I', pairs[pos + 8:pos + 12])[0]
        val = pairs[pos + 12:pos + 8 + length]
        pos += 8 + length
        if pid in (0xf05368c0, 0x7109871a):  # v3 preferred, then v2
            signer = val[8:8 + struct.unpack('<I', val[4:8])[0]]
            sd = signer[4:4 + struct.unpack('<I', signer[:4])[0]]
            off = 4 + struct.unpack('<I', sd[:4])[0]
            certs = sd[off + 4:off + 4 + struct.unpack('<I', sd[off:off + 4])[0]]
            return hashlib.sha256(certs[4:4 + struct.unpack('<I', certs[:4])[0]]).hexdigest()
    return None

def main():
    if os.environ.get('PETAL_PLATFORM') != 'android': return
    aab, apk = Path('petal-release.aab'), Path('petal-preview.apk')
    value, kind = from_tools(aab, apk)
    if not value and apk.exists():
        try: value, kind = from_signing_block(apk), 'installed-apk'
        except Exception as e: print('signing block read failed:', type(e).__name__)
    hex_value = (value or '').replace(':', '').upper()
    if not re.fullmatch(r'[0-9A-F]{64}', hex_value):
        print('WARNING: Android signing certificate fingerprint unavailable; build continues without it.')
        return
    fingerprint = ':'.join(hex_value[n:n + 2] for n in range(0, 64, 2))
    bundle = json.loads(Path('capacitor.config.json').read_text()).get('appId', '')
    Path('petal-signing.json').write_text(json.dumps({'android': {'certificateSha256Fingerprint': fingerprint, 'certificateKind': kind, 'bundleId': bundle}}))
    print('Android public signing certificate metadata extracted')

try:
    main()
except Exception as e:
    print('WARNING: signing evidence step skipped:', type(e).__name__)
sys.exit(0)
