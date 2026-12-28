# bromsilber on Android

You need Android 12 or newer and Chrome 121 or newer (the film is computed with WebGPU).

## Install

1. Open `https://bestora.github.io/bromsilber/` in Chrome.
2. Menu ⋮ → **Install app** (or take the offer the app makes on the roll once there is a picture on it).
3. Android builds the app package in the background; after a minute it is in the app drawer and in the share sheet.

After the first visit it works without a network.

## Living with it

* **Shortcuts:** long-press the icon for **Roll** and **Emulsion lab**.
* **Back** closes a sheet, a dialog or a menu of the picture first, then goes from the darkroom to the roll.
* **Turning:** the app follows the phone's rotation setting; with the rotation lock on it stays upright.
* **Updates** are offered, never forced. While a picture is being developed, exported or printed the app advises you to
  wait with reloading.
* **Instagram:** Paper → Instagram → **Share**, then pick Instagram in the share sheet. Where the photo fills the format,
  drag it in the picture to choose what stays (or use the slider).
* **Keeping your roll:** the app asks Android not to delete its storage when space runs short. "Clear data" for Chrome or
  uninstalling with "also clear data" deletes it all the same.

## Hand it RAW files

* **Share:** in the *Files* app (Google Files, Samsung "My Files"), long-press one or several `.dng`/`.cr3`/… files →
  Share → **bromsilber**. They land on the roll.
* **Inside the app:** "Add photos" opens the system's file picker.
* **From a camera:** copy the files over with a USB-C card reader, then share or add them.

Where phones keep their RAW files: Pixel in `DCIM/Camera` (switch RAW on in the camera), Samsung Expert RAW in
`DCIM/Expert RAW`.

**For RAW, share from the Files app, not from the gallery.** Gallery apps, Google Photos among them, often hand over a JPEG
copy instead of the RAW file. For JPEG pictures they are fine: select one or several → Share → **bromsilber**.

If bromsilber is missing from the share sheet: it is only there for the installed app, not for a home screen shortcut; and
Android picks up changes to it (share sheet, shortcuts, rotation) with up to a few days' delay (uninstalling and installing
again forces it; export your own films first, and keep the storage when asked).

Android has no "Open with" for web apps; use Share.

## An APK: Trusted Web Activity with Bubblewrap

A Trusted Web Activity (TWA) is a small APK that shows the published web app full screen, using the phone's Chrome. Use it
for an app store or for installing by file. It updates itself with the website.

Requirements: the site published over HTTPS, Node, and a computer (Bubblewrap offers to download the Java kit and the
Android SDK itself).

```sh
npm install --global @bubblewrap/cli
mkdir bromsilber-twa && cd bromsilber-twa
# save the file below as twa-manifest.json and replace Bestora, then:
keytool -genkeypair -keystore android.keystore -alias android -keyalg RSA -keysize 2048 -validity 10000
bubblewrap update --skipVersionUpgrade   # writes the Android project from twa-manifest.json
bubblewrap build                         # asks for the keystore password
bubblewrap install                       # to a phone with USB debugging; or copy app-release-signed.apk over
```

(`keytool` comes with any Java kit, also with the one Bubblewrap downloads to `~/.bubblewrap`.) Alternatively let
Bubblewrap read the published manifest and ask its questions: `bubblewrap init --manifest
https://bestora.github.io/bromsilber/manifest.webmanifest`.

```json
{
  "packageId": "io.github.bestora.bromsilber",
  "host": "bestora.github.io",
  "name": "bromsilber",
  "launcherName": "bromsilber",
  "display": "standalone",
  "orientation": "default",
  "themeColor": "#8F8F8F",
  "themeColorDark": "#000000",
  "navigationColor": "#777777",
  "navigationColorDark": "#000000",
  "backgroundColor": "#777777",
  "enableNotifications": false,
  "startUrl": "/bromsilber/",
  "fullScopeUrl": "https://bestora.github.io/bromsilber/",
  "webManifestUrl": "https://bestora.github.io/bromsilber/manifest.webmanifest",
  "iconUrl": "https://bestora.github.io/bromsilber/icons/icon-512.png",
  "maskableIconUrl": "https://bestora.github.io/bromsilber/icons/maskable-512.png",
  "monochromeIconUrl": "https://bestora.github.io/bromsilber/icons/monochrome-512.png",
  "splashScreenFadeOutDuration": 200,
  "signingKey": { "path": "./android.keystore", "alias": "android" },
  "appVersion": "1",
  "appVersionCode": 1,
  "fallbackType": "customtabs",
  "shortcuts": [],
  "shareTarget": {
    "action": "https://bestora.github.io/bromsilber/share-target",
    "method": "POST",
    "enctype": "multipart/form-data",
    "params": {
      "files": [
        {
          "name": "files",
          "accept": ["image/*", "image/x-adobe-dng", "image/x-canon-cr3", "image/x-canon-cr2", "image/x-nikon-nef",
            "image/x-sony-arw", "image/x-fuji-raf", "image/x-olympus-orf", "image/x-panasonic-rw2",
            "application/json", "application/octet-stream"]
        }
      ]
    }
  }
}
```

The APK receives shared files like the installed web app. "Open with" is not wired up by Bubblewrap.

`Bestora` is your GitHub user name in lower case. A package id allows only letters, digits, `_` and dots: if the name has a
hyphen, write `_` instead **in `packageId` only**. Keep
`android.keystore` and its password safe and out of the repository: updates must be signed with the same key.

### Prove the site is yours (or the address bar stays)

Android shows the app without browser bars only if the website vouches for the signing key:

```sh
keytool -list -v -keystore android.keystore -alias android   # copy the SHA-256 fingerprint
bubblewrap fingerprint add AA:BB:…
bubblewrap fingerprint generateAssetLinks                    # writes assetlinks.json
```

Publish `assetlinks.json` at `https://bestora.github.io/.well-known/assetlinks.json`, at the **root of the host**. A project
page (`/bromsilber/`) cannot do that: put the file into your `Bestora.github.io` repository (add an empty `.nojekyll` file
so that the folder starting with a dot is published), or use your own domain for bromsilber. If you publish through
Google Play, add the fingerprint of Play's signing key as well.
