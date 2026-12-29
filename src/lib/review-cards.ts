// 从笔记本身抽取定义或关键词，避免将笔记发往第三方。
export function reviewCards(text: string) {
  const cards: { front: string; answer: string; source: string }[] = [];
  const seen = new Set<string>();
  for (const line of text.replace(/\x60{3}[\s\S]*?\x60{3}/g, "").split(/[。！？\n]/)) {
    const source = line
      .replace(/^[#>\s*+\d.-]+/, "")
      .replace(/[*_\x60]/g, "")
      .trim();
    if (source.length < 6 || source.length > 240) continue;
    const definition = source.match(/^(.{2,30}?)(?:是指|指的是|是|[:：]| means | is )(.{3,})$/i);
    const answer = (
      definition?.[1] ?? source.match(/[a-zA-Z][\w-]{3,}|[\u4e00-\u9fff]{2,6}/)?.[0]
    )?.trim();
    if (!answer || answer.length === source.length || seen.has(answer)) continue;
    seen.add(answer);
    cards.push({ front: source.replaceAll(answer, "＿＿＿"), answer, source });
    if (cards.length === 18) break;
  }
  return cards;
}
