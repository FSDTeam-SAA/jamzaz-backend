#!/bin/bash
# EC2 launch-template "user data" for the TrendBurst API (Amazon Linux 2023).
#
# Every new server that AWS Auto Scaling starts runs this once, on its own:
#   1. installs Node.js (latest 24.x LTS, x64 or arm64)
#   2. downloads the latest release from S3 (uploaded by deploy/release.sh)
#   3. writes .env from SSM Parameter Store (/trendburst/prod/*)
#   4. installs dependencies and starts the API as a systemd service
#
# The server needs an IAM role (instance profile) that can read the bucket and
# the parameters. See DEPLOY.md. Fill in the two values below first.
set -euo pipefail

ARTIFACT_BUCKET="CHANGE_ME_artifact_bucket"   # e.g. trendburst-releases-281375956047
PARAM_PATH="/trendburst/prod/"
APP_DIR="/opt/trendburst"
APP_USER="trendburst"
NODE_MAJOR="24"

export AWS_DEFAULT_REGION="eu-west-2"
# cloud-init runs this without HOME, which npm needs.
export HOME="/root"
exec > >(tee /var/log/trendburst-bootstrap.log) 2>&1
echo "[bootstrap] $(date -Is) starting"

# --- 1. Node.js -------------------------------------------------------------------
case "$(uname -m)" in
  aarch64) NODE_ARCH="arm64" ;;
  x86_64) NODE_ARCH="x64" ;;
  *) echo "unsupported CPU $(uname -m)"; exit 1 ;;
esac
NODE_BASE="https://nodejs.org/dist/latest-v${NODE_MAJOR}.x"
NODE_FILE="$(curl -fsSL "${NODE_BASE}/SHASUMS256.txt" | awk '{print $2}' | grep "linux-${NODE_ARCH}.tar.xz$")"
curl -fsSL "${NODE_BASE}/${NODE_FILE}" -o "/tmp/${NODE_FILE}"
curl -fsSL "${NODE_BASE}/SHASUMS256.txt" | grep " ${NODE_FILE}$" | (cd /tmp && sha256sum -c -)
tar -xJf "/tmp/${NODE_FILE}" -C /usr/local --strip-components=1
node --version

# --- 2. Code ------------------------------------------------------------------------
id -u "$APP_USER" >/dev/null 2>&1 || useradd --system --home "$APP_DIR" --shell /sbin/nologin "$APP_USER"
mkdir -p "$APP_DIR"
aws s3 cp "s3://${ARTIFACT_BUCKET}/backend/release.tgz" /tmp/release.tgz
tar -xzf /tmp/release.tgz -C "$APP_DIR"

# --- 3. .env from Parameter Store ---------------------------------------------------
# Each parameter /trendburst/prod/NAME becomes one NAME=value line.
aws ssm get-parameters-by-path --path "$PARAM_PATH" --recursive --with-decryption \
  --query "Parameters[*].[Name,Value]" --output text |
  while IFS=$'\t' read -r name value; do
    printf '%s=%s\n' "${name#"$PARAM_PATH"}" "$value"
  done > "$APP_DIR/.env"
chmod 600 "$APP_DIR/.env"

# --- 4. Install + start -------------------------------------------------------------
cd "$APP_DIR"
npm ci --omit=dev --no-audit --no-fund
chown -R "$APP_USER:$APP_USER" "$APP_DIR"

cat > /etc/systemd/system/trendburst-api.service <<UNIT
[Unit]
Description=TrendBurst API
After=network-online.target
Wants=network-online.target

[Service]
User=${APP_USER}
WorkingDirectory=${APP_DIR}
Environment=NODE_ENV=production
ExecStart=/usr/local/bin/node src/server.js
Restart=always
RestartSec=3
# server.js drains connections for up to 10 s on SIGTERM.
TimeoutStopSec=15
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
UNIT

systemctl daemon-reload
systemctl enable --now trendburst-api
echo "[bootstrap] $(date -Is) done"
