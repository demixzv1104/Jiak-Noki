#!/bin/bash
# Despliegue de LinkGuard en AWS desde tu computadora (requiere AWS CLI v2 con un usuario/rol IAM — NUNCA la cuenta raíz).
#   Primera vez:   ACME_EMAIL=tu@correo.com [DOMAIN=linkguard.midominio.com] infra/aws/deploy.sh
#   Actualizar:    infra/aws/deploy.sh            (sube el paquete nuevo y lo instala vía SSM, con respaldo previo)
# Variables opcionales: STACK (linkguard), REGION (la de tu perfil), INSTANCE_TYPE (t3.small)
set -euo pipefail
cd "$(dirname "$0")/../.."
STACK="${STACK:-linkguard}"
REGION="${REGION:-$(aws configure get region || true)}"; [ -n "$REGION" ] || { echo "Define REGION"; exit 1; }
echo "▶ Pruebas antes de desplegar"; node tests/run-all.js >/dev/null || { echo "Las pruebas fallaron: no se despliega"; exit 1; }
PKG=$(mktemp -d)/linkguard.tar.gz
tar --exclude=./data --exclude=./.git --exclude=./node_modules --exclude='*.db' -czf "$PKG" .
echo "▶ Paquete: $(du -h "$PKG" | cut -f1)"
if ! aws cloudformation describe-stacks --region "$REGION" --stack-name "$STACK" >/dev/null 2>&1; then
  : "${ACME_EMAIL:?Define ACME_EMAIL (correo para avisos de certificados)}"
  echo "▶ Creando la infraestructura (stack $STACK en $REGION). Esto genera costos en tu cuenta de AWS."
  aws cloudformation deploy --region "$REGION" --stack-name "$STACK" --template-file infra/aws/linkguard.yaml --capabilities CAPABILITY_IAM \
    --parameter-overrides "AcmeEmail=$ACME_EMAIL" "DomainName=${DOMAIN:-}" "InstanceType=${INSTANCE_TYPE:-t3.small}"
  FIRST=1
fi
out() { aws cloudformation describe-stacks --region "$REGION" --stack-name "$STACK" --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text; }
BUCKET=$(out ReleaseBucketName); INSTANCE=$(out InstanceId)
aws s3 cp --region "$REGION" "$PKG" "s3://$BUCKET/releases/linkguard.tar.gz"
if [ -z "${FIRST:-}" ]; then
  echo "▶ Instalando la nueva versión en $INSTANCE"
  CMD=$(aws ssm send-command --region "$REGION" --instance-ids "$INSTANCE" --document-name AWS-RunShellScript \
    --parameters "commands=[\"/usr/local/bin/linkguard-update s3://$BUCKET/releases/linkguard.tar.gz\"]" --query Command.CommandId --output text)
  aws ssm wait command-executed --region "$REGION" --command-id "$CMD" --instance-id "$INSTANCE" || true
  aws ssm get-command-invocation --region "$REGION" --command-id "$CMD" --instance-id "$INSTANCE" --query '[Status,StandardOutputContent,StandardErrorContent]' --output text
else
  echo "▶ La instancia instalará el paquete en unos minutos. Progreso: /var/log/linkguard-bootstrap.log (vía Session Manager)."
fi
echo "▶ URL: $(out Url)"
