#!/usr/bin/env python3
"""构建期下载 embedding 模型文件（tokenizer + onnx 权重）。

国内直连 huggingface.co 基本不通，默认走 hf-mirror。
下载失败会重试；三次都失败就让构建失败——静默产出一个没有模型的镜像，
只会把问题推到运行时的上传请求上，更难定位。
"""

import os
import sys
import time
import urllib.request

REPO = os.environ.get("MODEL_REPO", "Xenova/bge-small-zh-v1.5")
ENDPOINT = os.environ.get("HF_ENDPOINT", "https://hf-mirror.com").rstrip("/")
DEST = os.environ.get("MODEL_DIR", "/app/model")
FILES = ["config.json", "tokenizer.json", "tokenizer_config.json", "onnx/model.onnx"]


def download(rel_path: str) -> None:
    url = f"{ENDPOINT}/{REPO}/resolve/main/{rel_path}"
    target = os.path.join(DEST, os.path.basename(rel_path))
    if os.path.exists(target) and os.path.getsize(target) > 0:
        print(f"[download] 已存在，跳过 {target}", flush=True)
        return

    last_err = None
    for attempt in range(1, 4):
        try:
            t0 = time.time()
            print(f"[download] ({attempt}/3) {url}", flush=True)
            req = urllib.request.Request(url, headers={"User-Agent": "summer-checkin-embedding/1.0"})
            with urllib.request.urlopen(req, timeout=180) as resp, open(target, "wb") as fh:
                total = 0
                while True:
                    chunk = resp.read(1024 * 256)
                    if not chunk:
                        break
                    fh.write(chunk)
                    total += len(chunk)
            print(
                f"[download] ✅ {os.path.basename(target)} {total / 1024 / 1024:.1f}MB "
                f"{time.time() - t0:.1f}s",
                flush=True,
            )
            return
        except Exception as exc:  # noqa: BLE001 - 构建脚本，任何异常都重试
            last_err = exc
            print(f"[download] ❌ {rel_path}: {exc}", flush=True)
            if os.path.exists(target):
                os.remove(target)
            time.sleep(2 * attempt)
    raise SystemExit(f"[download] 放弃 {rel_path}: {last_err}")


def main() -> None:
    os.makedirs(DEST, exist_ok=True)
    print(f"[download] repo={REPO} endpoint={ENDPOINT} dest={DEST}", flush=True)
    for rel in FILES:
        download(rel)
    print("[download] 全部完成", flush=True)


if __name__ == "__main__":
    main()
