export function splittingActive(start: Date | null, now = Date.now()) {
  return !!start && now - start.getTime() < 120_000;
}
