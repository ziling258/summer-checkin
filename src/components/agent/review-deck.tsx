"use client";
import { useRef, useState } from "react";
import { toast } from "sonner";
import type { reviewCards } from "@/lib/review-cards";
export function ReviewDeck({ source }: { source: string }) {
  const modal = useRef<HTMLDialogElement>(null);
  const [cards, setCards] = useState<ReturnType<typeof reviewCards>>([]);
  const [index, select] = useState(0);
  const [show, flip] = useState(false);
  const [answer, type] = useState("");
  const [score, setScore] = useState(0);
  function next(n: number) {
    select(n);
    type("");
    flip(false);
    if (!n) setScore(0);
  }
  async function open() {
    try {
      const res = await fetch("/api/knowledge/review?source=" + encodeURIComponent(source));
      if (!res.ok) throw Error();
      const data = await res.json();
      if (!data.cards.length) return toast.info("没有找到合适的句子，请增加一些定义或说明");
      setCards(data.cards);
      next(0);
      modal.current?.showModal();
    } catch {
      toast.error("读取笔记失败");
    }
  }
  const card = cards[index];
  const correct = card && answer.trim().toLowerCase() === card.answer.toLowerCase();
  return (
    <>
      <button className="text-xs text-primary" onClick={() => void open()}>
        自测
      </button>
      <dialog ref={modal} className="study-dialog" onClick={(e) => e.stopPropagation()}>
        <p className="truncate text-xs opacity-70">{source} · 原文填空</p>
        {card ? (
          <>
            <p className="mt-3 text-sm">
              {index + 1} / {cards.length}
            </p>
            <p className="my-5 leading-relaxed">{card.front}</p>
            {show ? (
              <p className="rounded-lg bg-white/10 p-4">
                {correct ? "回答正确" : "参考答案"} · {card.answer}
              </p>
            ) : (
              <input
                aria-label="自测答案"
                placeholder="写下答案，或直接翻卡"
                value={answer}
                onChange={(e) => type(e.target.value)}
              />
            )}
            <footer>
              <button onClick={() => modal.current?.close()}>退出</button>
              <button
                className="study-primary"
                onClick={() => {
                  if (show) {
                    if (correct) setScore((v) => v + 1);
                    next(index + 1);
                  } else flip(true);
                }}
              >
                {show ? "下一题" : "翻卡核对"}
              </button>
            </footer>
          </>
        ) : (
          <>
            <p className="my-6 text-lg">
              答对 {score} / {cards.length} 题
            </p>
            <footer>
              <button onClick={() => modal.current?.close()}>完成</button>
              <button onClick={() => next(0)}>再来一遍</button>
            </footer>
          </>
        )}
      </dialog>
    </>
  );
}
