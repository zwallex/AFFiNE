# syntax=docker/dockerfile:1.7

# Server image for the fork: the upstream server image with the fork's web and
# mobile frontends. The fork changes only frontend code, and the upstream server
# binary carries the license keys a self-built one would lack.

ARG BASE_IMAGE
FROM ${BASE_IMAGE}

# The canary base gives the frontend a date version (e.g. 2026.12.20-canary.903).
# The server accepts such client versions only in the canary namespace and
# otherwise rejects realtime requests and doc sync (UnsupportedClientVersion).
# A compose file can still override it.
ENV AFFINE_ENV=dev

# Keep the upstream admin panel, replace everything else in /app/static.
RUN find /app/static -mindepth 1 -maxdepth 1 ! -name admin -exec rm -rf {} +

COPY ./packages/frontend/apps/web/dist /app/static
COPY ./packages/frontend/apps/mobile/dist /app/static/mobile
