# -*- coding: utf-8 -*-
"""
مشغّل الجسر الصامت: يشغّل hikvision_bridge.py بدون أي نافذة،
ويعيد تشغيله تلقائياً لو توقف. السجل في bridge.log بجانب هذا الملف.
يُشغَّل عبر pythonw.exe (من install_autostart.bat) فلا تظهر نافذة سوداء.
"""
import os
import subprocess
import sys
import time
from datetime import datetime

HERE = os.path.dirname(os.path.abspath(__file__))
LOG_FILE = os.path.join(HERE, "bridge.log")
NO_WINDOW = 0x08000000 if os.name == "nt" else 0   # CREATE_NO_WINDOW
EXIT_ALREADY_RUNNING = 3                            # الجسر يعمل بالفعل (المنفذ مشغول)


def rlog(msg):
    try:
        with open(LOG_FILE, "a", encoding="utf-8") as f:
            f.write(f"{datetime.now().strftime('%Y-%m-%d %H:%M:%S')} [runner] {msg}\n")
    except Exception:
        pass


def main():
    os.chdir(HERE)
    env = dict(os.environ, PYTHONUTF8="1", PYTHONIOENCODING="utf-8")
    exe = sys.executable
    devnull = open(os.devnull, "r+")

    # مكتبة requests مطلوبة — نثبّتها تلقائياً لو غابت
    ok = subprocess.call([exe, "-c", "import requests"], env=env, creationflags=NO_WINDOW,
                         stdin=devnull, stdout=devnull, stderr=devnull) == 0
    if not ok:
        rlog("تثبيت مكتبة requests ...")
        subprocess.call([exe, "-m", "pip", "install", "requests"], env=env, creationflags=NO_WINDOW,
                        stdin=devnull, stdout=devnull, stderr=devnull)

    rlog("بدء المشغّل")
    while True:
        logf = open(LOG_FILE, "a", encoding="utf-8", buffering=1)
        try:
            code = subprocess.call([exe, os.path.join(HERE, "hikvision_bridge.py")], cwd=HERE, env=env,
                                   creationflags=NO_WINDOW, stdin=devnull, stdout=devnull, stderr=logf)
        finally:
            logf.close()
        if code == EXIT_ALREADY_RUNNING:
            rlog("الجسر يعمل بالفعل — إنهاء هذا المشغّل")
            return
        rlog(f"توقف الجسر (كود {code}) — إعادة التشغيل بعد 10 ثوانٍ")
        time.sleep(10)


if __name__ == "__main__":
    main()
