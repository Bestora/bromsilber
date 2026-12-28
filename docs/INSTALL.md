# Installing bromsilber

bromsilber runs entirely on your device. There is no account and no server; your pictures never leave the machine.

## What your device needs

The film is computed on the graphics processor through **WebGPU**.

| System | Browser |
|---|---|
| Windows, macOS, ChromeOS | Chrome or Edge 113 or newer |
| Android 12 or newer | Chrome 121 or newer |
| iPhone, iPad, Mac with Safari | Safari 26 or newer |
| Firefox | 141 or newer on Windows, 145 or newer on Apple Silicon Macs |
| Linux | Chrome or Chromium with `chrome://flags/#enable-unsafe-webgpu` and `chrome://flags/#enable-vulkan` switched on |

If the graphics processor is not available, the app says so and what to try.

## Web app (recommended)

Open the published page (GitHub Pages of this repository: `https://bestora.github.io/bromsilber/`). To install it:

* **Chrome, Edge (desktop):** the install symbol at the right end of the address bar, or the "Install" offer in the app.
* **Android:** menu ⋮ → "Install app". See [ANDROID.md](ANDROID.md).
* **iPhone, iPad:** Safari → Share → "Add to Home Screen". The installed app has storage of its own: a roll started in the
  Safari tab does not move over, so install first.
* **Safari on a Mac:** File → "Add to Dock".

Installed, it starts in its own window and **works without a network**: the whole app, the RAW decoder and all film data
are stored on the device at the first visit. When a new version is published the app offers to reload; an update never
reloads it on its own.

The installed app has one window. Opening or sharing a file into it while it runs reloads that window: the roll and its
settings stay, undo history starts afresh, and a picture being developed starts over.

What the installed app can do depends on the system:

| | Windows, macOS, Linux (Chrome, Edge) | Android (Chrome) | iPhone, iPad |
|---|---|---|---|
| "Open with" for DNG, CR2, CR3, NEF, ARW, RAF, ORF, RW2, JPEG, `.film.json` | yes | no | no |
| Appears in the share sheet | ChromeOS, and Edge on Windows | yes | no |
| Add files inside the app | yes, also by drag and drop | yes | yes, from the Files or Photos app |
| Shortcuts on the icon (Roll, Emulsion lab) | yes | yes | no |
| A finished picture goes | to Downloads, a file or a folder you choose | to Downloads, or to another app through **Share** | to Files, or through **Share** → "Save Image" into Photos |

Your roll and your own films live in the browser's storage for this site. The app asks the browser to keep them; clearing
"site data" deletes them. Safari on iPhone and iPad also deletes the data of a website that has not been used for a while;
the app on the home screen is spared that. Export films you care about as `.film.json`.

## Desktop program

Installers are attached to the [releases](https://github.com/Bestora/bromsilber/releases): Windows (setup and portable),
macOS (dmg, Apple Silicon and Intel) and Linux (AppImage and deb). The program is the same web app in a window of its own,
plus a native save dialog, printing on an exact page size, and a menu. Files handed over by the batch queue go to your
Downloads folder.

The installers are **not signed** with a paid certificate, so the system warns on first start:

* **Windows:** SmartScreen → "More info" → "Run anyway".
* **macOS:** open it once, then System Settings → Privacy & Security → "Open Anyway".
* **Linux:** `chmod +x bromsilber-*.AppImage`. On Ubuntu 24.04 and newer prefer the `.deb`: the system stops AppImages
  from setting up Chromium's sandbox.

On Linux the program switches WebGPU and Vulkan on itself and runs through X11 (XWayland on Wayland desktops). If it
starts with a black window, try `BROMSILBER_NO_VULKAN=1 bromsilber`; you will then see why the graphics processor cannot
be used.

## From source

Node 22.18 or newer (24 is what the builds use).

```sh
npm ci
npm run dev        # development server
npm test
npm run build      # apps/web/dist, any static web server can serve it
```

WebGPU and installing need a secure address: `https://…` or `http://localhost`. To serve the build from a sub-folder, say
so at build time: `BASE_PATH=/photos/bromsilber/ npm run build`.

Desktop program:

```sh
npm run start --workspace @bromsilber/desktop   # build the web app and start Electron
npm run dist  --workspace @bromsilber/desktop   # installers for this system in apps/desktop/release
```

## Publishing your own copy

* Settings → Pages → Source: **GitHub Actions**. Every push to `main` that passes the tests is published
  (`.github/workflows/ci.yml`).
* A tag such as `v0.2.0` builds the installers and attaches them to a draft release (`.github/workflows/release.yml`).
