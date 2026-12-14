#!/bin/bash
# Guarda una clave de API en SSM Parameter Store como SecureString (cifrada) y reinicia el servicio de red.
# La clave se escribe sin mostrarse y no queda en el historial del shell.
#   infra/aws/put-secret.sh VT_API_KEY
# Nombres válidos: GSB_API_KEY, VT_API_KEY, URLHAUS_AUTH_KEY, PHISHTANK_USERNAME, PHISHTANK_APP_KEY
set -euo pipefail
NAME="${1:?Indica el nombre de la clave}"
case "$NAME" in GSB_API_KEY|VT_API_KEY|URLHAUS_AUTH_KEY|PHISHTANK_USERNAME|PHISHTANK_APP_KEY) ;; *) echo "Nombre no válido: $NAME"; exit 1;; esac
STACK="${STACK:-linkguard}"; REGION="${REGION:-$(aws configure get region)}"
read -r -s -p "Pega el valor de $NAME (no se mostrará): " VAL; echo
[ -n "$VAL" ] || { echo "Valor vacío"; exit 1; }
aws ssm put-parameter --region "$REGION" --name "/linkguard/$NAME" --type SecureString --overwrite --value "$VAL" >/dev/null
unset VAL
INSTANCE=$(aws cloudformation describe-stacks --region "$REGION" --stack-name "$STACK" --query "Stacks[0].Outputs[?OutputKey=='InstanceId'].OutputValue" --output text)
aws ssm send-command --region "$REGION" --instance-ids "$INSTANCE" --document-name AWS-RunShellScript --parameters 'commands=["systemctl restart linkguard-netcheck"]' >/dev/null
echo "Guardado en /linkguard/$NAME y servicio de red reiniciado. Verifica en Administración → Estado del sistema."
