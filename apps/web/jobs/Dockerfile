# The job runner's image (docs/server-jobs.md, decisions.md 141): Node 24
# and one bundle per server job, built by scripts/build-jobs.mjs before each
# deploy into dist/ beside this file. No npm package is installed here: the
# image never holds the dependency tree beside the service key. The system
# packages are psql, which the v2 import reads people's names with
# (server/v2.ts, V2_DATABASE_URL), and ffmpeg, which turns v2's MP3 and WebM
# files into M4A (server/audioConvert.ts, decisions.md 94). The JobRunner
# Durable Object (apps/web/worker/jobs.ts) starts a job by naming its bundle
# as the entrypoint and passes the database URL and key as environment.
# The Node version is the repository's .node-version, held equal by
# scripts/toolchain.test.ts (decisions.md 247). The digest after it is the
# image that tag named when it was pinned: a tag its publisher moves cannot
# reach a container that holds the database key. Dependabot (docker, weekly)
# moves the tag and the digest together.
FROM node:24.24.0-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8
RUN apt-get update && apt-get install -y --no-install-recommends postgresql-client ffmpeg && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY dist/ ./
# Node's heap on a standard-1 instance (4 GiB): room for Santhali's fold
# (about 850 MB, decisions.md 103) and for what the cut will add. This holds
# for a plain docker run; the job runner starts a container with its own
# environment, which replaces this, so it passes the same limit itself
# (apps/web/worker/jobsModel.ts HEAP_LIMIT_MB).
ENV NODE_OPTIONS=--max-old-space-size=3072
USER node
CMD ["node", "projections.mjs"]
