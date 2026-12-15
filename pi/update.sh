#!/bin/bash
# 토러스 전신국 — 켤 때 새 판 받기. 서버가 뜨기 직전에 한 번 돈다(torus-server.service 의 ExecStartPre).
# 이 폴더가 git 으로 받은 폴더일 때만 동작한다. 인터넷이 없거나 받다가 실패하면 지금 판으로 그대로 뜬다.
# config.json, printed/, .venv 는 저장소에 없으므로 건드리지 않는다. 기록: update.log
APP="$(cd "$(dirname "$0")/.." && pwd)"
cd "$APP" || exit 0
LOG="$APP/update.log"
say() { echo "$(date '+%F %T') $*" >> "$LOG"; }
[ -d .git ] || exit 0
tail -n 200 "$LOG" > "$LOG.tmp" 2>/dev/null && mv "$LOG.tmp" "$LOG"

BR="$(git rev-parse --abbrev-ref HEAD 2>/dev/null)"; [ -n "$BR" ] && [ "$BR" != "HEAD" ] || BR=main
OLD="$(git rev-parse HEAD 2>/dev/null)"
ok=0
for i in 1 2 3 4 5 6; do                           # 켠 직후에는 와이파이가 아직 안 붙었을 수 있다(최대 약 1분)
  if timeout 20 git fetch --quiet origin "$BR" 2>>"$LOG"; then ok=1; break; fi
  sleep 5
done
if [ "$ok" != 1 ]; then say "받지 못함(인터넷 없음?) — 지금 판 유지 $OLD"; exit 0; fi
NEW="$(git rev-parse FETCH_HEAD)"
if [ "$OLD" = "$NEW" ]; then say "새 판 없음 $OLD"; exit 0; fi

git reset --hard --quiet "$NEW" 2>>"$LOG" || { say "바꾸지 못함 — 지금 판 유지"; exit 0; }
PY="$APP/.venv/bin/python"; [ -x "$PY" ] || PY=python3
if ! "$PY" -m py_compile server.py 2>>"$LOG" || [ ! -s web/app.js ] || [ ! -s web/data.js ] || [ ! -s web/index.html ]; then
  git reset --hard --quiet "$OLD"; say "새 판 $NEW 이 깨져 있음 — $OLD 로 되돌림"; exit 0
fi
if ! git diff --quiet "$OLD" "$NEW" -- requirements.txt 2>/dev/null; then
  timeout 120 "$APP/.venv/bin/pip" install --quiet -r requirements.txt >>"$LOG" 2>&1 || say "꾸러미 설치 실패(기존 꾸러미로 실행)"
fi
say "새 판으로 바꿈 $OLD -> $NEW"
exit 0
