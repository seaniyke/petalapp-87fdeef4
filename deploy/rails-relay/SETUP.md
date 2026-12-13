# Unified Safe Haven + Quidax relay — Nginx deployment

This replaces the separate Quidax relay. Install on **138.68.133.213**, not Petal's builder or any other app server. Nothing has been installed remotely by this delivery.

## What it does

- `/safehaven/*` forwards OAuth and banking calls to Safe Haven. Petal still signs assertions and manages tokens; issuer and audience stay the official Safe Haven origin.
- `/quidax/*` attaches the Quidax key held on this server.
- Both paths require the same secret. No provider credentials, request bodies, or tokens are logged. Requests are not retried, redirects are refused, and the upstream hosts are fixed.
- Monex keeps consuming its existing partner endpoints. Fees and tier splits do not change.

## 1. Prerequisites

A server administrator needs SSH/root access to this VPS. Approve **138.68.133.213** in **both providers'** allow-lists. Use a hostname you control; the example below is `relay.custardai.dev`, which is not assumed to exist. Add its DNS A record pointing directly to 138.68.133.213 (DNS-only initially), and permit inbound ports 80 and 443. Do not expose port 8787. Keep SSH access intact.

Use Node **22 LTS** or later, installed from a supported distribution source. Confirm `node --version` and that `command -v node` is `/usr/bin/node`; otherwise adjust the service path. Nginx is used, not Caddy.

```bash
sudo apt update
sudo apt install -y nginx certbot python3-certbot-nginx
sudo useradd --system --no-create-home --shell /usr/sbin/nologin rails-relay
sudo install -d -m 755 /opt/rails-relay
sudo install -m 644 relay.mjs /opt/rails-relay/relay.mjs
sudo install -m 644 rails-relay.service /etc/systemd/system/rails-relay.service
```
Skip `useradd` if that dedicated service user already exists.

## 2. Secure server settings

Create a root-only settings file, then enter credentials privately on the server, never in chat or a source repository:

```bash
sudo install -m 600 /dev/null /etc/rails-relay.env
sudoedit /etc/rails-relay.env
```

Add these settings with real values, not the descriptive placeholders:

```text
PORT=8787
RAILS_RELAY_TOKEN=<random-secret-at-least-32-characters>
QUIDAX_SECRET_KEY=<your-production-Quidax-key>
SAFEHAVEN_BASE_URL=https://api.safehavenmfb.com
QUIDAX_BASE_URL=https://www.quidax.com/api/v1
```

Generate the shared token locally with `openssl rand -hex 32` and securely save it in Petal too. Do not send it to Monex. For sandbox change Safe Haven's origin to `https://api.sandbox.safehavenmfb.com` in both Petal and the relay. Quidax's adapter currently uses the `www.quidax.com/api/v1` API; if your provider account specifically uses the exchange API, set the confirmed base `https://openapi.quidax.io/exchange-open-api/api/v1` instead. Do not guess or switch API families during rollout.

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now rails-relay
sudo systemctl status rails-relay --no-pager
```

## 3. Nginx and HTTPS

Replace the example hostname in `nginx.conf` with your actual DNS name before installing it. Do not overwrite any existing unrelated Nginx sites.

```bash
sudo install -m 644 nginx.conf /etc/nginx/sites-available/rails-relay
sudo ln -s /etc/nginx/sites-available/rails-relay /etc/nginx/sites-enabled/rails-relay
sudo nginx -t
sudo systemctl reload nginx
sudo certbot --nginx -d relay.custardai.dev --redirect
sudo certbot renew --dry-run
```

Use your actual hostname in the Certbot command. Do not enable Petal traffic before HTTPS works. Keep access logs disabled to avoid request URL retention; do not add request-header/body debug logging. The authenticated `/healthz` check proves only the relay is reachable, not that either provider accepts transactions.

## 4. Connect Petal

In Petal's secure settings, set:

```text
RAILS_RELAY_URL=https://relay.custardai.dev
RAILS_RELAY_TOKEN=<same-shared-token-as-the-server>
```

Use your actual hostname, with no `/safehaven` or `/quidax` suffix. Publish Petal with this adapter update. Existing Safe Haven client/private key and base URL remain unchanged. Quidax's production key belongs on the relay.

**Migration:** Provider-specific settings take precedence. If `QUIDAX_RELAY_URL` or `SAFEHAVEN_RELAY_URL` already exists, remove those overrides to use the unified root. Alternatively point them to `https://your-host/quidax` and `https://your-host/safehaven` respectively, with matching provider tokens. Old standalone Quidax URLs remain compatible until migrated; the new relay itself requires the provider prefix.

A missing token or non-HTTPS relay setting fails closed; there is no direct-IP fallback. Securely rotate the token on both ends together.

## 5. Acceptance before live money

1. Run `node --test relay.test.mjs` locally for routing and security checks (mock providers; no money moves).
2. Check authenticated relay health privately, without printing credentials or tokens.
3. Force a fresh Safe Haven OAuth request through Petal, then read corporate accounts; confirm provider acceptance without exposing account balances or access tokens.
4. Read Quidax account information through Petal; confirm the allow-listed IP is accepted.
5. Verify Monex's partner isolation, idempotency, fees, signed callbacks and a controlled test transaction before customer use. A timeout is an unknown outcome: reconcile provider state, do not blindly resend transfers.

No live provider call or financial transaction was verified by this pack. The remaining activation requirements are VPS installation, DNS/HTTPS, both provider allow-lists, Petal secrets/publication, and Monex's real callback address. An empty allow-list's behavior is provider-specific; this pack does not rely on disabling IP security or wildcard access.

## Sudo cards (added 13 Dec 2026)
The relay now also forwards `/sudo/*` to `https://api.sudo.africa` (override with `SUDO_BASE_URL`). Petal sends the Sudo key in the `Authorization` header; the relay holds no Sudo key. After pulling the new `relay.mjs`, run `sudo systemctl restart rails-relay`, then allow-list this VPS's IP (138.68.133.213) in the Sudo dashboard.
