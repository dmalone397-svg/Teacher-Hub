# Build & Distribute TeacherHub Desktop App

## Step 1: Set Up Your Computer

You only need to do this once.

### Install Python 3 (required for Electron Builder)
1. Go to **https://www.python.org/downloads/**
2. Download **Python 3.11** or newer
3. Run the installer
4. **CHECK the box:** "Add Python to PATH"
5. Click **Install Now**

### Check Node.js is installed
```bash
node --version
```
Should show `v22.x.x` or higher.

---

## Step 2: Build the Installer

On your Windows 11 computer, open PowerShell or Command Prompt in the TeacherHub folder:

```bash
cd C:\path\to\teacherhub

npm install                      # Install dependencies (first time only)
npm run build                    # Build the Windows installer
```

This takes 1–3 minutes. You'll see progress messages, then:

```
✓ Packages created in dist/
```

---

## Step 3: Find the Installer

Look in the `dist/` folder. You should see:

```
dist/
├── TeacherHub-1.0.0.exe           ← This is your installer!
├── TeacherHub-1.0.0.exe.blockmap
└── builder-effective-config.yaml
```

---

## Step 4: Test the Installer

On your Windows 11 machine:

1. **Double-click** `TeacherHub-1.0.0.exe`
2. A setup wizard appears
3. Choose where to install (default is `C:\Program Files\TeacherHub`)
4. Click **Install**
5. Check your **Desktop** — a new shortcut appears: **TeacherHub**
6. **Double-click the shortcut** to launch the app
   - No terminal window opens (silent background)
   - Browser-like window opens after a moment
   - System tray icon appears in the bottom-right corner

---

## Step 5: Distribute to Users

Once you've tested it, you can:

**Option A: Email the exe**
- Just send `TeacherHub-1.0.0.exe` to users
- They run it and follow the installer wizard

**Option B: Share via Google Drive / OneDrive**
- Upload the exe to a shared folder
- Share the link with your school
- Users download and run it

**Option C: Host on your school website**
- Put the exe on your school's file server
- Users can download from there

---

## Customization (Optional)

### Change the app version
Edit `package.json`, change:
```json
"version": "1.0.1"
```
Then rebuild. The installer will be named `TeacherHub-1.0.1.exe`.

### Add a custom icon
1. Create two PNG images (256×256 pixels):
   - `electron/assets/icon.png` (app window icon)
   - `electron/assets/tray-icon.png` (system tray icon)
2. Place them in the `electron/assets/` folder
3. Rebuild: `npm run build`

### Change installer settings
Edit `package.json`, in the `"build"` section under `"nsis"`:
```json
"nsis": {
  "oneClick": false,                    // false = user chooses install location
  "createDesktopShortcut": true,        // true = creates desktop shortcut
  "createStartMenuShortcut": true,      // true = adds to Start Menu
  "shortcutName": "TeacherHub"          // name of the shortcut
}
```

---

## Troubleshooting

| Problem | Solution |
|---------|----------|
| "npm: not found" | Node.js isn't installed. Download from https://nodejs.org (LTS version) |
| "python: not found" | Python 3 isn't installed or not in PATH. Reinstall Python and CHECK "Add to PATH" |
| Build hangs | Close any antivirus briefly (some slow down builds). Try again. |
| Installer won't run | Make sure you're on Windows 10 or 11. Try running as Administrator. |
| App won't start | After installing, check `C:\Users\YourName\AppData\Local\TeacherHub\data\teacherhub.db` exists. If not, the server didn't start — check the logs. |
| Shortcut doesn't work | Try right-clicking the shortcut → "Properties" → check the Target path. Should be something like `C:\Program Files\TeacherHub\TeacherHub.exe` |

---

## Development (if you want to modify the app)

To test changes while building:

```bash
npm install                   # Install deps
npm run electron-dev         # Starts server + Electron window with dev tools
```

Edit code, press F5 in the Electron window to reload. When happy, rebuild the installer.

---

## What's Included

When users install, they get:
- **TeacherHub.exe** in `C:\Program Files\TeacherHub\` (or chosen location)
- **SQLite database** (`teacherhub.db`) that stores lessons, schedules, etc.
- **Node.js runtime** (bundled — users don't need to install Node separately)
- **Start Menu & Desktop shortcuts**
- An **uninstaller** (Add/Remove Programs)

---

## Next Steps

1. Build the installer: `npm run build`
2. Test it by running the exe
3. Distribute the exe to your school
4. Users install and start using TeacherHub!

Done! 🎉
