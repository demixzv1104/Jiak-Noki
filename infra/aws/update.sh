#!/bin/bash
# Actualiza LinkGuard en la instancia (root). Respalda la base antes, instala la nueva versión en una carpeta nueva,
# cambia el enlace «current» y reinicia. Si la verificación falla, vuelve a la versión anterior.
# Uso (vía SSM Run Command): linkguard-update s3://<bucket>/releases/linkguard.tar.gz
set -euo pipefail
SRC="${1:?Indica la ruta s3:// del paquete}"
REGION=$(cat /etc/linkguard/region)
PREV=$(readlink -f /opt/linkguard/current)
echo "Respaldo previo"
sudo -u lgapp bash -c 'cd /opt/linkguard/current && set -a && . /etc/linkguard/app.env 2>/dev/null; set +a; /opt/node/bin/node --no-warnings server/cli.js backup /var/lib/linkguard/backups 14' || { echo "No se pudo respaldar: se cancela la actualización"; exit 1; }
T=$(mktemp -d)
aws s3 cp --region "$REGION" "$SRC" "$T/linkguard.tar.gz"
mkdir "$T/rel" && tar -xzf "$T/linkguard.tar.gz" -C "$T/rel"
TS=$(date -u +%Y%m%d%H%M%S)
cp -a "$T/rel" "/opt/linkguard/releases/$TS"; rm -rf "$T"
chown -R root:root "/opt/linkguard/releases/$TS"; chmod -R go-w,a+rX "/opt/linkguard/releases/$TS"
ln -sfn "/opt/linkguard/releases/$TS" /opt/linkguard/current
install -m 0755 /opt/linkguard/current/infra/host/linkguard-secrets /usr/local/bin/linkguard-secrets
systemctl restart linkguard-netcheck linkguard-app
for i in $(seq 1 20); do curl -fsS http://127.0.0.1:3000/api/health >/dev/null && { echo "Actualizado a $TS"; ls -1dt /opt/linkguard/releases/* | tail -n +6 | xargs -r rm -rf; exit 0; }; sleep 2; done
echo "La nueva versión no respondió: se restaura $PREV"
ln -sfn "$PREV" /opt/linkguard/current; systemctl restart linkguard-netcheck linkguard-app; exit 1
