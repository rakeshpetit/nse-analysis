#!/bin/sh
# Builds the web app's image here, sends it to the server and restarts only that container.
# The server keeps the running image and the one before it.
#
#   deploy/ship-app.sh user@server              or set VPS_HOST
#   deploy/ship-app.sh user@server rollback     swaps back to the previous image
set -eu
cd "$(dirname "$0")/.."
target=${1:-${VPS_HOST:?usage: ship-app.sh user@server [rollback]}}
action=${2:-ship}
restart='cd /root/nginx && docker compose up -d --no-deps momo-screener'
image_id() { echo "\$(docker image inspect -f '{{.Id}}' momo-screener:$1 2>/dev/null || true)"; }

case $action in
ship)
  tag=$(git rev-parse --short HEAD)
  [ -z "$(git status --porcelain -- web package.json yarn.lock)" ] || tag=$tag-dirty
  docker build --platform linux/arm64 -f web/Dockerfile -t "momo-screener:$tag" .
  echo "Sending momo-screener:$tag"
  docker save "momo-screener:$tag" | gzip | ssh "$target" 'gunzip | docker load'
  ssh "$target" "set -eu
    current=$(image_id current)
    new=$(image_id "$tag")
    if [ -n \"\$current\" ] && [ \"\$current\" != \"\$new\" ]; then docker tag \"\$current\" momo-screener:previous; fi
    docker tag momo-screener:$tag momo-screener:current
    keep=\"$(image_id current) $(image_id previous)\"
    docker image ls momo-screener --format '{{.Tag}}' | while read -r old; do
      id=\$(docker image inspect -f '{{.Id}}' momo-screener:\$old)
      case \$keep in *\$id*) ;; *) docker rmi momo-screener:\$old ;; esac
    done
    $restart"
  ;;
rollback)
  ssh "$target" "set -eu
    current=$(image_id current)
    previous=$(image_id previous)
    [ -n \"\$previous\" ] || { echo 'No previous image' >&2; exit 1; }
    docker tag \"\$previous\" momo-screener:current
    docker tag \"\$current\" momo-screener:previous
    $restart"
  ;;
*)
  echo "Unknown action: $action" >&2
  exit 1
  ;;
esac
