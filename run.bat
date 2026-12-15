@echo off
rem PC에서 시험할 때: 이 파일을 두 번 누른다.
cd /d %~dp0
python -m pip install -q aiohttp pillow
start "" http://localhost:8000/?console=A
start "" http://localhost:8000/?console=B
python server.py
pause
