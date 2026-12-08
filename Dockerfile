FROM node:22-alpine
# NOTE: intentionally RUN-free — no apk add / mkdir. server.js creates DATA_DIR
# itself, and the SoloHost healthcheck uses busybox wget (present in alpine).
# Keeps the build working on hosts whose runtime cannot spawn containers.
WORKDIR /app
COPY server.js ./
COPY public ./public
COPY fixtures ./fixtures
ENV PORT=8080 DATA_DIR=/app/data
EXPOSE 8080
CMD ["node", "server.js"]
