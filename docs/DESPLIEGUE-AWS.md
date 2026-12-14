# Despliegue en AWS

## Qué se crea (plantilla `infra/aws/linkguard.yaml`)

| Recurso | Detalle de seguridad |
|---|---|
| VPC propia + subred pública | Aislada de tus otras redes (p. ej. la de Moodle). |
| Grupo de seguridad | Entrada solo 80/443. **Sin puerto 22.** Salida solo 80/443/8080/8443, DNS de la VPC y NTP. |
| EC2 Amazon Linux 2023 (t3.small por defecto) | IMDSv2 obligatorio, límite de saltos 1; disco gp3 **cifrado**. |
| Rol IAM mínimo | SSM Session Manager + lectura de `/linkguard/*` + lectura del paquete en S3. Nada más. |
| Bucket S3 privado | Paquetes de la aplicación; cifrado, versionado, acceso público bloqueado, solo TLS. |
| IP elástica | URL fija. Sin dominio propio se usa `https://<ip-con-guiones>.sslip.io`. |
| Data Lifecycle Manager | Instantánea diaria del disco (7 por defecto). |

Dentro de la instancia: usuarios separados `lgapp` (web, **sin internet**), `lgnet` (servicio de red, **sin redes privadas ni metadatos**) y `caddy` (TLS). Reglas nftables por usuario + filtros IP de systemd (dos capas). Respaldo diario de SQLite con `VACUUM INTO` (7 copias).

## Costo aproximado

t3.small en us-east-1 ≈ 15 USD/mes + disco 16 GB ≈ 1.3 USD + IP pública ≈ 3.6 USD + instantáneas (centavos). Revisa precios de tu región. **Crear la pila genera cargos en tu cuenta.** t3.micro funciona para pocas personas.

## Requisitos

- AWS CLI v2 configurada con un **usuario o rol IAM** (no la cuenta raíz) con permisos para CloudFormation, EC2, IAM (crear roles), S3, SSM y DLM.
- Node.js 22.5 o superior en tu computadora (para correr las pruebas antes de subir).

## Primera instalación

```bash
cd linkguard
ACME_EMAIL=tu@correo.com REGION=us-east-1 infra/aws/deploy.sh
# con dominio propio:  DOMAIN=linkguard.midominio.com ACME_EMAIL=... infra/aws/deploy.sh
```
1. El script ejecuta todas las pruebas; si alguna falla, no despliega.
2. Crea la pila, sube el paquete y la instancia se instala sola (~5 min). Progreso: Session Manager → `sudo tail -f /var/log/linkguard-bootstrap.log`.
3. Si usas dominio propio, crea un registro **A** con la `PublicIp` que muestra el script antes de abrir la URL.

## Crear el primer administrador

En la consola de AWS → EC2 → instancia `linkguard` → **Conectar → Session Manager**:
```bash
sudo -u lgapp bash -c 'cd /opt/linkguard/current && set -a && . /dev/stdin && set +a && read -rs LG_ADMIN_PASSWORD && export LG_ADMIN_PASSWORD && /opt/node/bin/node server/cli.js create-admin tu@correo.com "Tu nombre"' < <(sudo cat /etc/linkguard/app.env)
```
Escribe la contraseña (no se muestra) y pulsa Enter. Luego, si no quieres registros abiertos, cambia `LG_REGISTRATION=closed` en `/etc/linkguard/app.env` y `sudo systemctl restart linkguard-app`.

## Claves de API

Ver [CLAVES-API.md](CLAVES-API.md): `infra/aws/put-secret.sh VT_API_KEY`, etc.

## Actualizar

`infra/aws/deploy.sh` (con la pila ya creada): pruebas → paquete → respaldo de la base → instalación en carpeta nueva → reinicio → si `/api/health` no responde, **vuelve sola a la versión anterior**.

## Restaurar

- Base de datos: copias en `/var/lib/linkguard/backups/`. Detén `linkguard-app`, copia la deseada sobre `linkguard.db` (como `lgapp`) y arranca.
- Disco completo: crea un volumen desde una instantánea de DLM.

## Eliminar

`aws cloudformation delete-stack --stack-name linkguard`. Por seguridad **se conservan** el bucket y el disco de datos (DeleteOnTermination=false); bórralos a mano cuando ya no los necesites.

## Verificaciones tras desplegar (pendientes de hacer en la instancia real)

```bash
sudo nft list table inet linkguard                      # reglas cargadas
sudo -u lgapp curl -m5 https://example.com               # debe FALLAR (lgapp sin internet)
sudo -u lgnet curl -m5 http://169.254.169.254/           # debe FALLAR (sin metadatos)
sudo -u lgnet curl -m5 http://10.20.0.1/                 # debe FALLAR (sin red privada)
sudo -u lgnet curl -m5 -sI https://example.com           # debe funcionar
systemd-analyze security linkguard-app linkguard-netcheck
```
