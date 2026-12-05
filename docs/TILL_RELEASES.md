# Releasing the till app

The desktop till (Windows) updates itself from version 0.4.9. On start-up it checks for a newer version and, if there is one, offers "Install and start again". It only installs an update signed with the NYT till key.

## Making a release

1. Raise the version in `app/package.json`, `app/package-lock.json` and `app/src-tauri/tauri.conf.json`, then push to `main`.
2. Run the **Release till** workflow (Actions → Release till → Run workflow), or:
   `gh workflow run release-till.yml --ref main -f notes="- What changed"`
   It builds and signs the installer on Windows, against the live API, and creates release `v<version>` in this repo with `QR-Cafe-Till-<version>-setup.exe`, the `.msi` and `latest.json`.
3. When it has finished, publish it to the tills:
   `scripts/publish-till-update.sh <version>`
   This copies the release to the public repo [NYT-Software-Solutions/qrcafe-till-updates](https://github.com/NYT-Software-Solutions/qrcafe-till-updates). Tills can't read this private repo, so that public repo is where they look (`plugins.updater.endpoints` in `tauri.conf.json`). It holds installers only, never source code.

Until step 3 is done, no till sees the new version.

## The signing key

- The private key and its password are the Actions secrets `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. The public half is `plugins.updater.pubkey` in `tauri.conf.json`.
- Keep a backup of the key files. GitHub won't show a secret again. If the key is lost, make a new one (`npx tauri signer generate`), put the new public key in `tauri.conf.json`, update the secrets, and have every till install that version by hand once.

## What stays the same

- `productName` is "QR Café" since 0.4.10 (before that "Fikre Kunspagna"). Don't rename it again lightly: Windows keys the install folder, shortcuts and uninstall entry by it. The 0.4.10 rename works because `app/src-tauri/windows/hooks.nsh` removes the old "Fikre Kunspagna" copy (with `/UPDATE`, so app data is kept), and `bundle.windows.wix.upgradeCode` keeps the old MSI upgrade code.
- Development builds (`npm run tauri dev`) never check for updates. Only builds with `VITE_UPDATER_ENABLED=true` do, which the workflow sets.
