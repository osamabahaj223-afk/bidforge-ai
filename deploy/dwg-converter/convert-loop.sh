#!/bin/sh
# DWG to DXF converter for BidForge AI. Runs in its own container (target dwg-converter in
# deploy/Dockerfile) with no network, a read-only file system and no Linux capabilities.
#
# The app drops a drawing as SPOOL/in/<id>.dwg (written as .part and renamed, so it is never half
# written). This loop converts it with LibreDWG's dwg2dxf under per-file limits and writes
# SPOOL/out/<id>.dxf, or SPOOL/out/<id>.err when it cannot. It touches SPOOL/heartbeat every
# second so the app knows the converter is running.
#
# LibreDWG is free software under the GNU GPL version 3 (see /opt/libredwg/COPYING). Its source
# code is in this image at /opt/libredwg/source.
set -u

SPOOL="${SPOOL_DIR:-/spool}"
TIME_LIMIT="${DWG_TIME_LIMIT_SECONDS:-120}"
MEMORY_LIMIT="${DWG_MEMORY_LIMIT_BYTES:-1500000000}"
OUTPUT_LIMIT="${DWG_OUTPUT_LIMIT_BYTES:-209715200}"

umask 077
mkdir -p "$SPOOL/in" "$SPOOL/out" "$SPOOL/work"
echo "dwg-converter: watching $SPOOL ($(dwg2dxf --version 2>&1 | head -n 1))"

while :; do
  touch "$SPOOL/heartbeat"
  for f in "$SPOOL"/in/*.dwg; do
    [ -f "$f" ] || continue
    id=$(basename "$f" .dwg)
    # Only ids the app makes (hex) are accepted; anything else is dropped.
    case "$id" in
      '' | *[!0-9a-f]*) rm -f "$f"; continue ;;
    esac
    work="$SPOOL/work/$id"
    mv "$f" "$work.dwg" 2>/dev/null || continue
    # Per file: wall-clock limit, address-space (memory) limit, largest file it may write, few
    # open files, no core dumps. Output is not logged, so drawing content never reaches logs.
    timeout -k 5 "$TIME_LIMIT" \
      prlimit --as="$MEMORY_LIMIT" --fsize="$OUTPUT_LIMIT" --nofile=64 --core=0 -- \
      dwg2dxf -y -o "$work.dxf" "$work.dwg" >/dev/null 2>&1
    status=$?
    if [ -s "$work.dxf" ]; then
      mv "$work.dxf" "$SPOOL/out/$id.dxf.part" && mv "$SPOOL/out/$id.dxf.part" "$SPOOL/out/$id.dxf"
      echo "dwg-converter: $id converted (exit $status)"
    else
      : > "$SPOOL/out/$id.err"
      echo "dwg-converter: $id failed (exit $status)"
    fi
    rm -f "$work.dwg" "$work.dxf"
  done
  # Results the app never collected (it gave up or restarted) are removed after 10 minutes.
  find "$SPOOL/out" "$SPOOL/work" -type f -mmin +10 -delete 2>/dev/null
  sleep 1
done
