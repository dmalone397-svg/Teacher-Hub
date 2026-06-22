# Build TeacherHub Windows 11 Installer (with Autostart)

## What You're Building

A professional Windows installer that:
- ✅ One-click installation (like Microsoft Office)
- ✅ Creates Desktop shortcut
- ✅ Runs silently in background (no terminal)
- ✅ **Auto-starts when you log into Windows** (new!)
- ✅ System tray icon for control
- ✅ Automatic uninstall via Windows Settings

---

## Prerequisites (One-Time Setup)

### 1. Install Python 3 (required for the build)

1. Go to **https://www.python.org/downloads/**
2. Click **Download Python 3.11** (or newer)
3. Run the installer
4. **IMPORTANT:** CHECK the box: "Add Python to PATH"
5. Click **Install Now**
6. Close the installer

### 2. Verify Node.js is installed

Open Command Prompt and type:
```bash
node --version
```

Should show something like `v22.12.0`. If not, download Node.js from https://nodejs.org

---

## Step-by-Step Build (No Command Line Needed!)

### Step 1: Update Your Local Code

Pull the latest from GitHub (which includes the new autostart feature):

```bash
git pull origin main
```

Or if you haven't cloned yet:
```bash
git clone https://github.com/YOUR-USERNAME/teacherhub.git
cd teacherhub
```

### Step 2: Run the Build Script (Double-Click!)

In your `teacherhub` folder, you'll see **`BUILD-INSTALLER.bat`**

Simply **double-click it**. A window opens and:
1. Checks if you have Node.js, npm, and Python
2. Installs dependencies (npm install)
3. Builds the installer (npm run build)
4. Shows you when it's done!

This takes 2-5 minutes. Just let it run.

### Step 3: Find Your Installer

When done, look in the `dist/` folder:

```
dist/
├── TeacherHub-1.0.0.exe  ← This is your installer!
├── TeacherHub-1.0.0.exe.blockmap
└── builder-effective-config.yaml
```

Copy `TeacherHub-1.0.0.exe` somewhere safe (Desktop, Downloads, etc.)

---

## Step 4: Test the Installer

1. **Double-click** `TeacherHub-1.0.0.exe`
2. A setup wizard appears
3. Click **Next** → Choose install location (default is fine) → **Install**
4. Wait for "Installation successful"
5. **Check your Desktop** — a new shortcut appears: **TeacherHub**

---

## Step 5: Test the App

1. **Double-click the TeacherHub shortcut**
2. Wait a moment (server is starting)
3. A window opens with TeacherHub running
4. No terminal window! No command line! Just the app.
5. **Right-click the system tray icon** (bottom right) → options appear

---

## Step 6: Test Autostart

The app is now set to autostart when you log in. To test:

1. **Close the app** (quit from system tray)
2. **Restart your computer**
3. When Windows logs in, TeacherHub automatically starts in the background
4. You'll see the system tray icon appear

If you don't want autostart, just uninstall the app or disable it in Windows Settings → Apps → Installed apps.

---

## Step 7: Distribute to Your School

You now have a professional installer! You can:

**Email it to staff:**
```
Subject: TeacherHub - Install & Run

Hi,

Download TeacherHub-1.0.0.exe and double-click to install.

It will:
- Add a shortcut to your Desktop
- Auto-start when you log in each morning
- Run silently in the background (no terminal)

Questions? Ask Dan.
```

**Or upload to your school network:**
- Google Drive
- OneDrive
- School file server
- Website download page

---

## Troubleshooting

| Problem | Solution |
|---------|----------|
| "Python not found" when running BUILD-INSTALLER.bat | Reinstall Python from https://www.python.org, and CHECK "Add Python to PATH" |
| Build takes forever | This is normal (2-5 min). Just let it run. |
| Installer won't run | Make sure you're on Windows 10/11. Try running as Administrator. |
| App won't start | Check C:\Program Files\TeacherHub\data\ exists and has teacherhub.db |
| Autostart didn't work | It only works if installed in Program Files (default). Custom locations may not autostart. |
| Don't want autostart? | Just uninstall the app, or go to Task Scheduler and disable the autostart entry |

---

## Customization (Optional)

### Change app version
1. Open `package.json`
2. Change `"version": "1.0.0"` to `"version": "1.0.1"`
3. Run BUILD-INSTALLER.bat again
4. Installer is now named `TeacherHub-1.0.1.exe`

### Change app name
1. Open `package.json`
2. Change `"productName": "TeacherHub"` to something else
3. Run BUILD-INSTALLER.bat
4. Rebuild with new name

---

## Summary

1. ✅ Install Python 3 (one time)
2. ✅ Pull latest code: `git pull origin main`
3. ✅ Double-click **BUILD-INSTALLER.bat**
4. ✅ Wait for it to finish
5. ✅ Find **TeacherHub-1.0.0.exe** in the `dist/` folder
6. ✅ Test by running the exe installer
7. ✅ Distribute to your school!

---

## Questions?

- **"How do I uninstall?"** → Windows Settings → Apps → Installed apps → Find TeacherHub → Uninstall
- **"Can I change the desktop icon?"** → Yes, see ELECTRON.md for custom icons
- **"Can I disable autostart?"** → Yes, uninstall and reinstall without autostart, or disable in Task Scheduler
- **"How do I update?"** → Build a new installer with the updated code and distribute it

Done! 🎉
