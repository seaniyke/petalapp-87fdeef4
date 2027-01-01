# PayNaija Android app (Google Play)

`source.json` is the wrapper source for PayNaija's phone app: it opens `https://paynaija.io`
inside the shared shell. The live website is not changed by this repository.

## Google Play package, 1 January 2027

- App ID `com.paynaija.app`, app name PayNaija, version code 1.
- Signed release finished on 1 January 2027 at 17:06 UTC (runner build
  `6b37d8fcc6b5e9fd921c7fcf`). The AAB is delivered in Files as
  `PayNaija-Google-Play/PayNaija-com.paynaija.app-release.aab`.
  Archive integrity, app ID, website address, native user-agent and JAR signature
  verified; SHA-256 `d03b5f54f613a3c63901b751e82460ca1926da675b33a03897455d2e80305c5d`.
- This is a release package, not a Google Play publication. Store upload, listing,
  review and required testing remain pending access to PayNaija's Play Console.
- The November test APKs were debug builds; their fingerprint (`07:35:86:...:9E:3A`) is the
  runner's debug key and cannot sign a store upload. No upload key existed before today.
- New upload key: alias `paynaija-upload`,
  SHA-256 `B1:1D:10:A0:DE:EE:F8:81:25:D4:A2:8C:8C:85:EE:76:A5:8F:5A:50:68:C1:24:F3:70:B7:3B:78:2C:4F:D9:A6`.
  A backup is in the private `test-evidence` bucket under
  `signing-backups/android/com.paynaija.app/`. Every later update must be signed with it.
- Compared with the tested November source: the user-agent token is `PetalNative petal-android`
  (what the site's `native.isApp()` and `native.platform()` read), Quarter's and Custard AI's
  addresses may be opened, and camera and microphone are declared for identity checks and
  support calls.
- After the first upload, Google Play App Signing issues the final app-signing fingerprint.
  PayNaija must ADD it to `https://paynaija.io/.well-known/assetlinks.json` (keep the old one
  only while test APKs are still in use).
- Not exercised: an install on a real phone, a signed-in session, camera inside an identity
  check.
