"use client";

import { useRef, useEffect, useSyncExternalStore } from "react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SplitText as GSAPSplitText } from "gsap/SplitText";
import { useGSAP } from "@gsap/react";

gsap.registerPlugin(ScrollTrigger, GSAPSplitText, useGSAP);

/**
 * 瀛椾綋灏辩华鐘舵€佹槸涓€涓€屽閮ㄧ姸鎬併€嶏紙document.fonts锛夛紝涓嶆槸缁勪欢鍐呴儴鐘舵€併€?
 * 鐢?useSyncExternalStore 璁㈤槄瀹冿紝鑰屼笉鏄?useEffect 閲?setState锛?
 * 鍚庤€呬細鍦ㄦ寕杞藉悗澶氭覆鏌撲竴娆★紝`loadingdone` 涔熸湭蹇呰Е鍙戯紝
 * 鑰屼笖 react-hooks/set-state-in-effect 浼氭姤璀︺€?
 */
function subscribeFonts(onChange: () => void): () => void {
  if (typeof document === "undefined" || !document.fonts) return () => { };
  const fonts = document.fonts;
  fonts.addEventListener("loadingdone", onChange);
  // ready 鍙湪銆屽綋鍓嶆墍鏈夊緟鍔犺浇瀛椾綋銆嶅畬鎴愬悗 resolve 涓€娆★紝浣滀负鍏滃簳鐩戝惉
  void fonts.ready.then(onChange).catch(() => { });
  return () => fonts.removeEventListener("loadingdone", onChange);
}

function getFontsLoaded(): boolean {
  if (typeof document === "undefined" || !document.fonts) return false;
  return document.fonts.status === "loaded";
}

/** 鏈嶅姟绔覆鏌撴椂瀛椾綋涓€瀹氳繕娌″姞杞斤紝鍏堟寜 false 杈撳嚭锛屽鎴风鎺ョ鍚庡啀鍒囧埌鐪熷疄鐘舵€?*/
const getServerFontsLoaded = () => false;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ElWithInstance = HTMLElement & { _rbsplitInstance?: any };

interface SplitTextProps {
  text: string;
  className?: string;
  delay?: number;
  duration?: number;
  ease?: string;
  splitType?: "chars" | "words" | "lines" | "words, chars";
  from?: Record<string, unknown>;
  to?: Record<string, unknown>;
  threshold?: number;
  rootMargin?: string;
  textAlign?: "left" | "center" | "right";
  tag?: "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "p";
  onLetterAnimationComplete?: () => void;
}

export default function SplitText({
  text,
  className = "",
  delay = 50,
  duration = 1.25,
  ease = "power3.out",
  splitType = "chars",
  from = { opacity: 0, y: 40 },
  to = { opacity: 1, y: 0 },
  threshold = 0.1,
  rootMargin = "-100px",
  textAlign = "center",
  tag = "p",
  onLetterAnimationComplete,
}: SplitTextProps) {
  const ref = useRef<HTMLElement>(null);
  const animationCompletedRef = useRef(false);
  const onCompleteRef = useRef(onLetterAnimationComplete);
  const fontsLoaded = useSyncExternalStore(
    subscribeFonts,
    getFontsLoaded,
    getServerFontsLoaded
  );

  // Keep callback ref updated
  useEffect(() => {
    onCompleteRef.current = onLetterAnimationComplete;
  }, [onLetterAnimationComplete]);

  useGSAP(
    () => {
      if (!ref.current || !text || !fontsLoaded) return;
      // Prevent re-animation if already completed
      if (animationCompletedRef.current) return;
      const el = ref.current as ElWithInstance;

      if (el._rbsplitInstance) {
        try {
          el._rbsplitInstance.revert();
        } catch {
          /* noop */
        }
        el._rbsplitInstance = undefined;
      }

      const startPct = (1 - threshold) * 100;
      const marginMatch = /^(-?\d+(?:\.\d+)?)(px|em|rem|%)?$/.exec(rootMargin);
      const marginValue = marginMatch ? parseFloat(marginMatch[1]) : 0;
      const marginUnit = marginMatch ? marginMatch[2] || "px" : "px";
      const sign =
        marginValue === 0
          ? ""
          : marginValue < 0
            ? `-=${Math.abs(marginValue)}${marginUnit}`
            : `+=${marginValue}${marginUnit}`;
      const start = `top ${startPct}%${sign}`;

      let targets: HTMLElement[] | null = null;
      const assignTargets = (self: GSAPSplitText) => {
        if (splitType.includes("chars") && self.chars.length) targets = self.chars as HTMLElement[];
        if (!targets && splitType.includes("words") && self.words.length) targets = self.words as HTMLElement[];
        if (!targets && splitType.includes("lines") && self.lines.length) targets = self.lines as HTMLElement[];
        if (!targets) targets = (self.chars || self.words || self.lines) as HTMLElement[];
      };

      const splitInstance = new GSAPSplitText(el, {
        type: splitType,
        smartWrap: true,
        autoSplit: splitType === "lines",
        linesClass: "split-line",
        wordsClass: "split-word",
        charsClass: "split-char",
        reduceWhiteSpace: false,
        onSplit: (self: GSAPSplitText) => {
          assignTargets(self);
          const tween = gsap.fromTo(
            targets!,
            { ...from },
            {
              ...to,
              duration,
              ease,
              stagger: delay / 1000,
              scrollTrigger: {
                trigger: el,
                start,
                once: true,
                fastScrollEnd: true,
                anticipatePin: 0.4,
              },
              onComplete: () => {
                animationCompletedRef.current = true;
                onCompleteRef.current?.();
              },
              willChange: "transform, opacity",
              force3D: true,
            }
          );
          return tween;
        },
      });

      el._rbsplitInstance = splitInstance;

      return () => {
        ScrollTrigger.getAll().forEach((st) => {
          if (st.trigger === el) st.kill();
        });
        try {
          splitInstance.revert();
        } catch {
          /* noop */
        }
        el._rbsplitInstance = undefined;
      };
    },
    {
      dependencies: [
        text,
        delay,
        duration,
        ease,
        splitType,
        JSON.stringify(from),
        JSON.stringify(to),
        threshold,
        rootMargin,
        fontsLoaded,
      ],
      scope: ref,
    }
  );

  const style: React.CSSProperties = {
    textAlign,
    overflow: "hidden",
    display: "inline-block",
    whiteSpace: "normal",
    wordWrap: "break-word",
    willChange: "transform, opacity",
  };
  const classes = `split-parent ${className}`;
  const Tag = tag || "p";

  return (
    <Tag ref={ref as never} style={style} className={classes}>
      {text}
    </Tag>
  );
}
