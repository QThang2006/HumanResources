#!/bin/bash
set -euo pipefail
umask 077

# Invoked by SSH with the deploy archive on stdin. No Docker/VPS secrets in it.
DOCKER_USERNAME="${1:?Missing Docker username}"
IMAGE_TAG="${2:?Missing image tag}"
DEPLOY_ID="${3:?Missing deployment ID}"
EXPECTED_SHA256="${4:?Missing archive checksum}"
PROJECT_DIR="${PROJECT_DIR:-/var/www/HumanResources}"

[[ "${DOCKER_USERNAME}" =~ ^[a-z0-9][a-z0-9_-]*$ ]] || { echo 'Invalid Docker username' >&2; exit 1; }
[[ "${IMAGE_TAG}" =~ ^[a-f0-9]{40}$ ]] || { echo 'Expected a commit SHA image tag' >&2; exit 1; }
[[ "${DEPLOY_ID}" =~ ^[0-9]+-[0-9]+$ ]] || { echo 'Invalid deployment ID' >&2; exit 1; }
[[ "${EXPECTED_SHA256}" =~ ^[a-f0-9]{64}$ ]] || { echo 'Invalid archive checksum' >&2; exit 1; }

mkdir -p "${PROJECT_DIR}"
WORK_DIR="$(mktemp -d "${PROJECT_DIR}/.deploy-${DEPLOY_ID}.XXXXXX")"
trap 'rm -rf -- "${WORK_DIR}"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'echo "Deployment ${DEPLOY_ID} failed at receiver line ${LINENO}." >&2' ERR

echo "Receiving deployment ${DEPLOY_ID} (${IMAGE_TAG})..."
# Read the entire stream into a unique file, rather than extracting on shared paths.
# A stalled transfer must fail before any running application is touched.
timeout 1200 cat > "${WORK_DIR}/deploy-all.tar"
printf '%s  %s\n' "${EXPECTED_SHA256}" "${WORK_DIR}/deploy-all.tar" | sha256sum --check --status

EXPECTED_MEMBERS=$'docker-compose.app.yml\ndeploy/deploy-production.sh\ndeploy/nginx/hr-enterprise.conf\nhr-images.tar.gz'
ACTUAL_MEMBERS="$(tar -tf "${WORK_DIR}/deploy-all.tar")"
if [[ "$(printf '%s\n' "${ACTUAL_MEMBERS}" | LC_ALL=C sort)" != "$(printf '%s\n' "${EXPECTED_MEMBERS}" | LC_ALL=C sort)" ]]; then
  echo 'Unexpected or missing deploy archive members; deployment stopped.' >&2
  exit 1
fi

mkdir "${WORK_DIR}/package"
tar -xf "${WORK_DIR}/deploy-all.tar" --no-same-owner --no-same-permissions -C "${WORK_DIR}/package"
for MEMBER in docker-compose.app.yml deploy/deploy-production.sh deploy/nginx/hr-enterprise.conf hr-images.tar.gz; do
  if [[ ! -f "${WORK_DIR}/package/${MEMBER}" || -L "${WORK_DIR}/package/${MEMBER}" ]]; then
    echo "Missing or invalid deploy file: ${MEMBER}" >&2
    exit 1
  fi
done
gzip -t "${WORK_DIR}/package/hr-images.tar.gz"
rm -- "${WORK_DIR}/deploy-all.tar"

# Keep the lock until the deployment (including its health checks/rollback) exits.
# It also coordinates direct calls to the production script updated in this change.
exec 9> "${PROJECT_DIR}/.deploy.lock"
echo 'Waiting for the production deployment lock...'
flock -w 600 9

mkdir -p "${PROJECT_DIR}/deploy/nginx"
install -m 644 "${WORK_DIR}/package/docker-compose.app.yml" "${PROJECT_DIR}/docker-compose.app.yml"
install -m 644 "${WORK_DIR}/package/deploy/nginx/hr-enterprise.conf" "${PROJECT_DIR}/deploy/nginx/hr-enterprise.conf"
install -m 755 "${WORK_DIR}/package/deploy/deploy-production.sh" "${PROJECT_DIR}/deploy/deploy-production.sh"

# Never move the image archive to a shared /tmp filename.
DOCKER_USERNAME="${DOCKER_USERNAME}" IMAGE_TAG="${IMAGE_TAG}" \
  IMAGES_ARCHIVE="${WORK_DIR}/package/hr-images.tar.gz" HR_DEPLOY_LOCK_HELD=1 \
  bash "${PROJECT_DIR}/deploy/deploy-production.sh" 9>&- </dev/null
