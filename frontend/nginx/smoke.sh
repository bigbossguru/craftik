#!/bin/sh
# Smoke test of the built site container (CI): run it, ask for what a browser needs, check the
# types and headers nginx sends. Usage: frontend/nginx/smoke.sh <image>
set -eu
image="$1"
id=$(docker run -d --rm --add-host api:127.0.0.1 -p 127.0.0.1:18080:8080 "$image")
trap 'docker stop "$id" >/dev/null' EXIT
for _ in $(seq 30); do curl -fs -o /dev/null http://127.0.0.1:18080/ && break; sleep 1; done

fail() { echo "FAIL: $*"; exit 1; }
head() { curl -fsI "http://127.0.0.1:18080$1"; }
expect() { head "$1" | grep -qi "$2" || fail "$1: no '$2'"; }

expect / "content-type: text/html"
expect / "content-security-policy: default-src 'self'"
head / | grep -qi "'unsafe-eval'" && fail "/: pages must not allow eval"
expect /gif "content-type: text/html"
expect /opencv.mjs "content-type: text/javascript"
expect /pdf.worker.min.mjs "content-type: text/javascript"
worker=$(docker exec "$id" sh -c 'ls /usr/share/nginx/html/_next/static/chunks | grep "^turbopack-worker-" | head -1')
expect "/_next/static/chunks/$worker" "'unsafe-eval'"
[ "$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:18080/_headers)" = 404 ] || fail "_headers is served"
[ "$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:18080/no-such-page)" = 404 ] || fail "no 404"
echo "site container OK"
