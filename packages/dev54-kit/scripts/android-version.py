import os, pathlib, re
value = os.environ['DEV54_VERSION_CODE']
if not value.isdigit() or not 1 <= int(value) <= 2100000000:
    raise SystemExit('Invalid Android version code')
p = pathlib.Path('build-shell/android/app/build.gradle')
s = p.read_text()
s, count = re.subn(r'versionCode\s+\d+', 'versionCode ' + value, s)
if count != 1:
    raise SystemExit('Could not uniquely set Android version code')
p.write_text(s)