"use client";

import { useEffect, useMemo, useRef } from "react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

function checkedColor(checked: boolean, level?: number): { cls: string; style?: React.CSSProperties } {
  // 未打卡：统一灰底（没有数据的「洞」也用这个，避免点阵破洞）
  if (!checked) return { cls: "bg-white/5" };

  // 已打卡：用 CSS 变量直接读 theme-primary，雪景切冰蓝/雨林切墨绿自动生效
  // level 支持 1/2/3/full 4 档浓度（图例用，日常数据按 checked=true 默认 full）
  const opacity = level === 1 ? 0.22 : level === 2 ? 0.45 : level === 3 ? 0.7 : 1;
  return {
    cls: "",
    style: {
      backgroundColor: `color-mix(in oklab, var(--theme-primary) ${Math.round(opacity * 100)}%, transparent)`,
    },
  };
}

interface HeatmapProps {
  data: { date: string; checked: boolean; level?: number; minutes?: number; tasks?: number }[];
  today: string;
  compact?: boolean;
}

export function Heatmap({ data, today, compact = false }: HeatmapProps) {
  const viewport = useRef<HTMLDivElement>(null);

  // 窄屏首次打开时让今天可见，不影响外层页面的滚动位置。
  useEffect(() => {
    const container = viewport.current;
    const current = container?.querySelector<HTMLElement>('[aria-current="date"]');
    if (!container || !current) return;
    container.scrollLeft = current.offsetLeft - (container.clientWidth - current.offsetWidth) / 2;
  }, [today]);

  function navigate(event: React.KeyboardEvent<HTMLButtonElement>) {
    const offsets: Record<string, number> = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 };
    const offset = offsets[event.key];
    if (!offset) return;
    event.preventDefault();
    const cells = viewport.current?.querySelectorAll<HTMLButtonElement>("[data-checkin-date]");
    if (!cells) return;
    const index = Array.from(cells).indexOf(event.currentTarget);
    cells[index + offset]?.focus();
  }
  const weeks = useMemo(() => {
    const result: {
      date: string;
      checked: boolean;
      level?: number;
      minutes?: number;
      tasks?: number;
      dayOfWeek: number;
    }[][] = [];
    let currentWeek: {
      date: string;
      checked: boolean;
      level?: number;
      minutes?: number;
      tasks?: number;
      dayOfWeek: number;
    }[] = [];

    for (const day of data) {
      const d = new Date(day.date + "T00:00:00");
      const dayOfWeek = d.getDay();
      currentWeek.push({ ...day, dayOfWeek });

      if (dayOfWeek === 6 || day.date === data[data.length - 1].date) {
        result.push(currentWeek);
        currentWeek = [];
      }
    }
    return result;
  }, [data]);

  const cellSize = compact ? 12 : 13;
  const gap = 3;

  const months = useMemo(() => {
    const m: { label: string; index: number }[] = [];
    weeks.forEach((week, i) => {
      if (week.length > 0) {
        const d = new Date(week[0].date + "T00:00:00");
        const month = d.toLocaleDateString("zh-CN", { month: "short" });
        const last = m[m.length - 1];
        if (!last || last.label !== month) {
          m.push({ label: month, index: i });
        }
      }
    });
    return m;
  }, [weeks]);

  const step = cellSize + gap;

  return (
    <div
      ref={viewport}
      className="relative overflow-x-auto pb-1"
      role="group"
      aria-label="年度足迹，使用方向键查看日期"
    >
      {/* 月份标签 */}
      {!compact && (
        <div className="mb-1 flex" style={{ marginLeft: 28 }}>
          {months.map((m, i) => (
            <div
              key={`${m.label}-${i}`}
              className="text-[10px] text-muted-foreground"
              style={{ marginLeft: i === 0 ? m.index * step : (m.index - months[i - 1].index) * step }}
            >
              {m.label}
            </div>
          ))}
        </div>
      )}

      <div className="flex gap-[2px]" style={{ gap }}>
        {/* 星期标签 */}
        {!compact && (
          <div className="mr-1 flex flex-col" style={{ gap, paddingTop: 2 }}>
            {["日", "", "二", "", "四", "", "六"].map((label, i) => (
              <div
                key={i}
                className="text-[9px] leading-none text-muted-foreground"
                style={{ width: cellSize, height: cellSize, lineHeight: `${cellSize}px` }}
              >
                {label}
              </div>
            ))}
          </div>
        )}

        <TooltipProvider>
          <div className="flex" style={{ gap }}>
            {weeks.map((week, wi) => (
              <div key={wi} className="flex flex-col" style={{ gap }}>
                {Array.from({ length: 7 }).map((_, di) => {
                  const day = week.find((d) => d.dayOfWeek === di);
                  // 无论有没有这一天（月初/月末缺口）都渲染与未打卡一致的灰圈，消除点阵「破洞」
                  if (!day || !day.date) {
                    return (
                      <div
                        key={`${wi}-${di}`}
                        className={`rounded-sm bg-white/5`}
                        style={{ width: cellSize, height: cellSize }}
                      />
                    );
                  }

                  const { cls, style } = checkedColor(
                    day.checked || !!day.minutes || !!day.tasks,
                    day.level,
                  );
                  const isToday = day.date === today;
                  const status =
                    day.date > today
                      ? "尚未到来"
                      : (day.checked ? "已来访" : "未到访") +
                        " · " +
                        (day.minutes ?? 0) +
                        " 分钟 · " +
                        (day.tasks ?? 0) +
                        " 项任务";
                  const label = isToday ? `今天 · ${day.date}` : day.date;
                  return (
                    <Tooltip key={day.date}>
                      <TooltipTrigger
                        data-checkin-date={day.date}
                        aria-label={`${label}，${status}`}
                        aria-current={isToday ? "date" : undefined}
                        tabIndex={isToday ? 0 : -1}
                        onKeyDown={navigate}
                        className={`rounded-sm focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white ${cls} ${isToday ? "outline-1 -outline-offset-1 outline-white" : ""}`}
                        style={{ width: cellSize, height: cellSize, ...style }}
                      />
                      <TooltipContent side="top" className="text-xs">
                        <p>{label}</p>
                        <p>{status}</p>
                      </TooltipContent>
                    </Tooltip>
                  );
                })}
              </div>
            ))}
          </div>
        </TooltipProvider>
      </div>

      {/* 图例 */}
      {!compact && (
        <div className="mt-2 flex items-center justify-end gap-1.5 text-[10px] text-muted-foreground">
          <span>少</span>
          <div className="h-3 w-3 rounded-sm bg-white/5" />
          <div className="h-3 w-3 rounded-sm" style={checkedColor(true, 1).style} />
          <div className="h-3 w-3 rounded-sm" style={checkedColor(true, 2).style} />
          <div className="h-3 w-3 rounded-sm" style={checkedColor(true, 3).style} />
          <span>多</span>
        </div>
      )}
    </div>
  );
}
