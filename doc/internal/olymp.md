# Connect theadoc-desktop to Olymp

From this checkout, install dependencies with `npm ci`, then launch:

```sh
OLYMP_ORIGIN=https://olymp.theadoc.de npm start
```

Installed Linux packages connect to `https://olymp.theadoc.de` out of the box. Open **Account** and sign in with your Olymp login, or create an account if you are new to Olymp. To use a different server, provide its HTTPS origin through `OLYMP_ORIGIN` without a `/v1/` suffix. A checkout launched without `OLYMP_ORIGIN` uses `http://127.0.0.1:8787`.

Olymp is a relay and stores no records. Desktop keeps the complete base in its SQLite replica and syncs with the account's other devices while they are online at the same time: the renderer holds a WebSocket to `/v1/relay` on the service origin (allowed by the page's CSP), and HTTP account calls go through the `gestalter://app/v1/` proxy in the main process. **Account** shows the sync status, the signed-in devices with per-device sign-out, and account deletion.

Desktop scopes its session and local replica by Olymp origin. When the Olymp domain changes, keep another device with the data online, fully quit theadoc-desktop, update `OLYMP_ORIGIN`, relaunch and sign in; the new replica fills from the other device. When moving the service to a new VPS, preserve `/var/lib/olymp` (accounts, sessions and the matching `opaque-setup-v1`) so existing sign-ins keep working.
