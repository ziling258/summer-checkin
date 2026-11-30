#!/usr/bin/env python3
"""本地 Embedding 服务（OpenAI 兼容），供知识库 / 记忆向量化使用。

    POST /v1/embeddings   { "model": "...", "input": "文本" | ["文本", ...] }
    GET  /v1/models
    GET  /health

为什么要有这个服务：
    DeepSeek 没有 /v1/embeddings（返回 404），阿里云百炼的 key 也可能没配或额度耗尽，
    而知识库上传的第一环就是向量化——缺了它整条 RAG 链路（上传→检索→对话引用）直接断掉。
    这里用 onnxruntime 在容器内跑 BAAI/bge-small-zh-v1.5（512 维，中文优化），
    进程内推理、不需要任何外部 key、不产生调用费用。

关键约定：
    512 维向量一旦写进 documentchunk，换模型（例如换成 1024 维的通义向量）会让新旧向量
    维度不一致，余弦相似度一律返回 0，检索"不报错但什么都搜不到"。换模型必须清空知识库重建。
"""

from __future__ import annotations

import base64
import json
import os
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

MODEL_DIR = os.environ.get("MODEL_DIR", "/app/model")
MODEL_NAME = os.environ.get("EMBEDDING_MODEL_NAME", "bge-small-zh-v1.5")
MAX_SEQ_LEN = int(os.environ.get("MAX_SEQ_LEN", "512"))
MAX_BATCH = int(os.environ.get("EMBEDDING_MAX_BATCH", "16"))
PORT = int(os.environ.get("PORT", "8765"))
HOST = os.environ.get("HOST", "0.0.0.0")

# 服务状态：/health 表达的是「模型真的能出向量」，不是「进程起来了」
_state: dict[str, object] = {
    "ready": False,
    "error": None,
    "dim": 0,
    "model": MODEL_NAME,
    "loadingSince": time.time(),
}

_tokenizer: Tokenizer | None = None
_session: ort.InferenceSession | None = None

# onnxruntime 内部已有线程池，再让多个请求并发推理只会互相抢核；
# 个人知识库体量下串行排队最简单也最稳。
_infer_lock = threading.Lock()


def _load() -> None:
    global _tokenizer, _session
    t0 = time.time()
    try:
        tokenizer = Tokenizer.from_file(os.path.join(MODEL_DIR, "tokenizer.json"))
        tokenizer.enable_truncation(max_length=MAX_SEQ_LEN)
        tokenizer.enable_padding(pad_id=0, pad_token="[PAD]")

        session = ort.InferenceSession(
            os.path.join(MODEL_DIR, "model.onnx"),
            providers=["CPUExecutionProvider"],
        )
        _tokenizer, _session = tokenizer, session

        # 预热：首次推理包含内存分配 / 图优化，耗时远高于后续请求，放启动阶段消化
        vectors = _embed_raw(["预热文本"])
        _state["dim"] = len(vectors[0])
        _state["ready"] = True
        _state["error"] = None
        print(
            f"[embed] ✅ 模型就绪 {MODEL_NAME} dim={_state['dim']} "
            f"耗时 {time.time() - t0:.1f}s",
            flush=True,
        )
    except Exception as exc:  # noqa: BLE001 - 需要把失败原因暴露给 /health
        _state["error"] = str(exc)
        print(f"[embed] ❌ 模型加载失败: {exc}", flush=True)


def _embed_raw(texts: list[str]) -> list[list[float]]:
    """文本 → CLS 池化 + L2 归一化后的向量。"""
    assert _tokenizer is not None and _session is not None

    encodings = _tokenizer.encode_batch(texts)
    input_ids = np.array([e.ids for e in encodings], dtype=np.int64)
    attention_mask = np.array([e.attention_mask for e in encodings], dtype=np.int64)

    feed = {"input_ids": input_ids, "attention_mask": attention_mask}
    input_names = {i.name for i in _session.get_inputs()}
    if "token_type_ids" in input_names:
        feed["token_type_ids"] = np.zeros_like(input_ids)

    outputs = _session.run(None, feed)
    hidden = outputs[0]  # [batch, seq, hidden]

    # bge 系列官方推荐 CLS pooling；normalize 后余弦相似度等价于点积
    cls = hidden[:, 0, :].astype(np.float32)
    norms = np.linalg.norm(cls, axis=1, keepdims=True)
    norms[norms == 0] = 1.0
    return (cls / norms).tolist()


def embed(texts: list[str]) -> list[list[float]]:
    assert _tokenizer is not None
    results: list[list[float]] = []
    with _infer_lock:
        for i in range(0, len(texts), MAX_BATCH):
            results.extend(_embed_raw(texts[i : i + MAX_BATCH]))
    return results


class Handler(BaseHTTPRequestHandler):
    server_version = "summer-checkin-embedding/1.0"
    protocol_version = "HTTP/1.1"

    # ---- 工具 ----
    def _json(self, status: int, payload: dict) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _err(self, status: int, message: str, err_type: str = "invalid_request_error") -> None:
        self._json(status, {"error": {"message": message, "type": err_type}})

    def log_message(self, fmt: str, *args) -> None:
        # 只在有明显异常时才打访问日志，避免每次上传刷屏
        pass

    # ---- 路由 ----
    def do_GET(self) -> None:  # noqa: N802 - BaseHTTPRequestHandler 约定
        path = self.path.split("?", 1)[0]
        if path in ("/health", "/healthz"):
            if _state["ready"]:
                self._json(200, {"ok": True, **_state})
            else:
                # 模型仍在加载 / 加载失败：返回 503，让 compose healthcheck 保持不健康
                self._json(503, {"ok": False, **_state})
            return
        if path == "/v1/models":
            self._json(
                200,
                {"object": "list", "data": [{"id": MODEL_NAME, "object": "model", "owned_by": "local"}]},
            )
            return
        self._err(404, f"not found: {path}")

    def do_POST(self) -> None:  # noqa: N802
        path = self.path.split("?", 1)[0]
        if path != "/v1/embeddings":
            self._err(404, f"not found: {path}")
            return

        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            self._err(400, "invalid Content-Length")
            return
        if length <= 0 or length > 16 * 1024 * 1024:
            self._err(400, "empty or too large request body")
            return

        try:
            body = json.loads(self.rfile.read(length).decode("utf-8"))
        except Exception as exc:  # noqa: BLE001
            self._err(400, f"invalid JSON body: {exc}")
            return

        raw_input = body.get("input")
        if isinstance(raw_input, str):
            texts = [raw_input]
        elif isinstance(raw_input, list) and all(isinstance(t, str) for t in raw_input):
            texts = raw_input
        else:
            self._err(400, "input is required (string or string[])")
            return

        if not texts:
            self._err(400, "input must not be empty")
            return
        if len(texts) > 512:
            self._err(400, "input batch too large (max 512)")
            return

        if not _state["ready"]:
            load_failed = bool(_state["error"])
            self._json(
                503,
                {
                    "error": {
                        "message": _state["error"] or "model still loading",
                        "type": "server_error" if load_failed else "service_unavailable",
                    }
                },
            )
            return

        # OpenAI Node SDK v6 默认带 encoding_format=base64（为了省带宽），
        # 然后把返回的字符串按 little-endian float32 解码。这里必须照做：
        # 若无视该字段直接返回 JSON 数字数组，SDK 会把数组当字节流处理，
        # 512 个 float 被误解成 128 个 0——向量全零，检索静默失效。
        encoding_format = body.get("encoding_format") or "float"

        try:
            t0 = time.time()
            vectors = embed(texts)
            chars = sum(len(t) for t in texts)
            print(
                f"[embed] {len(texts)} 条 / {chars} 字 → dim={len(vectors[0])} "
                f"fmt={encoding_format} {int((time.time() - t0) * 1000)}ms",
                flush=True,
            )

            def encode(vec: list[float]) -> object:
                if encoding_format == "base64":
                    return base64.b64encode(
                        np.asarray(vec, dtype="<f4").tobytes()
                    ).decode("ascii")
                return vec

            self._json(
                200,
                {
                    "object": "list",
                    "data": [
                        {"object": "embedding", "index": i, "embedding": encode(vec)}
                        for i, vec in enumerate(vectors)
                    ],
                    "model": MODEL_NAME,
                    # 仅为兼容 OpenAI 响应结构，调用方不据此计费
                    "usage": {"prompt_tokens": chars, "total_tokens": chars},
                },
            )
        except Exception as exc:  # noqa: BLE001
            print(f"[embed] ❌ 推理失败: {exc}", flush=True)
            self._err(500, str(exc), "server_error")


def main() -> None:
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    server.daemon_threads = True
    print(
        f"[embed] listening on {HOST}:{PORT} model={MODEL_NAME} "
        f"max_seq={MAX_SEQ_LEN} batch={MAX_BATCH}",
        flush=True,
    )
    # 后台加载模型，不阻塞端口监听：health 在 ready 之前返回 503
    threading.Thread(target=_load, name="model-loader", daemon=True).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
