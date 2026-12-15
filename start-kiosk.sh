#!/bin/bash
# 전체 화면으로 띄운다. 라즈베리파이에서는 pi/setup-pi.sh 가 자동 실행에 등록한다.
cd "$(dirname "$0")"
URL=http://localhost:8000
up() { curl -s -o /dev/null --max-time 1 "$URL/config"; }
for _ in $(seq 1 10); do up && break; sleep 1; done
if ! up; then                                   # 서버가 자동 실행으로 떠 있지 않으면 여기서 켠다
  if [[ -x .venv/bin/python ]]; then .venv/bin/python server.py & else python3 server.py & fi
  for _ in $(seq 1 15); do up && break; sleep 1; done
fi
BROWSER="$(command -v chromium || command -v chromium-browser)"
if [[ -z "$BROWSER" ]]; then echo "크로미움이 없음: sudo apt-get install -y chromium"; exit 1; fi
while true; do                                  # 브라우저가 꺼지면 다시 띄운다
  "$BROWSER" --kiosk --noerrdialogs --disable-infobars --disable-session-crashed-bubble --disable-pinch \
    --overscroll-history-navigation=0 --autoplay-policy=no-user-gesture-required --password-store=basic \
    --check-for-update-interval=31536000 "$URL"
  sleep 2
done
