#!/bin/bash
# LinkGuard — instalación en Amazon Linux 2023 (se ejecuta como root desde UserData, una sola vez).
# Uso: bootstrap.sh <carpeta_release> <region> <site_address> <acme_email> <node_version> <caddy_version>
set -euo pipefail
REL="$1"; REGION="$2"; SITE="$3"; ACME="$4"; NODEV="$5"; CADDYV="$6"
log() { echo "[linkguard-bootstrap] $*"; }
ARCH=$(uname -m); case "$ARCH" in x86_64) NARCH=x64; CARCH=amd64;; aarch64) NARCH=arm64; CARCH=arm64;; *) echo "Arquitectura no soportada: $ARCH"; exit 1;; esac

log "Paquetes del sistema"
dnf -y -q upgrade --security || true
dnf -y -q install nftables tar gzip xz openssl

log "Usuarios de servicio (sin shell)"
for U in lgapp lgnet caddy; do id "$U" >/dev/null 2>&1 || useradd --system --no-create-home --shell /sbin/nologin "$U"; done

log "Node.js $NODEV (binario oficial verificado con SHA-256)"
if [ ! -x /opt/node/bin/node ] || [ "$(/opt/node/bin/node -v)" != "v$NODEV" ]; then
  T=$(mktemp -d); cd "$T"
  F="node-v$NODEV-linux-$NARCH.tar.xz"
  curl -fsSLO "https://nodejs.org/dist/v$NODEV/$F"; curl -fsSLO "https://nodejs.org/dist/v$NODEV/SHASUMS256.txt"
  grep " $F\$" SHASUMS256.txt | sha256sum -c -
  rm -rf /opt/node && mkdir -p /opt/node && tar -xJf "$F" -C /opt/node --strip-components=1
  cd /; rm -rf "$T"
fi
/opt/node/bin/node -e 'require("node:sqlite")' || { echo "Esta versión de Node no incluye node:sqlite"; exit 1; }

log "Caddy $CADDYV (binario oficial verificado con SHA-512)"
if [ ! -x /usr/local/bin/caddy ]; then
  T=$(mktemp -d); cd "$T"
  F="caddy_${CADDYV}_linux_${CARCH}.tar.gz"
  curl -fsSLO "https://github.com/caddyserver/caddy/releases/download/v$CADDYV/$F"
  curl -fsSLO "https://github.com/caddyserver/caddy/releases/download/v$CADDYV/caddy_${CADDYV}_checksums.txt"
  grep " $F\$" "caddy_${CADDYV}_checksums.txt" | sha512sum -c -
  tar -xzf "$F" caddy && install -m 0755 caddy /usr/local/bin/caddy
  cd /; rm -rf "$T"
fi

log "Código de la aplicación"
TS=$(date -u +%Y%m%d%H%M%S)
mkdir -p /opt/linkguard/releases
cp -a "$REL" "/opt/linkguard/releases/$TS"
chown -R root:root "/opt/linkguard/releases/$TS"; chmod -R go-w "/opt/linkguard/releases/$TS"; chmod -R a+rX "/opt/linkguard/releases/$TS"
ln -sfn "/opt/linkguard/releases/$TS" /opt/linkguard/current

log "Datos y configuración"
install -d -o lgapp -g lgapp -m 0700 /var/lib/linkguard
install -d -o root -g root -m 0700 /etc/linkguard
install -d -o caddy -g caddy -m 0700 /var/lib/caddy /var/log/caddy
install -d -m 0755 /etc/caddy
echo "$REGION" > /etc/linkguard/region
[ -s /etc/linkguard/netcheck-token ] || openssl rand -hex 32 > /etc/linkguard/netcheck-token
chmod 600 /etc/linkguard/netcheck-token /etc/linkguard/region
TOKEN=$(cat /etc/linkguard/netcheck-token)
cat > /etc/linkguard/app.env <<EOF
NODE_ENV=production
PORT=3000
LG_HOST=127.0.0.1
LG_DB=/var/lib/linkguard/linkguard.db
LG_TRUST_PROXY=1
LG_REGISTRATION=open
LG_NETCHECK_URL=http://127.0.0.1:3100
LG_NETCHECK_TOKEN=$TOKEN
EOF
chmod 600 /etc/linkguard/app.env
printf 'SITE_ADDRESS=%s\nACME_EMAIL=%s\n' "$SITE" "$ACME" > /etc/linkguard/caddy.env; chmod 600 /etc/linkguard/caddy.env
install -m 0644 /opt/linkguard/current/infra/host/Caddyfile.tmpl /etc/caddy/Caddyfile

log "Servicios systemd y firewall"
install -m 0755 /opt/linkguard/current/infra/host/linkguard-secrets /usr/local/bin/linkguard-secrets
install -m 0755 /opt/linkguard/current/infra/aws/update.sh /usr/local/bin/linkguard-update
for U in linkguard-app.service linkguard-netcheck.service linkguard-backup.service linkguard-backup.timer caddy.service; do
  install -m 0644 "/opt/linkguard/current/infra/host/$U" "/etc/systemd/system/$U"
done
install -m 0644 /opt/linkguard/current/infra/host/nftables-linkguard.nft /etc/sysconfig/nftables-linkguard.nft
grep -q nftables-linkguard /etc/sysconfig/nftables.conf 2>/dev/null || echo 'include "/etc/sysconfig/nftables-linkguard.nft"' >> /etc/sysconfig/nftables.conf
systemctl enable --now nftables
nft -f /etc/sysconfig/nftables-linkguard.nft
systemctl daemon-reload
systemctl enable --now linkguard-netcheck.service linkguard-app.service linkguard-backup.timer caddy.service

log "Verificación local"
for i in $(seq 1 30); do curl -fsS http://127.0.0.1:3000/api/health >/dev/null && break; sleep 2; done
curl -fsS http://127.0.0.1:3000/api/health && echo
log "Listo. Crea el primer administrador con SSM Session Manager (ver docs/DESPLIEGUE-AWS.md)."
