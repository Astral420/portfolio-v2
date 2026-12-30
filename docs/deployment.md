# Deployment Guide — `portfolio-v2` (Backend-First)

This guide walks through deploying `portfolio-v2` step by step in plain English using your exact setup:

- **Frontend:** Vercel Hobby at `https://rogcore.is-a.dev` (global CDN, free HTTPS, zero Next.js 16 fuss).
- **Backend:** Single static Go binary managed by hardened `systemd` on your **OCI Always Free ARM Ampere A1 (Ubuntu)** VM, sitting behind **Caddy** at `https://api.rogcore.is-a.dev`.
- **Deploys:** GitHub Actions cross-compiles the Go ARM64 binary and uploads it over your existing **Cloudflare Tunnel SSH** (`ssh.cardflowtool.tech`).
- **Live updates (SSE):** Your browser connects straight to `https://api.rogcore.is-a.dev` for the two real-time streams (message board + now-playing) so Vercel never hits its 5-minute serverless timeout or burns free-tier compute hours.

---

## How the Pieces Fit Together

```text
Browser
 ├── https://rogcore.is-a.dev        ──► Vercel (pages, images, CSS, JSON /api/* BFF)
 │                                         │  (forwards visitor IP + X-BFF-Secret)
 │                                         ▼
 └── SSE EventSource ──────────────► https://api.rogcore.is-a.dev  (OCI Caddy, ports 80/443)
                                           │  (overwrites X-Real-IP with visitor IP)
                                           ▼
                                     127.0.0.1:8080  (Go binary via systemd)
                                           │
                                           ▼
                                     /var/lib/portfolio-v2/portfolio.db  (SQLite)

GitHub Actions ──(Cloudflare Tunnel SSH: ssh.cardflowtool.tech)──► OCI VM
```

> **Why backend-first?** You can bring up `api.rogcore.is-a.dev`, verify `/health`, and authorize Spotify completely before replacing your existing frontend on `rogcore.is-a.dev`.

---

## Phase 1 — DNS for `api.rogcore.is-a.dev`

You already created `domains/api.rogcore.json` in your `is-a-dev/register` fork and filled in your OCI public IPv4.

1. Double-check it looks like this (no `"proxied": true` — leave DNS-only so Caddy handles HTTPS directly):
   ```json
   {
     "owner": {
       "username": "Astral420",
       "email": "coolrigby101@gmail.com"
     },
     "records": {
       "A": [
         "YOUR_OCI_PUBLIC_IP"
       ]
     }
   }
   ```
2. Sync your fork with `is-a-dev/register` if needed, run the validation tests, and push to open a PR:
   ```sh
   cd /Volumes/Storage/DevShit/is-a-dev/register
   npm install   # only needed once
   npm test
   git checkout -b add-api-rogcore
   git add domains/api.rogcore.json
   git commit -m "Add api.rogcore.is-a.dev"
   git push -u origin add-api-rogcore
   ```
3. Open the PR on GitHub. While waiting for maintainers to merge it, you can finish **Phase 2** right away.

---

## Phase 2 — One-Time OCI Ubuntu Setup

SSH into your OCI VM (the same way you normally do).

### Step 2.1 — Create a dedicated user, database folder, and secret `.env`

We run the Go server as a locked-down user named `portfolio` (it cannot log in and cannot touch your other apps).

```sh
sudo useradd --system --home /nonexistent --shell /usr/sbin/nologin portfolio
sudo mkdir -p /var/lib/portfolio-v2 /etc/portfolio-v2
sudo chown portfolio:portfolio /var/lib/portfolio-v2
sudo chmod 700 /var/lib/portfolio-v2
sudo chown root:portfolio /etc/portfolio-v2
sudo chmod 750 /etc/portfolio-v2
```

Generate two random secrets (save them somewhere safe — you will paste `BFF_SHARED_SECRET` into Vercel too!):

```sh
echo "MUSIC_LOGIN_SECRET=$(openssl rand -hex 32)"
echo "BFF_SHARED_SECRET=$(openssl rand -hex 32)"
```

Create `/etc/portfolio-v2/backend.env`:

```sh
sudo nano /etc/portfolio-v2/backend.env
```

Paste and fill in your real values:

```ini
APP_ENV=production
ADDR=127.0.0.1:8080
DATABASE_PATH=/var/lib/portfolio-v2/portfolio.db

# Must match Vercel's BFF_SHARED_SECRET (minimum 32 characters)
BFF_SHARED_SECRET=paste_first_random_hex_here

# Allows direct browser SSE streams behind local Caddy to keep per-visitor limits
TRUST_LOOPBACK_REAL_IP=true

# Admin secret for Spotify re-auth (/music/login) and deleting spam (minimum 32 characters)
MUSIC_LOGIN_SECRET=paste_second_random_hex_here

# Message board controls
MESSAGES_DISABLED=false
# Optional custom profanity blocklist (otherwise the built-in list is used)
# CENSORED_WORDS_PATH=/etc/portfolio-v2/censored_words.txt

# Spotify OAuth
SPOTIFY_CLIENT_ID=your_spotify_client_id
SPOTIFY_CLIENT_SECRET=your_spotify_client_secret
SPOTIFY_REDIRECT_URI=https://api.rogcore.is-a.dev/music/callback
SPOTIFY_SCOPES=user-read-recently-played user-read-currently-playing

# GitHub contributions chart
GITHUB_TOKEN=your_github_token
GITHUB_USERNAME=Astral420

# Only allow your production frontend origin
CORS_ALLOWED_ORIGINS=https://rogcore.is-a.dev
```

Lock down the file permissions so only `root` and the `portfolio` service can read it:

```sh
sudo chown root:portfolio /etc/portfolio-v2/backend.env
sudo chmod 640 /etc/portfolio-v2/backend.env
```

*(Optional: if you want to keep your existing local `backend/data/portfolio.db` messages and Spotify token, copy it to `/var/lib/portfolio-v2/portfolio.db` now and run `sudo chown portfolio:portfolio /var/lib/portfolio-v2/portfolio.db && sudo chmod 600 /var/lib/portfolio-v2/portfolio.db`. On startup, the backend automatically upgrades it from schema v0 to v2 without losing any data.)*

---

### Step 2.2 — Create the hardened `systemd` service

Create `/etc/systemd/system/portfolio-backend.service`:

```sh
sudo nano /etc/systemd/system/portfolio-backend.service
```

Paste:

```ini
[Unit]
Description=Portfolio v2 Go Backend
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=portfolio
Group=portfolio
ExecStart=/usr/local/bin/portfolio-backend
EnvironmentFile=/etc/portfolio-v2/backend.env
WorkingDirectory=/var/lib/portfolio-v2

Restart=on-failure
RestartSec=3

# Lightweight container-like sandboxing built into systemd
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
PrivateDevices=true
ReadWritePaths=/var/lib/portfolio-v2
CapabilityBoundingSet=
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
MemoryMax=256M

[Install]
WantedBy=multi-user.target
```

Reload `systemd` and enable the service (it will start after GitHub Actions uploads the binary in Phase 3):

```sh
sudo systemctl daemon-reload
sudo systemctl enable portfolio-backend
```

---

### Step 2.3 — Open ports `80` and `443` (OCI Console + Ubuntu `iptables`)

Caddy needs inbound **TCP 80** and **TCP 443** to get free HTTPS certificates from Let's Encrypt and serve `api.rogcore.is-a.dev`.

**A. In the OCI Web Console:**
1. Open your VM → **Subnet** → **Security List** → **Add Ingress Rules**.
2. Add two rules:
   - Source CIDR: `0.0.0.0/0`, IP Protocol: `TCP`, Destination Port Range: `80`
   - Source CIDR: `0.0.0.0/0`, IP Protocol: `TCP`, Destination Port Range: `443`
3. Leave port `22` locked to your 2 device IPs, and do **not** open `8080`.

**B. On the Ubuntu VM (`iptables`):**
OCI Ubuntu images block everything except SSH by default using `iptables`. **Do not run `ufw enable`**, because it can conflict with OCI's default rules and Docker.

1. List your current rules with line numbers:
   ```sh
   sudo iptables -L INPUT --line-numbers
   ```
2. Find the line number of the `REJECT` rule near the bottom (usually line `5` or `6`, containing `icmp-host-prohibited`).
3. Insert `80` and `443` **above** that `REJECT` line (replace `6` with the number you saw):
   ```sh
   sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT
   sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT
   ```
4. Save permanently so they survive reboots:
   ```sh
   sudo netfilter-persistent save
   ```

---

### Step 2.4 — Install Caddy and configure `api.rogcore.is-a.dev`

Install Caddy from the official apt repo:

```sh
sudo apt update
sudo apt install -y debian-keyring debian-archive-keyring apt-transport-https curl
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo apt update
sudo apt install -y caddy
```

Edit `/etc/caddy/Caddyfile`:

```sh
sudo nano /etc/caddy/Caddyfile
```

Paste:

```caddyfile
api.rogcore.is-a.dev {
	reverse_proxy 127.0.0.1:8080 {
		# Flush Server-Sent Events immediately instead of buffering
		flush_interval -1
		# Always overwrite X-Real-IP with the real visitor IP
		header_up X-Real-IP {remote_host}
	}
}
```

Validate and reload Caddy (once your `api.rogcore.is-a.dev` PR is merged and DNS resolves, Caddy fetches a Let's Encrypt HTTPS certificate automatically):

```sh
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl reload caddy
```

---

### Step 2.5 — Allow GitHub Actions to install & restart only `portfolio-backend`

Replace `ubuntu` below if your SSH username is different:

```sh
sudo visudo -f /etc/sudoers.d/portfolio-deploy
```

Paste:

```sudoers
ubuntu ALL=(root) NOPASSWD: /usr/bin/install -o root -g root -m 0755 /tmp/portfolio-backend.new /usr/local/bin/portfolio-backend, /usr/bin/systemctl restart portfolio-backend, /usr/bin/journalctl -u portfolio-backend -n 30 --no-pager
```

Save and exit (`Ctrl+O`, `Enter`, `Ctrl+X`).

---

## Phase 3 — GitHub Actions Secrets & First Backend Deploy

The workflow is already in this repo at `.github/workflows/deploy-backend.yml`.

### Step 3.1 — Add GitHub repository secrets
Go to your GitHub repo → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**:

| Secret Name | Value |
|---|---|
| `OCI_SSH_HOST` | `ssh.cardflowtool.tech` |
| `OCI_SSH_USER` | `ubuntu` *(or your OCI SSH username)* |
| `OCI_SSH_PRIVATE_KEY` | Your full private SSH key (matching a public key in `~/.ssh/authorized_keys` on OCI) |
| `CF_ACCESS_CLIENT_ID` | *(Optional)* Cloudflare Access Service Token Client ID — only needed if `ssh.cardflowtool.tech` requires Cloudflare Access auth |
| `CF_ACCESS_CLIENT_SECRET` | *(Optional)* Cloudflare Access Service Token Client Secret |
| `OCI_SSH_KNOWN_HOSTS` | *(Optional, recommended)* Output of `ssh-keyscan` / your host's known_hosts line to pin the SSH host key |

### Step 3.2 — Deploy & verify backend
1. Push to `main` (or go to **Actions** → **Backend Test & Deploy** → **Run workflow**).
2. Wait for the `test` and `deploy` jobs to turn green.
3. Once your `api.rogcore.is-a.dev` DNS PR is merged, test from your laptop:
   ```sh
   curl -i https://api.rogcore.is-a.dev/health
   # Expect: HTTP/2 200 and body "ok"
   ```

### Step 3.3 — Connect Spotify
1. Go to the [Spotify Developer Dashboard](https://developer.spotify.com/dashboard) → your app → **Settings** → **Redirect URIs**.
2. Add: `https://api.rogcore.is-a.dev/music/callback` and save.
3. Open `https://api.rogcore.is-a.dev/music/login` in your browser.
4. Paste your `MUSIC_LOGIN_SECRET` into the form and click submit.
5. Approve Spotify. You should see `spotify authorized`.
6. Check:
   ```sh
   curl https://api.rogcore.is-a.dev/music/recent
   curl https://api.rogcore.is-a.dev/contributions
   ```

---

## Phase 4 — Deploy Frontend to Vercel (`rogcore.is-a.dev`)

Only do this once Phase 3 checks look good.

1. Go to **Vercel** → **Add New Project** → import `portfolio-v2`.
2. Set **Root Directory** to `frontend`.
3. Under **Environment Variables**, add:

| Variable | Value |
|---|---|
| `API_BASE_URL` | `https://api.rogcore.is-a.dev` |
| `BFF_SHARED_SECRET` | Same 64-char hex string from `/etc/portfolio-v2/backend.env` |
| `NEXT_PUBLIC_SSE_BASE_URL` | `https://api.rogcore.is-a.dev` |
| `NEXT_PUBLIC_SITE_URL` | `https://rogcore.is-a.dev` |

4. Deploy and check the temporary `*.vercel.app` preview URL first (pages load, GitHub chart loads, music loads).
   *(Note: CORS on the backend only allows `https://rogcore.is-a.dev`, so direct browser SSE streams finish connecting once you move the domain over in step 5.)*
5. Move `rogcore.is-a.dev` from your old portfolio Vercel project to this new one (**Project Settings → Domains**). Your existing `domains/rogcore.json` and `domains/_vercel.rogcore.json` already point to Vercel!
6. Open `https://rogcore.is-a.dev` and verify:
   - Static pages & images load over Vercel's CDN.
   - Browser DevTools → **Network** → `messages/stream` and `now-playing` connect to `api.rogcore.is-a.dev` with `200 text/event-stream` and no CSP errors in Console.
   - Posting a message shows the greyed-out cooldown spinner for 5 seconds, then turns blue again, and appears live in a second tab.

---

## Phase 5 — Day-2 Cheat Sheet

- **Watch live backend logs:**
  ```sh
  sudo journalctl -u portfolio-backend -f
  ```
- **Delete (hide) a spam message (ID `42`):**
  ```sh
  curl -i -X DELETE https://api.rogcore.is-a.dev/messages/42 \
    -H "X-Admin-Secret: YOUR_MUSIC_LOGIN_SECRET"
  ```
- **Emergency read-only kill switch (stop all new posts instantly):**
  1. Set `MESSAGES_DISABLED=true` in `/etc/portfolio-v2/backend.env`
  2. Run `sudo systemctl restart portfolio-backend`
- **Customize censored words:**
  1. Copy `backend/internal/messageboard/censored_words.txt` to `/etc/portfolio-v2/censored_words.txt`
  2. Edit it (one word/phrase per line, `#` for comments)
  3. Uncomment `CENSORED_WORDS_PATH=/etc/portfolio-v2/censored_words.txt` in `/etc/portfolio-v2/backend.env`
  4. Run `sudo systemctl restart portfolio-backend`
- **Recommended: Nightly SQLite backup (add when you're ready):**
  Create a simple root cron job (`sudo crontab -e`) — requires `sudo apt install -y sqlite3`:
  ```cron
  0 3 * * * /usr/bin/sqlite3 /var/lib/portfolio-v2/portfolio.db ".backup '/var/lib/portfolio-v2/portfolio-backup-$(date +\%F).db'"
  ```
