# Le site et le back-office, servis par Caddy, qui relaie aussi l'API.
FROM node:24-alpine AS build
WORKDIR /src
COPY site/package.json site/package-lock.json site/
RUN cd site && npm ci --no-audit --no-fund
COPY backoffice/package.json backoffice/package-lock.json backoffice/
RUN cd backoffice && npm ci --no-audit --no-fund
COPY site site
COPY backoffice backoffice
RUN cd site && npm run build && cd ../backoffice && npm run build

FROM caddy:2-alpine
COPY deploiement/Caddyfile deploiement/acces-*.caddy /etc/caddy/
COPY --from=build /src/site/dist/site/browser /srv/site
COPY --from=build /src/backoffice/dist/backoffice/browser /srv/admin
