#!/usr/bin/env python3
"""전원 버튼(파이 5 보드 J2)을 한 번 누르면 바로 정상 종료한다.
바탕화면이 띄우는 '종료할까요' 창을 기다리지 않는다. torus-powerkey.service 가 root 로 돌린다."""
import glob
import struct
import subprocess
import sys
import time

EV = struct.Struct("llHHi")          # 시각(초, 마이크로초), 종류, 번호, 값
EV_KEY, KEY_POWER = 1, 116


def find_device():
    for name_file in glob.glob("/sys/class/input/event*/device/name"):
        try:
            if open(name_file).read().strip() == "pwr_button":
                return "/dev/input/" + name_file.split("/")[4]
        except OSError:
            pass
    return None


def main():
    dev = None
    for _ in range(30):                # 켠 직후에는 장치가 아직 없을 수 있다
        dev = find_device()
        if dev:
            break
        time.sleep(1)
    if not dev:
        print("pwr_button 장치를 찾지 못함")
        return 1
    print("전원 버튼 장치:", dev)
    with open(dev, "rb", buffering=0) as f:
        while True:
            data = f.read(EV.size)
            if len(data) < EV.size:
                return 1
            _, _, etype, code, value = EV.unpack(data)
            if etype == EV_KEY and code == KEY_POWER and value == 1:
                print("전원 버튼 눌림 — 종료")
                subprocess.run(["systemctl", "poweroff"])
                return 0


if __name__ == "__main__":
    sys.exit(main())
