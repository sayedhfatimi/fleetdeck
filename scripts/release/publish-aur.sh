#!/usr/bin/env bash
set -euo pipefail

TAG="${1:-}"
if [[ -z "${TAG}" ]]; then
  echo "Usage: $0 <release-tag>" >&2
  exit 1
fi

if [[ "${TAG}" == *-* ]]; then
  echo "Skipping AUR publish for prerelease tag: ${TAG}"
  exit 0
fi

VERSION="${TAG#v}"
if [[ -z "${VERSION}" || "${VERSION}" == "${TAG}" ]]; then
  echo "Expected a tag starting with 'v' (got: ${TAG})" >&2
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
REPO="${GITHUB_REPOSITORY:-sayedhfatimi/fleetdeck}"
AUR_PACKAGE="${AUR_PACKAGE:-fleetdeck-bin}"
ASSET_NAME="fleetdeck_${VERSION}_linux_x64_installer.deb"
ASSET_URL="https://github.com/${REPO}/releases/download/${TAG}/${ASSET_NAME}"
PKG_SOURCE_TEMPLATE="https://github.com/${REPO}/releases/download/v\${pkgver}/fleetdeck_\${pkgver}_linux_x64_installer.deb"
SRCINFO_SOURCE_URL="https://github.com/${REPO}/releases/download/v${VERSION}/fleetdeck_${VERSION}_linux_x64_installer.deb"

WORKDIR="$(mktemp -d)"
cleanup() {
  rm -rf "${WORKDIR}"
}
trap cleanup EXIT

echo "Downloading release asset: ${ASSET_URL}"
curl --fail --location --silent --show-error "${ASSET_URL}" --output "${WORKDIR}/${ASSET_NAME}"
SHA256="$(sha256sum "${WORKDIR}/${ASSET_NAME}" | awk '{print $1}')"
echo "Computed SHA256: ${SHA256}"

git clone "ssh://aur@aur.archlinux.org/${AUR_PACKAGE}.git" "${WORKDIR}/${AUR_PACKAGE}"
cd "${WORKDIR}/${AUR_PACKAGE}"

# Seed initial PKGBUILD and .SRCINFO from repo template if the AUR repo is brand new.
if [[ ! -f PKGBUILD ]]; then
  cp "${REPO_ROOT}/packaging/aur/PKGBUILD" PKGBUILD
fi
if [[ ! -f .SRCINFO ]]; then
  cp "${REPO_ROOT}/packaging/aur/.SRCINFO" .SRCINFO
fi

sed -i -E "s/^pkgver=.*/pkgver=${VERSION}/" PKGBUILD
sed -i -E "s/^pkgrel=.*/pkgrel=1/" PKGBUILD
sed -i -E "s|^source_x86_64=.*|source_x86_64=(\"fleetdeck-\${pkgver}.deb::${PKG_SOURCE_TEMPLATE}\")|" PKGBUILD
sed -i -E "s/^sha256sums_x86_64=.*/sha256sums_x86_64=('${SHA256}')/" PKGBUILD

sed -i -E "s|^[[:space:]]*pkgver = .*|\tpkgver = ${VERSION}|" .SRCINFO
sed -i -E "s|^[[:space:]]*pkgrel = .*|\tpkgrel = 1|" .SRCINFO
sed -i -E "s|^[[:space:]]*source_x86_64 = .*|\tsource_x86_64 = fleetdeck-${VERSION}.deb::${SRCINFO_SOURCE_URL}|" .SRCINFO
sed -i -E "s|^[[:space:]]*sha256sums_x86_64 = .*|\tsha256sums_x86_64 = ${SHA256}|" .SRCINFO

git config user.name "${GITHUB_ACTOR:-github-actions[bot]}"
git config user.email "${GITHUB_ACTOR:-github-actions[bot]}@users.noreply.github.com"

git add PKGBUILD .SRCINFO
if git diff --cached --quiet; then
  echo "No AUR changes to publish"
  exit 0
fi

git commit -m "chore: update ${AUR_PACKAGE} to ${VERSION}"
# The AUR only accepts master; an empty clone of a new package may start on
# another branch, depending on git's init.defaultBranch.
git push origin HEAD:master

echo "Published ${AUR_PACKAGE} ${VERSION} to AUR"
