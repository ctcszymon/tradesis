# Wdrożenie Tiphos na VPS (statyczny front)

Aplikacja: `TRADESIS/apps/web/` — po `npm run build` katalog **`dist/`** (HTML + JS + CSS).

## Runtime

| Aspekt | Wartość |
|--------|---------|
| Typ | SPA (Vite + TypeScript) |
| Backend | Brak — `localStorage` w przeglądarce |
| Routing | Hash (`#overview`, `#journal`, …) |
| Serwer | nginx (lub inny static host) |

## VPS (przykład)

| | |
|---|---|
| IP | `51.68.130.128` |
| PTR | `vps-492aab57.vps.ovh.net` |
| Branch | `konsultacje2705` — https://github.com/ctcszymon/tradesis |

---

## Scenariusz A — build na PC, wgranie `dist/`

```powershell
cd C:\Users\szymo\Desktop\DeepView\TRADESIS\apps\web
npm ci
npm run build
```

```powershell
scp -r TRADESIS\apps\web\dist\* ubuntu@51.68.130.128:/var/www/tiphos/
```

Na VPS (jednorazowo):

```bash
sudo mkdir -p /var/www/tiphos
sudo chown -R $USER:www-data /var/www/tiphos
```

### nginx

```nginx
server {
    listen 80;
    server_name tiphos.com www.tiphos.com;

    root /var/www/tiphos;
    index index.html;

    location / {
        try_files $uri $uri/ /index.html;
    }

    location /assets/ {
        expires 7d;
        add_header Cache-Control "public, immutable";
    }
}
```

```bash
sudo ln -sf /etc/nginx/sites-available/tiphos /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d tiphos.com -d www.tiphos.com
```

---

## Scenariusz B — build na VPS

```bash
git clone -b konsultacje2705 https://github.com/ctcszymon/tradesis.git tiphos
cd tiphos/TRADESIS/apps/web
npm ci && npm run build
sudo rsync -a --delete dist/ /var/www/tiphos/
```

Aktualizacja:

```bash
cd ~/tiphos && git pull
cd TRADESIS/apps/web && npm ci && npm run build
sudo rsync -a --delete dist/ /var/www/tiphos/
```

---

## Weryfikacja

```bash
curl -I http://127.0.0.1/ -H "Host: tiphos.com"
```

W przeglądarce (dev): login `dev` / `dev`.

---

## Bezpieczeństwo

1. Przed produkcją: usuń lub zastąp konta w `auth.ts`.
2. Dane tylko w przeglądarce — brak backupu serwerowego bez własnego eksportu.
3. Repozytorium **nie wymaga** `.env` dla Tiphos.

## Checklist

- [ ] `npm run build` OK
- [ ] `dist/` w `/var/www/tiphos/`
- [ ] DNS A → IP VPS
- [ ] HTTPS (certbot)
