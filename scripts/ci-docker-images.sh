#!/bin/bash
# The container images a CI job pulls from registries that ration anonymous
# pulls per IP address, kept between runs so a job pulls none when the cache
# has them (.github/actions/docker-images, which wraps this in actions/cache).
# Both registries turned jobs away in 2026-10: ECR Public for the Supabase
# CLI's images ("toomanyrequests: Rate exceeded", "Data limit exceeded"),
# Docker Hub for the job container's base image and wrangler's egress image.
#
#   ci-docker-images.sh key [jobs]   the cache key; "jobs" adds the job container's images
#   ci-docker-images.sh prefix       the start of that key, for a cache from an older config
#   ci-docker-images.sh load         docker load what the cache restored, if anything
#   ci-docker-images.sh save [jobs]  docker save what this job pulled, for the cache
#   ci-docker-images.sh mirror       send Docker Hub pulls through Google's copy of it (mirror.gcr.io)
#   ci-docker-images.sh warm         the mirror, then pull what wrangler pulls for the job container, with retries
#   ci-docker-images.sh layers       build the job container's image as far as its own code, so wrangler's build finds that done
#
# Needs node_modules (the Supabase CLI's version names its images). The images
# are Docker's own file, so a cache holds nothing of ours: no source, no key.
# DOCKERHUB_USERNAME and DOCKERHUB_TOKEN, when set, sign in to Docker Hub first
# (an authenticated pull has a much higher limit); without them everything
# still works, anonymously. The repository has neither secret (2026-12-16), so
# load and warm first point the runner's Docker at mirror.gcr.io (mirror below).
set -euo pipefail
cd "$(dirname "$0")/.."

archive="${RUNNER_TEMP:-/tmp}/docker-images.tar.zst"
dockerfile=apps/web/jobs/Dockerfile
miniflare=node_modules/miniflare/dist/src/index.js

cli_version() { node -e "console.log(JSON.parse(require('fs').readFileSync('node_modules/supabase/package.json','utf8')).version)"; }
# The job container's base image: the FROM line of its Dockerfile.
base_image() { sed -n 's/^FROM \([^ ]*\).*/\1/p' "$dockerfile" | head -1; }
# What `wrangler dev` pulls beside it, to intercept the container's traffic (miniflare names it).
egress_image() { grep -m1 -o 'cloudflare/proxy-everything:[A-Za-z0-9:@._-]*' "$miniflare" 2> /dev/null || true; }

# v2: the v1 job images' cache held node:24-slim alone (68 MB, seen 2026-10-23): its stack had come from
# the CLI's fallback registries, which save did not look for (ecr_names below), and an exact hit is never
# saved again, so every ui-web shard pulled the stack from a registry.
prefix() { echo "docker-images-v2-${RUNNER_OS:-local}-supabase-$(cli_version)-"; }

key() {
  local jobs="${1:-}" config
  config="$(
    cat supabase/config.toml
    echo "${SUPABASE_EXCLUDE:-}"
    if [ -n "$jobs" ]; then
      base_image
      egress_image
    fi
  )"
  echo "$(prefix)$(echo "$config" | sha256sum | cut -c1-16)${jobs:+-jobs}"
}

signin() {
  if [ -n "${DOCKERHUB_USERNAME:-}" ] && [ -n "${DOCKERHUB_TOKEN:-}" ]; then
    echo "$DOCKERHUB_TOKEN" | docker login --username "$DOCKERHUB_USERNAME" --password-stdin > /dev/null
    echo "signed in to Docker Hub as $DOCKERHUB_USERNAME"
  else
    echo "pulling from Docker Hub anonymously (no DOCKERHUB_USERNAME / DOCKERHUB_TOKEN)"
  fi
}

# Docker Hub turned away every ui-web shard of the merge queue from 2026-12-16 19:38Z ("429 Too Many
# Requests" from auth.docker.io for node:24.24.0-slim, run 49904410658): a GitHub-hosted runner shares its
# address, and anonymous pulls are rationed by address. Google's copy of Docker Hub serves the same images
# without that limit, as on the cloud machines (scripts/cloud-setup.sh). The daemon falls back to Docker Hub
# for an image the mirror does not have.
# docker pull reads registry-mirrors again on SIGHUP, but BuildKit (wrangler's build of the job container,
# and layers below) only when dockerd starts, and it asks the registry for the base image's digest even
# when the image is here (tried 2026-12-16, Docker 29.9.3, with Docker Hub blocked). So this restarts
# dockerd, which stops containers: a job runs it before anything starts one (ui-web as its own step).
# With containers running it only sends SIGHUP, which is enough for pulls.
has_mirror() { docker info --format '{{json .RegistryConfig.Mirrors}}' 2> /dev/null | grep -q 'mirror\.gcr\.io'; }

mirror() {
  local sudo= conf=/etc/docker/daemon.json want='{"registry-mirrors": ["https://mirror.gcr.io"]}'
  [ "$(id -u)" -eq 0 ] || sudo=sudo
  if has_mirror; then
    echo "Docker Hub pulls already go through mirror.gcr.io"
    return 0
  fi
  $sudo mkdir -p /etc/docker
  if $sudo test -s "$conf"; then
    $sudo cat "$conf" | jq ". + $want" | $sudo tee "$conf.new" > /dev/null
  else
    echo "$want" | $sudo tee "$conf.new" > /dev/null
  fi
  $sudo mv "$conf.new" "$conf"
  if [ -z "$(docker ps -q 2> /dev/null)" ] && command -v systemctl > /dev/null && systemctl is-active --quiet docker 2> /dev/null; then
    $sudo systemctl restart docker
  else
    [ -z "$(docker ps -q 2> /dev/null)" ] || echo "::warning::containers are running, so Docker was not restarted: pulls use mirror.gcr.io, builds still ask Docker Hub"
    $sudo pkill -HUP -x dockerd || true
  fi
  for _ in $(seq 1 30); do
    if has_mirror; then
      echo "Docker Hub pulls now go through mirror.gcr.io"
      return 0
    fi
    sleep 1
  done
  # Not fatal: the pulls still go to Docker Hub, with retries, as before.
  echo "::warning::Docker did not take mirror.gcr.io as its Docker Hub mirror; pulling from Docker Hub"
}

load() {
  mirror
  if [ -s "$archive" ]; then
    zstd -dc "$archive" | docker load
  else
    echo "no cached images; the first start pulls them"
  fi
}

# The CLI pulls its images from ECR Public and, when ECR turns it away, the same images from GitHub's
# registry or Docker Hub (ghcr.io/supabase/postgrest in run 39994259704). Each such copy gets ECR's name
# too, the name the CLI looks for first, so a start from the cache finds it here instead of pulling.
ecr_names() {
  local image ecr
  while read -r image; do
    case "$image" in *:"<none>") continue ;; esac
    ecr="public.ecr.aws/supabase/${image#*supabase/}"
    docker image inspect "$ecr" > /dev/null 2>&1 || docker tag "$image" "$ecr"
  done < <(docker images --format '{{.Repository}}:{{.Tag}}' | grep -E '^(ghcr\.io/|docker\.io/)?supabase/' || true)
}

save() {
  local jobs="${1:-}" images base
  base="$(base_image)"
  ecr_names
  images="$(docker images --format '{{.Repository}}:{{.Tag}}' | grep -E '^public\.ecr\.aws/supabase/' || true)"
  # Without the database there was no stack (it failed before pulling), and a cache saved now would be
  # an exact hit that is never saved again.
  if ! grep -q '^public\.ecr\.aws/supabase/postgres:' <<< "$images"; then echo "the stack's images are not here; keeping none"; return 0; fi
  if [ -n "$jobs" ] && [ -n "$base" ] && docker image inspect "$base" > /dev/null 2>&1; then images="$images"$'\n'"$base"; fi
  [ -n "$images" ] || { echo "no images to keep"; return 0; }
  # shellcheck disable=SC2086
  docker save $images | zstd -T0 -3 -q -f -o "$archive"
  echo "kept $(echo "$images" | wc -l | tr -d ' ') images, $(du -h "$archive" | cut -f1)"
}

# Pull with retries: a rationed registry often lets the next try through.
pull() {
  local image="$1" wait
  for attempt in 1 2 3 4; do
    docker pull --quiet "$image" > /dev/null && return 0
    wait=$((15 * 2 ** attempt))
    echo "::warning::could not pull $image (attempt $attempt of 4); trying again in ${wait}s"
    sleep "$wait"
  done
  return 1
}

warm() {
  mirror
  signin
  local base egress
  base="$(base_image)"
  egress="$(egress_image)"
  # The build uses the base image when it is already here.
  if [ -n "$base" ] && ! docker image inspect "$base" > /dev/null 2>&1; then pull "$base"; fi
  # wrangler pulls this one itself on every start; having pulled it here, with retries, makes that pull a check of the digest.
  if [ -n "$egress" ]; then pull "$egress"; fi
}

# The slow half of the job container's image, its system packages: most of the 51 s that every ui-web shard
# waited for wrangler dev to start (the median, 2026-12-10). Docker keeps a layer by what made it, not by the files beside it
# or the image's name, so these lines of the Dockerfile built ahead are done when wrangler builds the whole of it. A
# failure here costs only that head start: wrangler builds them itself.
layers() {
  sed '/^COPY /,$d' "$dockerfile" | docker build --platform linux/amd64 --provenance=false --progress=plain - \
    || echo "::warning::could not build the job container's first layers ahead; wrangler builds them when it starts"
}

case "${1:-}" in
  key) key "${2:-}" ;;
  prefix) prefix ;;
  load) load ;;
  mirror) mirror ;;
  save) save "${2:-}" ;;
  warm) warm ;;
  layers) layers ;;
  *) echo "usage: ci-docker-images.sh key|prefix|load|save|mirror|warm|layers" >&2; exit 2 ;;
esac
