# TeacherHub Desktop App (Electron)

This folder contains the Electron wrapper that turns TeacherHub into a proper Windows desktop application. When built, it creates a one-click installer that puts a shortcut on your desktop.

## How it works

- **Electron main process** (`electron/main.js`) starts the Express server silently and opens a window
- **Server runs in the background** — you don't see a terminal
- **System tray icon** lets you show/hide the app, open in browser, or quit
- **Windows installer** (`setup.exe`) installs the app and creates shortcuts

## For development (testing Electron)

```bash
npm install                    # Install all deps (including Electron)
npm run electron-dev          # Opens the Electron window in dev mode (start `npm run dev` separately for server logs)
```

Then you can edit the code and see changes (or refresh the window with F5).

## Build the Windows installer

This step creates `TeacherHub-1.0.0.exe` in the `dist/` folder.

```bash
npm run build
```

**First time?** You'll need to install the build tools:
```bash
npm install --save-dev electron-builder
```

## What the installer does

- Creates `C:\Program Files\TeacherHub\` (or user-chosen location)
- Adds a shortcut to your Desktop: **TeacherHub**
- Adds a shortcut to Start Menu: **All Programs → TeacherHub**
- Double-click the shortcut to launch the app silently

## Distribution

Once built:
1. Find `TeacherHub-1.0.0.exe` in the `dist/` folder
2. Copy it to any Windows 11 machine
3. Run the exe
4. User clicks "Install" and chooses where to install
5. Desktop shortcut appears — done!

## Troubleshooting

| Problem | Solution |
|---------|----------|
| "Electron not found" | Run `npm install` first |
| Build fails | Make sure you have Python 3 installed (required by electron-builder on Windows) |
| App won't start | Check the server started (look in C:\Program Files\TeacherHub\data\teacherhub.db) |
| Tray icon missing | The app uses electron's default if no custom icon is provided — that's fine |

## Customization

- **App name:** Change `"productName": "TeacherHub"` in `package.json`
- **Version:** Change `"version": "1.0.0"` in `package.json`
- **Icon:** Add `electron/assets/icon.png` and `electron/assets/tray-icon.png` (256×256 PNG recommended)
- **Start menu folder:** Change `"shortcutName"` in `package.json` build.nsis section

## Files

- `electron/main.js` — Main Electron process (starts server, opens window)
- `electron/preload.js` — Security bridge for renderer ↔ main process
- `package.json` → `"build"` section — Installer configuration
- `start-teacherhub.bat` — Optional: quick launcher (for development)
