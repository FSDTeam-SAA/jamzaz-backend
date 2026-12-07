#!/bin/bash
# Ships the committed code of the TrendBurst API to AWS.
#
#   ./deploy/release.sh
#
# 1. packs the current Git commit (only committed files, so .env never leaves)
# 2. uploads it to S3 as backend/release.tgz (plus a copy named after the commit)
# 3. starts an Auto Scaling "instance refresh": new servers boot with the new
#    code (deploy/user-data.sh), pass the health check, then the old ones stop.
#    At least one healthy server stays up the whole time, so there is no downtime.
#
# Needs the AWS CLI logged in to the client's account (region eu-west-2).
set -euo pipefail

ARTIFACT_BUCKET="${ARTIFACT_BUCKET:?Set ARTIFACT_BUCKET, e.g. trendburst-releases-281375956047}"
ASG_NAME="${ASG_NAME:-trendburst-api}"
export AWS_DEFAULT_REGION="${AWS_DEFAULT_REGION:-eu-west-2}"

cd "$(dirname "$0")/.."

if [ -n "$(git status --porcelain)" ]; then
  echo "You have uncommitted changes. Commit them first: only committed code is released."
  exit 1
fi

COMMIT="$(git rev-parse --short HEAD)"
TMP="$(mktemp -d)"
git archive --format=tar.gz -o "$TMP/release.tgz" HEAD

aws s3 cp "$TMP/release.tgz" "s3://${ARTIFACT_BUCKET}/backend/releases/${COMMIT}.tgz"
aws s3 cp "$TMP/release.tgz" "s3://${ARTIFACT_BUCKET}/backend/release.tgz"
rm -rf "$TMP"
echo "Uploaded release ${COMMIT}"

aws autoscaling start-instance-refresh \
  --auto-scaling-group-name "$ASG_NAME" \
  --preferences '{"MinHealthyPercentage":100,"MaxHealthyPercentage":200,"InstanceWarmup":180}'
echo "Instance refresh started. Follow it in EC2 → Auto Scaling groups → ${ASG_NAME} → Instance refresh."
