#!/usr/bin/env bash
# Install Playwright's browsers and the system packages that they need, in
# CI, without a slow package mirror holding a job for many minutes
# (.github/actions/playwright). On 2026-10-22 the runners' Ubuntu mirror,
# azure.archive.ubuntu.com, sent those packages at about 20 kB/s: 15 MB took
# 12 minutes on one ui-web shard, and web-smoke hit its 30-minute limit.
#
#   bash scripts/ci-playwright.sh <cache-dir> <browser>...
#
# When a cache was restored (PLAYWRIGHT_CACHED=true), from this runner image
# or another (the action says which), the cached .deb
# files are installed with apt and the browsers come from the cache, with no
# apt-get update; the browsers must then start, or the network install below
# runs. apt installs the cached files all or none: a runner that lacks a
# package the cache's runner already had (2026-11-30: libjson-glib, a newer
# libasound2-data) is left as it was, not half installed, so the network
# install can still run there. dpkg -i had left such a runner broken, and
# every apt-get after it refused. Packages that are not
# cached come from Ubuntu's own servers first, then Azure's mirror. apt retries, gives up on a
# stalled server after 20 seconds, and keeps what it downloads. Each try of
# the install may take 4 minutes; a slow one is stopped and tried again,
# up to three times, and apt resumes where it left off. The runner image of
# 2026-12-07 came to some jobs with no Ubuntu package source, only Microsoft's,
# so no try could find a package: after such a try, Ubuntu's own is added.
set -euo pipefail
cache="$1"; shift
debs="$cache/debs"

sudo tee /etc/apt/apt.conf.d/90ci-playwright > /dev/null <<'CONF'
Acquire::Retries "5";
Acquire::http::Timeout "20";
Acquire::https::Timeout "20";
APT::Keep-Downloaded-Packages "true";
Binary::apt::APT::Keep-Downloaded-Packages "true";
CONF

# The runners fetch packages through a mirror list, with Azure's mirror
# first. When that mirror crawls (2026-10-22: under 50 kB/s for hours),
# Ubuntu's own servers are fast, so they go first and Azure's second.
if [ -f /etc/apt/apt-mirrors.txt ]; then
  printf '%s\n' 'http://archive.ubuntu.com/ubuntu/	priority:1' 'http://azure.archive.ubuntu.com/ubuntu/	priority:2' 'http://security.ubuntu.com/ubuntu/	priority:3' \
    | sudo tee /etc/apt/apt-mirrors.txt > /dev/null
fi

add_ubuntu_source() {
  echo "::warning::This runner knows no source for Ubuntu's packages; adding Ubuntu's own."
  local codename
  codename="$(. /etc/os-release && echo "$VERSION_CODENAME")"
  sudo tee /etc/apt/sources.list.d/ci-ubuntu.sources > /dev/null <<SOURCES
Types: deb
URIs: http://archive.ubuntu.com/ubuntu/
Suites: $codename $codename-updates $codename-security
Components: main restricted universe multiverse
Signed-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg
SOURCES
}

# Whether each browser starts: Playwright refuses to launch one whose system
# libraries are missing, so this fails rather than leave a broken browser.
browsers_start() {
  node -e '
    const pw = require("playwright");
    (async () => {
      for (const name of process.argv.slice(1)) {
        const browser = await pw[name].launch();
        await browser.close();
      }
    })().catch((err) => { console.error(err.message.split("\n").slice(0, 6).join("\n")); process.exit(1); });
  ' "$@"
}

# A cache: install the cached packages and browsers without the network
# (no apt-get update, which needs the mirror too), and check that the
# browsers start. Anything wrong falls through to the full install below.
if [ "${PLAYWRIGHT_CACHED:-}" = true ] && compgen -G "$debs/*.deb" > /dev/null; then
  echo "Installing $(ls "$debs"/*.deb | wc -l) cached packages without the network."
  # All or none, removing nothing: a missing dependency stops it before any package changes.
  if sudo DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends --allow-downgrades --no-remove "$debs"/*.deb > "$RUNNER_TEMP/dpkg.log" 2>&1 \
    && npx playwright install "$@" && browsers_start "$@"; then
    echo "Browsers installed from the cache."
    exit 0
  fi
  tail -20 "$RUNNER_TEMP/dpkg.log" || true
  echo "::warning::The cached browsers or packages did not install cleanly; installing from the network instead."
  sudo dpkg --configure -a || true
fi

if compgen -G "$debs/*.deb" > /dev/null; then
  sudo cp "$debs"/*.deb /var/cache/apt/archives/
fi

for try in 1 2 3; do
  status=0
  timeout 240 npx playwright install --with-deps "$@" 2>&1 | tee "$RUNNER_TEMP/playwright-install.log" || status=$?
  why="failed (exit $status)"
  if [ "$status" -eq 124 ]; then why="did not finish within 4 minutes"; fi
  if [ "$status" -eq 0 ] && browsers_start "$@"; then
    mkdir -p "$debs"
    cp /var/cache/apt/archives/*.deb "$debs"/ 2> /dev/null || true
    exit 0
  fi
  if [ "$status" -eq 0 ]; then why="left one that does not start"; fi
  echo "::warning::Installing Playwright's browsers $why (try $try of 3)."
  # timeout stops npx, not the apt it started: stop that too, and finish any half-done package setup.
  sudo pkill -f 'apt-get' || true
  sleep 2
  sudo dpkg --configure -a || true
  if grep -q '^E: Unable to locate package' "$RUNNER_TEMP/playwright-install.log"; then add_ubuntu_source; fi
done
echo "::error::Playwright's browsers could not be installed in three tries: the last one $why."
exit 1
