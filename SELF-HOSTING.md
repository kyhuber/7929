# Running 7929 on the Mac Mini

This guide sets up the app to run on your Mac Mini and opens it on your
iPhone from anywhere: at home, on cellular, or away. Nothing here pauses
for inactivity or needs a keepalive.

**How it fits together**

- **The app** runs on the Mac in the background. It starts when the Mac
  starts, and restarts itself if it crashes.
- **Your data** is a single file on the Mac, `data/7929.db`, copied to iCloud
  Drive every night.
- **Tailscale** links the Mac and your iPhone in a private network. The app
  can't be reached from the public internet, so it has no login screen.
  Being on your Tailscale network is the lock.

The whole setup takes about 30–45 minutes, once. Each step says what you
should see when it worked.

---

## 1. Prepare the Mac (5 min)

In **System Settings**:

1. **Energy** (on older macOS: *Energy Saver*):
   - Turn on **Prevent automatic sleeping when the display is off**.
   - Turn on **Start up automatically after a power failure**.
   - Turn on **Wake for network access**.
2. **Users & Groups → Automatically log in as**: choose your account.
   The app runs as part of your login, so after a power cut or an update
   restart it comes back only once the Mac is logged in.
   - macOS hides this option while **FileVault** (disk encryption) is on.
     You can turn FileVault off under *Privacy & Security*. If you'd rather
     keep it on, that's fine too. The only cost is that after a power
     failure you'll need to type your password at the Mac once before the
     app comes back.

## 2. Install Node.js and get the code (10 min)

1. **Node.js**: go to <https://nodejs.org>, download the **LTS** installer
   for macOS, and run it.
2. **The code**: install **GitHub Desktop** from <https://desktop.github.com>
   and sign in with your GitHub account. Then choose **File → Clone
   Repository → kyhuber/7929**.
   - **Important:** change *Local path* to your home folder, so the project
     ends up at `/Users/<you>/7929`. GitHub Desktop suggests
     `Documents/GitHub`, but macOS blocks background apps from Documents,
     Desktop and Downloads, so the app couldn't start from there.
   - Until this work is merged into `main`, switch to the branch
     `claude/quirky-volta-jf9ijn` using the *Current Branch* menu in
     GitHub Desktop.

## 3. Install and start the app (5 min)

Open **Terminal** (press ⌘-Space and type *Terminal*). Then run:

```sh
cd ~/7929
./scripts/mac/install.sh
```

It installs dependencies, builds the app, sets it to start at login, sets
up nightly backups, and starts the app.

**You should see:** `Running on this Mac at http://localhost:3000 — 0 tasks
in the database.` Then it says Tailscale isn't installed yet. That's
expected, and step 5 covers it. You can open <http://localhost:3000> in
Safari on the Mac to see the (empty) app.

## 4. Bring your data over from Supabase (5 min)

1. If Supabase has already paused the project, open it in the Supabase
   dashboard and click **Restore**. Wait until it says it's running.
2. In Supabase, go to **Project Settings → API** and copy the **Project
   URL** and the **service_role** key. Use the service_role key, not the
   anon key.
3. In Terminal, create the settings file and open it:

   ```sh
   cd ~/7929
   touch .env.local
   open -e .env.local
   ```

   Paste in these two lines, fill in your values, and save:

   ```sh
   NEXT_PUBLIC_SUPABASE_URL=https://<your-project>.supabase.co
   SUPABASE_SERVICE_ROLE_KEY=<the service_role key>
   ```

4. Run the import:

   ```sh
   npm run import-supabase
   ```

   **You should see:** `Imported N tasks and M completions …`. Refresh
   <http://localhost:3000>: your tasks are there.

5. Delete those two lines from `.env.local`. They aren't needed any more.

## 5. Install Tailscale on the Mac and your iPhone (10 min)

1. **On the Mac:** download Tailscale from <https://tailscale.com/download>
   and sign in. Signing in with your Google account is easiest. In the
   Tailscale menu-bar icon, open **Settings** and turn on **Launch at
   login**.
2. **On the iPhone:** install **Tailscale** from the App Store and sign in
   with the **same account**. Allow it to add a VPN configuration. It only
   routes traffic for your own devices.
3. **Stop the Mac's sign-in from expiring.** Go to
   <https://login.tailscale.com/admin/machines>, click **…** next to the
   Mac Mini, and choose **Disable key expiry**. If you skip this, the Mac
   drops off your network after about six months until you sign in again.
4. **Turn on HTTPS addresses.** At
   <https://login.tailscale.com/admin/dns>, make sure **MagicDNS** is on,
   then enable **HTTPS Certificates**. The iPhone needs HTTPS to install
   the app on the Home Screen.

## 6. Share the app with your devices (2 min)

Run the installer again. It's safe to run any number of times:

```sh
cd ~/7929
./scripts/mac/install.sh
```

**You should see:** `Done. On your iPhone (with Tailscale on), open:
https://<mac-name>.<something>.ts.net`.

## 7. Add it to your iPhone (2 min)

1. With Tailscale switched on, open that `https://….ts.net` address in
   **Safari**. The first load can take a few seconds while the certificate
   is issued.
2. Tap **Share → Add to Home Screen**.
3. Delete the old 7929 icon that points at Vercel.

## 8. Shut down the old setup (whenever you're ready)

After a week or so of everything working:

- **Supabase:** delete the project (Project Settings → General → Delete
  project).
- **Vercel:** delete the 7929 project (Settings → Advanced → Delete).

---

## Day to day

Nothing. The app runs on its own, and a backup is made every night at 3:15.

| I want to… | Do this |
|---|---|
| Check it's running | Open <http://localhost:3000> on the Mac |
| Find the backups | iCloud Drive → **7929 Backups** (the last 30 nights) |
| Back up right now | `cd ~/7929 && npm run backup` |
| Get new code changes | Pull in GitHub Desktop, then run `./scripts/mac/install.sh` |
| Restart the app | `launchctl kickstart -k gui/$(id -u)/com.7929.app` |
| See what went wrong | `tail -50 ~/Library/Logs/7929/app.log` |
| Stop everything | `./scripts/mac/uninstall.sh` (your data stays) |

### Restoring from a backup

```sh
cd ~/7929
./scripts/mac/uninstall.sh
cp ~/Library/Mobile\ Documents/com~apple~CloudDocs/7929\ Backups/7929-YYYY-MM-DD.db data/7929.db
rm -f data/7929.db-wal data/7929.db-shm
./scripts/mac/install.sh
```

### If the phone can't reach it

1. Is Tailscale switched on on the iPhone? Check the Tailscale app.
2. Is the Mac on, awake and logged in? Open <http://localhost:3000> there.
3. Still nothing? Run `./scripts/mac/install.sh` again and read what it
   prints.

If the Mac is unreachable, the iPhone app still shows the last task list it
loaded, read-only, until the Mac is back.

### If you move to a new Mac

Do steps 1–3 and 5–7 on the new Mac. Instead of step 4, copy the newest file
from **7929 Backups** to `~/7929/data/7929.db`.

## Optional: your own domain

Tailscale keeps the app private. If you'd rather open it at an address on
your own domain, such as `home.yourdomain.com`, without the Tailscale app,
that's possible with Cloudflare Tunnel. But it puts the app on the public
internet, so it would need a login again. For an app that only you use,
Tailscale is the simpler and safer choice.
