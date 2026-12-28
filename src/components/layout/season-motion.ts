import type { SceneType } from "@/lib/scene-meta";

// 动画仅接收坐标，不拦截页面的滚动、编辑或小岛拖拽。
export function animateSeason(canvas: HTMLCanvasElement, season: SceneType) {
  const ctx = canvas.getContext("2d");
  const view = canvas.previousElementSibling as HTMLElement | null;
  if (!ctx || !view) return;
  const summer = season === "summer";
  const winter = season === "winter";
  const spring = season === "spring";
  const leaf = new Path2D("M0 1 L-3 3 L-2 1 L-6 -1 L-4 -1 L-5 -4 L-1 -2 L0 -7 L1 -2 L5 -4 L4 -1 L6 -1 L2 1 L3 3 L0 1 L0 5 Z");
  const petal = new Path2D("M-5 0 Q-1 -6 5 -2 L4 0 L5 1 Q0 5 -5 0");
  const ripples: { x: number; y: number; birth: number }[] = [];
  const particles = Array.from({ length: summer ? 110 : winter ? 74 : 32 }, (_, i) => ({
    x: Math.random(), y: Math.random(), depth: .34 + Math.random() * .66,
    phase: Math.random() * Math.PI * 2, vx: 0, vy: 0, glow: summer && i % 6 === 0,
  }));
  let width = 1, height = 1, frame = 0, last = 0, time = 0;
  let pointerX = -500, pointerY = -500, tiltX = 0, tiltY = 0;
  function resize() {
    width = canvas.clientWidth || 1;
    height = canvas.clientHeight || 1;
    const ratio = Math.min(1.5, window.devicePixelRatio || 1);
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    ctx!.setTransform(ratio, 0, 0, ratio, 0, 0);
  }

  function leave() { pointerX = pointerY = -500; }
  function move(event: PointerEvent) {
    if (event.target instanceof Element && event.target.closest("button,a,input,textarea,select,[contenteditable],canvas,[role=dialog],[aria-label=四季声音设置]")) {
      leave();
      return;
    }
    pointerX = event.clientX;
    pointerY = event.clientY;
  }
  function touch(event: PointerEvent) {
    move(event);
    if (pointerX < 0) return;
    // 湖面在画面下半部。点击天空时仅扰动附近的花瓣、雨丝或雪花。
    if (pointerY >= height * .63) {
      if (ripples.length >= 6) ripples.shift();
      ripples.push({ x: pointerX, y: pointerY, birth: time });
    }
    for (const p of particles) {
      const dx = p.x * width - pointerX, dy = p.y * height - pointerY;
      const force = Math.max(0, 1 - Math.hypot(dx, dy) / 190);
      p.vx += dx * force * 4;
      p.vy += dy * force * 4;
    }
  }
  function draw(now: number) {
    frame = requestAnimationFrame(draw);
    if (now - last < 32) return;
    const dt = Math.min(.06, (now - last) / 1000);
    last = now;
    time += dt;
    tiltX += ((pointerX < 0 ? 0 : .5 - pointerX / width) * 16 - tiltX) * dt * 3;
    tiltY += ((pointerY < 0 ? 0 : .5 - pointerY / height) * 12 - tiltY) * dt * 3;
    view!.style.transform = `translate3d(${tiltX}px,${tiltY}px,0)`;
    const c = ctx!;
    c.clearRect(0, 0, width, height);
    for (const p of particles) {
      const t = time + p.phase;
      const d = p.depth;
      const dx = p.x * width - pointerX, dy = p.y * height - pointerY;
      const push = Math.max(0, 1 - Math.hypot(dx, dy) / 115);
      p.vx *= Math.exp(-3 * dt);
      p.vy *= Math.exp(-3 * dt);
      const speed = p.glow ? 0 : summer ? 205 : winter ? 24 : 17;
      p.x += (p.vx + dx * push + (summer ? -14 : 12 + 14 * Math.cos(t * .7)) * d) * dt / width;
      p.y += (p.vy + dy * push + (speed + 5 * Math.sin(t)) * d) * dt / height;
      if (p.y > 1.02 || p.y < -.05) { p.y = -.02; p.x = Math.random(); }
      if (p.x > 1.02) p.x = -.02;
      if (p.x < -.02) p.x = 1.02;
      c.save();
      c.translate(p.x * width, p.y * height);
      c.globalAlpha = .25 + .48 * d;
      if (p.glow || winter) {
        c.fillStyle = p.glow ? "#fff39c" : "#f6fbff";
        if (p.glow) {
          c.globalAlpha = .4 + .35 * Math.sin(t * 1.6);
          c.shadowColor = "#fff681";
          c.shadowBlur = 9;
        }
        c.beginPath();
        c.arc(0, 0, d * 2.4, 0, Math.PI * 2);
        c.fill();
      } else if (summer) {
        c.strokeStyle = "#d4f7ff65";
        c.beginPath();
        c.moveTo(0, 0);
        c.lineTo(-d, 13 * d);
        c.stroke();
      } else {
        c.rotate(t * .68);
        c.scale(d * 1.35, d * Math.cos(t * 1.45));
        c.fillStyle = spring ? "#ffdde4" : p.phase > 3 ? "#e98336" : "#d34923";
        c.fill(spring ? petal : leaf);
      }
      c.restore();
    }
    while (ripples.length && time - ripples[0].birth > 2.2) ripples.shift();
    for (const {x,y,birth} of ripples) {
      for (let ring = 0; ring < 3; ring++) {
        const age = (time - birth - ring * .25) / 1.7;
        if (age <= 0 || age >= 1) continue;
        const radius = Math.sqrt(age) * 98;
        c.strokeStyle = `rgba(252,245,226,${.65 * (1-age)})`;
        c.beginPath();
        c.ellipse(x, y, radius, radius * .21, 0, 0, 2 * Math.PI);
        c.stroke();
      }
    }
  }
  function visibility() {
    cancelAnimationFrame(frame);
    if (!document.hidden) frame = requestAnimationFrame(draw);
  }
  resize();
  visibility();
  window.addEventListener("resize", resize);
  window.addEventListener("pointermove", move, { passive: true });
  window.addEventListener("pointerdown", touch, { passive: true });
  window.addEventListener("pointerup", leave);
  document.addEventListener("pointerleave", leave);
  document.addEventListener("visibilitychange", visibility);
  return () => {
    cancelAnimationFrame(frame);
    view.style.transform = "";
    window.removeEventListener("resize", resize);
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerdown", touch);
    window.removeEventListener("pointerup", leave);
    document.removeEventListener("pointerleave", leave);
    document.removeEventListener("visibilitychange", visibility);
  };
}
