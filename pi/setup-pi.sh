#!/bin/bash
# 토러스 전신국 — 라즈베리파이 설치 (라즈베리파이 OS 데스크톱, 파이 5 기준)
# 사용:  bash pi/setup-pi.sh A        ← 콘솔 A
#        bash pi/setup-pi.sh B        ← 콘솔 B
# 하는 일: 꾸러미 설치 → config.json 만들기 → 서버 자동 실행 등록 → 전체 화면 자동 실행 등록 → 화면 꺼짐 끄기 → (물어본 뒤) 랜 주소 고정
# 인터넷이 되는 상태에서 한 번 실행한다. 다시 실행해도 된다(config.json 은 덮어쓰지 않는다).
set -e
ROLE="${1:-}"
if [[ "$ROLE" != "A" && "$ROLE" != "B" ]]; then echo "사용법: bash pi/setup-pi.sh A   또는   bash pi/setup-pi.sh B"; exit 1; fi
APP="$(cd "$(dirname "$0")/.." && pwd)"
ME="$(id -un)"
IP_A=192.168.10.1
IP_B=192.168.10.2
GPIO_PIN=17

echo "== [1/6] 꾸러미 설치"
sudo apt-get update
sudo apt-get install -y python3-venv python3-aiohttp python3-pil python3-gpiozero python3-lgpio python3-usb fonts-noto-cjk curl
command -v chromium >/dev/null || command -v chromium-browser >/dev/null || sudo apt-get install -y chromium || sudo apt-get install -y chromium-browser || echo "   (크로미움 설치 실패 — 인터넷 연결 뒤 다시 실행)"
python3 -m venv --system-site-packages "$APP/.venv"
"$APP/.venv/bin/pip" install --quiet python-escpos || echo "   (python-escpos 설치 실패 — 프린터를 쓰려면 인터넷 연결 뒤 다시 실행)"

echo "== [2/6] config.json"
if [[ -f "$APP/config.json" ]]; then
  echo "   이미 있음 — 그대로 둠"
elif [[ "$ROLE" == "A" ]]; then
  cat > "$APP/config.json" <<JSON
{
  "console": "A",
  "hub": "",
  "printerSide": "right",
  "showKeyButton": false,
  "rotate": 180,
  "adminPin": "0000",
  "gpio": $GPIO_PIN,
  "printer": { "type": "usb", "vendor": "auto" },
  "paperWidth": 576
}
JSON
  echo "   만듦 (프린터는 USB로 꽂으면 자동으로 찾는다)"
else
  cat > "$APP/config.json" <<JSON
{
  "console": "B",
  "hub": "ws://$IP_A:8000/ws",
  "printerSide": "left",
  "showKeyButton": false,
  "rotate": 180,
  "adminPin": "0000",
  "gpio": $GPIO_PIN,
  "printer": { "type": "usb", "vendor": "auto" },
  "paperWidth": 576
}
JSON
  echo "   만듦"
fi

echo "== [3/6] 프린터 USB 권한"
echo 'SUBSYSTEM=="usb", ENV{ID_USB_INTERFACES}=="*:0701*", MODE="0666"' | sudo tee /etc/udev/rules.d/99-torus-printer.rules >/dev/null
sudo udevadm control --reload-rules || true

echo "== [4/6] 서버 자동 실행(꺼지면 다시 켜짐)"
sudo tee /etc/systemd/system/torus-server.service >/dev/null <<UNIT
[Unit]
Description=Torus Telegraph server
After=network-online.target
Wants=network-online.target

[Service]
User=$ME
WorkingDirectory=$APP
ExecStartPre=-/bin/bash $APP/pi/update.sh
TimeoutStartSec=180
ExecStart=$APP/.venv/bin/python $APP/server.py
Restart=always
RestartSec=2

[Install]
WantedBy=multi-user.target
UNIT
sudo systemctl daemon-reload
sudo systemctl enable --now torus-server.service

echo "== [5/6] 전체 화면 자동 실행 + 화면 꺼짐 끄기"
mkdir -p "$HOME/.config/autostart"
cat > "$HOME/.config/autostart/torus-kiosk.desktop" <<DESK
[Desktop Entry]
Type=Application
Name=Torus Telegraph
Exec=bash $APP/start-kiosk.sh
X-GNOME-Autostart-enabled=true
DESK
chmod +x "$APP/start-kiosk.sh"
sudo raspi-config nonint do_blanking 1 || echo "   (화면 꺼짐 설정은 '설정 > 화면'에서 직접 끈다)"

echo "== 전원 버튼(보드 J2): 한 번 누르면 바로 정상 종료"
sudo mkdir -p /etc/systemd/logind.conf.d
printf '[Login]\nHandlePowerKey=poweroff\nPowerKeyIgnoreInhibited=yes\n' | sudo tee /etc/systemd/logind.conf.d/torus-power.conf >/dev/null
sudo tee /etc/systemd/system/torus-powerkey.service >/dev/null <<UNIT
[Unit]
Description=Torus power button (one press = shutdown)

[Service]
ExecStart=/usr/bin/python3 $APP/pi/powerkey.py
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
UNIT
sudo systemctl daemon-reload
sudo systemctl enable --now torus-powerkey.service

echo "== [6/6] 랜 주소 고정"
MYIP=$IP_A; [[ "$ROLE" == "B" ]] && MYIP=$IP_B
echo "   두 콘솔을 랜선 하나로 바로 잇는다. 이 콘솔의 유선 랜 주소를 $MYIP 로 고정한다."
echo "   지금 유선 랜으로 인터넷을 쓰고 있다면 끊긴다(와이파이는 그대로)."
read -r -p "   고정할까? [y/N] " ans
if [[ "$ans" == "y" || "$ans" == "Y" ]]; then
  CON="$(nmcli -t -f NAME,TYPE con show | grep ethernet | head -1 | cut -d: -f1)"
  if [[ -n "$CON" ]]; then
    sudo nmcli con mod "$CON" ipv4.method manual ipv4.addresses "$MYIP/24" ipv4.gateway "" ipv4.never-default yes
    sudo nmcli con up "$CON" || true
    echo "   고정함: $CON = $MYIP"
  else
    echo "   유선 랜 연결을 찾지 못함 — 랜선을 꽂고 다시 실행"
  fi
else
  echo "   건너뜀 (나중에 이 스크립트를 다시 실행하면 된다)"
fi

echo
echo "끝. 확인: curl -s http://localhost:8000/status"
echo "다시 켜면 전체 화면으로 뜬다:  sudo reboot"
echo "관리자 화면: 대기 화면 왼쪽 위를 3초 누르기(번호 0000)"
