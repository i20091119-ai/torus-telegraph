#!/usr/bin/env python3
"""토러스 전신국 서버.

하는 일
  1. web 폴더의 화면을 브라우저에 보여 준다.            http://localhost:8000
  2. 두 콘솔의 화면을 이어 준다(둘이 통신하기).          /ws
  3. 전신기(GPIO)를 누르고 떼는 신호를 화면에 보낸다.     config.json 의 "gpio"
  4. 종이 전보를 영수증 프린터로 찍는다.                 /print

실행:  python server.py            (PC에서 시험할 때도 같다)
필요:  pip install aiohttp pillow   (+ 프린터를 쓰면 python-escpos, 전신기를 쓰면 gpiozero)
"""
import asyncio
import json
import sys
import time
from pathlib import Path

from aiohttp import web, WSMsgType

ROOT = Path(__file__).resolve().parent
WEB = ROOT / "web"
PRINTED = ROOT / "printed"

DEFAULT = {
    "console": "A",            # 이 콘솔의 이름: A 또는 B
    "hub": "",                 # 두 콘솔을 잇는 서버 주소. 콘솔 A는 비워 두고, 콘솔 B에는 "ws://<콘솔 A 주소>:8000/ws"
    "port": 8000,
    "printerSide": "right",    # 프린터 상자가 놓인 쪽: 콘솔 A = right, 콘솔 B = left
    "showKeyButton": True,     # 화면에 '전신기' 버튼을 보일지(실물 전신기를 달면 false)
    "rotate": 0,               # 모니터를 뒤집어 달았으면 180
    "adminPin": "",            # 관리자 화면 번호(비우면 묻지 않음). 대기 화면 왼쪽 위를 3초 누르면 관리자 화면
    "idleSec": 60, "inviteSec": 20, "freeSec": 60, "freeOnlySec": 180,
    "gpio": None,              # 전신기를 연결한 GPIO 번호(예: 17). PC에서는 null
    "printer": None,           # 예: {"type": "usb", "vendor": "0x0419", "product": "0x3c00"} 또는 {"type": "win32", "name": "프린터 이름"}
    "printVia": "",            # 프린터가 다른 콘솔에 달려 있으면 그 콘솔 주소. 예: "http://192.168.0.10:8000"
    "paperWidth": 576,         # 80 mm 용지 = 576점
    "saveTickets": True,       # 찍은 전보 그림을 printed 폴더에 남길지(시험용)
}


def load_config():
    cfg = dict(DEFAULT)
    p = ROOT / "config.json"
    if p.exists():
        cfg.update(json.loads(p.read_text(encoding="utf-8")))
    return cfg


CFG = load_config()
clients = {}          # ws -> {"id": "A", "local": bool, "quiet": bool}


async def broadcast_presence():
    ids = [c["id"] for c in clients.values() if not c.get("quiet")]
    msg = json.dumps({"t": "presence", "ids": ids})
    for ws in list(clients):
        try:
            await ws.send_str(msg)
        except Exception:
            pass


async def ws_handler(request):
    ws = web.WebSocketResponse(heartbeat=20)
    await ws.prepare(request)
    try:
        async for m in ws:
            if m.type != WSMsgType.TEXT:
                continue
            try:
                data = json.loads(m.data)
            except ValueError:
                continue
            if data.get("t") == "hello":
                clients[ws] = {"id": str(data.get("id", "?")), "local": bool(data.get("local")), "quiet": bool(data.get("quiet"))}
                await broadcast_presence()
            elif data.get("to") == "peer" and ws in clients:
                data["from"] = clients[ws]["id"]
                out = json.dumps(data)
                for other, info in list(clients.items()):
                    if other is not ws and not info.get("quiet") and info["id"] != clients[ws]["id"]:
                        try:
                            await other.send_str(out)
                        except Exception:
                            pass
    finally:
        clients.pop(ws, None)
        await broadcast_presence()
    return ws


async def send_key(down):
    msg = json.dumps({"t": "key", "down": down})
    for ws, info in list(clients.items()):
        if info.get("local"):
            try:
                await ws.send_str(msg)
            except Exception:
                pass


def start_gpio(loop):
    pin = CFG.get("gpio")
    if pin is None:
        return
    try:
        from gpiozero import Button
    except Exception as e:                       # PC에서는 없다
        print("전신기(GPIO)를 쓸 수 없음:", e)
        return
    key = Button(int(pin), pull_up=True, bounce_time=0.008)
    key.when_pressed = lambda: asyncio.run_coroutine_threadsafe(send_key(True), loop)
    key.when_released = lambda: asyncio.run_coroutine_threadsafe(send_key(False), loop)
    start_gpio.key = key                          # 지워지지 않게 붙들어 둔다
    print(f"전신기: GPIO{pin}")


# ───────── 종이 전보 ─────────
FONT_NAMES = ["malgunbd.ttf", "malgun.ttf", "NanumGothicBold.ttf", "NanumGothic.ttf", "NotoSansCJK-Bold.ttc", "NotoSansCJK-Regular.ttc",
              "/usr/share/fonts/truetype/nanum/NanumGothicBold.ttf", "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc",
              "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc", "C:/Windows/Fonts/malgunbd.ttf"]


def font(size):
    from PIL import ImageFont
    for name in FONT_NAMES:
        try:
            return ImageFont.truetype(name, size)
        except Exception:
            continue
    return ImageFont.load_default()


def wrap(draw, text, fnt, width):
    lines, cur = [], ""
    for ch in text:
        if draw.textlength(cur + ch, font=fnt) > width and cur:
            lines.append(cur)
            cur = ch.lstrip()
        else:
            cur += ch
    if cur:
        lines.append(cur)
    return lines


def render_ticket(tk):
    """전보 내용을 흑백 그림으로 만든다(프린터에는 그림으로 보낸다 — 한글 글꼴 문제를 피한다)."""
    from PIL import Image, ImageDraw
    W = int(CFG["paperWidth"])
    img = Image.new("L", (W, 1600), 255)
    d = ImageDraw.Draw(img)
    M = 24
    y = 20
    f_head, f_body, f_big = font(40), font(24), font(64)
    lines = tk.get("lines", [])
    if lines:
        w = d.textlength(lines[0], font=f_head)
        d.text(((W - w) / 2, y), lines[0], font=f_head, fill=0)
        y += 62
    for ln in lines[1:]:
        for part in wrap(d, ln, f_body, W - 2 * M):
            d.text((M, y), part, font=f_body, fill=0)
            y += 34
    y += 10
    d.line((M, y, W - M, y), fill=0, width=3)
    y += 26
    kind = tk.get("kind")
    if kind == "morse":
        R, GAP, LGAP, WGAP = 26, 12, 40, 70
        x = M
        prev = None
        for u in tk.get("units", []):
            width = sum(R if c == "." else R * 3 for c in u["code"]) + GAP * (len(u["code"]) - 1)
            extra = 0 if prev is None else (WGAP if u.get("word") != prev else LGAP)
            if x + extra + width > W - M:
                x, y, extra = M, y + R + 34, 0
            x += extra
            for c in u["code"]:
                if c == ".":
                    d.ellipse((x, y, x + R, y + R), fill=0)
                    x += R + GAP
                else:
                    d.rounded_rectangle((x, y, x + R * 3, y + R), radius=R // 2, fill=0)
                    x += R * 3 + GAP
            x -= GAP
            prev = u.get("word")
        y += R + 30
    elif kind == "tap":                              # 두드림 수만큼 점을 찍는다(숫자로 적으면 답이 그대로 보인다)
        R, GAP, PGAP, PAD, LGAP = 20, 7, 30, 12, 18    # 점 크기, 점 사이, 줄·칸 묶음 사이, 테두리 안쪽, 글자 사이
        x = M
        for i, u in enumerate(tk.get("units", [])):
            inner = sum(n * R + (n - 1) * GAP for n in u["code"]) + PGAP * (len(u["code"]) - 1)
            width = inner + 2 * PAD
            if i and x + width > W - M:
                x, y = M, y + R + 2 * PAD + 14
            d.rounded_rectangle((x, y, x + width, y + R + 2 * PAD), radius=14, outline=0, width=3)   # 글자 하나 = 테두리 하나
            cx = x + PAD
            for n in u["code"]:
                for _ in range(n):
                    d.ellipse((cx, y + PAD, cx + R, y + PAD + R), fill=0)
                    cx += R + GAP
                cx += PGAP - GAP
            x += width + LGAP
        y += R + 2 * PAD + 26
    else:
        text = " ".join(tk.get("text", ""))
        w = d.textlength(text, font=f_big)
        d.text(((W - w) / 2, y), text, font=f_big, fill=0)
        y += 90
        if tk.get("k"):
            k = f"{tk['k']}칸"
            w = d.textlength(k, font=f_head)
            d.text(((W - w) / 2, y), k, font=f_head, fill=0)
            y += 62
    d.line((M, y, W - M, y), fill=0, width=3)
    y += 20
    for ln in tk.get("foot", []):
        for part in wrap(d, ln, f_body, W - 2 * M):
            d.text((M, y), part, font=f_body, fill=0)
            y += 34
    return img.crop((0, 0, W, y + 30))


PRINT_ERROR = ""                                     # 마지막 인쇄 실패 까닭(관리자 화면에 보인다)


def find_usb_printer():
    """USB에 꽂힌 프린터(인터페이스 종류 7)를 찾는다. 없으면 None.
    돌려주는 것: 제조사 번호, 제품 번호, 보내는 통로(out_ep), 받는 통로(in_ep). 통로 번호는 프린터마다 다르다."""
    import usb.core
    import usb.util
    for d in usb.core.find(find_all=True):
        try:
            for cfg in d:
                for intf in cfg:
                    if intf.bInterfaceClass != 7:
                        continue
                    out_ep = in_ep = None
                    for ep in intf:
                        if usb.util.endpoint_type(ep.bmAttributes) != usb.util.ENDPOINT_TYPE_BULK:
                            continue
                        if usb.util.endpoint_direction(ep.bEndpointAddress) == usb.util.ENDPOINT_OUT:
                            out_ep = out_ep or ep.bEndpointAddress
                        else:
                            in_ep = in_ep or ep.bEndpointAddress
                    if out_ep is not None:
                        return {"vendor": d.idVendor, "product": d.idProduct, "out_ep": out_ep, "in_ep": in_ep or 0x82}
        except Exception:
            continue
    return None


def send_to_printer(img):
    """프린터로 보낸다. 프린터가 없거나 실패하면 False. 실패 까닭은 PRINT_ERROR 에 남긴다."""
    global PRINT_ERROR
    p = CFG.get("printer")
    if not p:
        PRINT_ERROR = "프린터 설정 없음"
        return False
    try:
        if p.get("type") == "usb":
            from escpos.printer import Usb
            found = find_usb_printer()
            if str(p.get("vendor", "auto")) == "auto":       # 번호를 적지 않으면 꽂힌 프린터를 찾아 쓴다
                if not found:
                    PRINT_ERROR = "USB 프린터를 찾지 못함(전원·선 확인)"
                    print("인쇄 실패:", PRINT_ERROR)
                    return False
                vid, pid = found["vendor"], found["product"]
            else:
                vid, pid = int(str(p["vendor"]), 16), int(str(p["product"]), 16)
            eps = {}
            if found and (found["vendor"], found["product"]) == (vid, pid):
                eps = {"out_ep": found["out_ep"], "in_ep": found["in_ep"]}
            if "out_ep" in p:
                eps["out_ep"] = int(str(p["out_ep"]), 16)
            if "in_ep" in p:
                eps["in_ep"] = int(str(p["in_ep"]), 16)
            dev = Usb(vid, pid, **eps)
        elif p.get("type") == "serial":
            from escpos.printer import Serial
            dev = Serial(p["port"], baudrate=int(p.get("baud", 9600)))
        elif p.get("type") == "network":
            from escpos.printer import Network
            dev = Network(p["host"])
        elif p.get("type") == "win32":
            from escpos.printer import Win32Raw
            dev = Win32Raw(p["name"])
            dev.open()
        else:
            PRINT_ERROR = "모르는 프린터 종류"
            return False
        dev.image(img.convert("1"))
        dev.cut()
        dev.close()
        PRINT_ERROR = ""
        return True
    except Exception as e:
        PRINT_ERROR = f"{type(e).__name__}: {e}"
        print("인쇄 실패:", PRINT_ERROR)
        return False


async def print_handler(request):
    try:
        tk = await request.json()
        if CFG.get("printVia") and not CFG.get("printer"):      # 프린터가 달린 콘솔에 대신 찍어 달라고 한다
            from aiohttp import ClientSession, ClientTimeout
            async with ClientSession(timeout=ClientTimeout(total=6)) as s:
                async with s.post(CFG["printVia"].rstrip("/") + "/print", json=tk) as r:
                    return web.json_response(await r.json())
        img = await asyncio.get_running_loop().run_in_executor(None, render_ticket, tk)
        if CFG.get("saveTickets"):
            PRINTED.mkdir(exist_ok=True)
            img.save(PRINTED / f"ticket-{time.strftime('%Y%m%d-%H%M%S')}.png")
        ok = await asyncio.get_running_loop().run_in_executor(None, send_to_printer, img)
        return web.json_response({"ok": ok})
    except Exception as e:
        print("전보 만들기 실패:", e)
        return web.json_response({"ok": False, "error": str(e)})


def my_ips():
    import socket
    out = []
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("10.255.255.255", 1))
        out.append(s.getsockname()[0])
        s.close()
    except Exception:
        pass
    return out


def app_version():                                     # git 으로 받은 폴더면 판 표시(날짜 + 짧은 번호)
    try:
        import subprocess
        r = subprocess.run(["git", "log", "-1", "--format=%cd %h", "--date=format:%Y-%m-%d %H:%M"],
                           cwd=str(ROOT), capture_output=True, text=True, timeout=3)
        return r.stdout.strip() if r.returncode == 0 else ""
    except Exception:
        return ""


async def status_handler(request):                   # 관리자 화면이 읽는다
    try:
        import escpos  # noqa: F401
        has_escpos = True
    except Exception:
        has_escpos = False
    prn = CFG.get("printer")
    return web.json_response({
        "console": CFG["console"], "port": int(CFG["port"]), "ips": my_ips(),
        "printer": (prn.get("type") if prn else None), "printVia": CFG.get("printVia") or "", "escpos": has_escpos,
        "gpio": CFG.get("gpio"), "gpioOk": hasattr(start_gpio, "key"),
        "clients": [c["id"] for c in clients.values()],
        "version": app_version(),
        "printError": PRINT_ERROR,
    })


async def kiosk_stop_handler(request):               # 관리자 화면의 '바탕화면으로 나가기'. 이 기기에서 누른 것만 받는다
    if request.remote not in ("127.0.0.1", "::1"):
        return web.json_response({"ok": False}, status=403)
    import subprocess
    subprocess.Popen("sleep 0.3; pkill -f start-kiosk.sh; pkill -f chromium", shell=True)
    return web.json_response({"ok": True})


async def config_handler(request):
    keys = ["console", "hub", "printerSide", "showKeyButton", "rotate", "adminPin", "idleSec", "inviteSec", "freeSec", "freeOnlySec"]
    return web.json_response({k: CFG[k] for k in keys})


async def index(request):
    return web.FileResponse(WEB / "index.html")


@web.middleware
async def no_cache(request, handler):
    resp = await handler(request)
    resp.headers["Cache-Control"] = "no-store"
    return resp


def main():
    try:
        sys.stdout.reconfigure(line_buffering=True)      # 기록(journalctl)에 바로 남게
    except Exception:
        pass
    app = web.Application(middlewares=[no_cache])
    app.router.add_get("/", index)
    app.router.add_get("/config", config_handler)
    app.router.add_get("/status", status_handler)
    app.router.add_get("/ws", ws_handler)
    app.router.add_post("/print", print_handler)
    app.router.add_post("/kiosk/stop", kiosk_stop_handler)
    app.router.add_static("/", WEB)

    async def on_start(app):
        start_gpio(asyncio.get_running_loop())

    app.on_startup.append(on_start)
    port = int(CFG["port"])
    print(f"토러스 전신국 — 콘솔 {CFG['console']}  http://localhost:{port}")
    web.run_app(app, host="0.0.0.0", port=port, print=None)


if __name__ == "__main__":
    if sys.platform == "win32":
        asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())
    main()
