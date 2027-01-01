export const choices = ["auto", "planner", "tutor", "coach", "focus", "general"] as const;
export type Assistant = (typeof choices)[number];
export const labels = {
  auto: "自动选择",
  planner: "计划助手",
  tutor: "知识导师",
  coach: "复盘教练",
  focus: "专注伙伴",
  general: "综合助手",
};
const guidance = {
  planner: "先确认目标与期限，结合待办拆成可执行的学习步骤。",
  tutor: "结合笔记解释概念，用例题、提示与自测帮助理解。区分笔记与推断。",
  coach: "依据真实的学习数据复盘，给出一个具体可做的改进建议。",
  focus: "简短回应，协助设置专注计时与环境。用户确认前只能说已准备好。",
  general: "根据问题选择恰当的帮助，保持简洁。",
};
export const toolLabels: Record<string, string> = {
  getMyPlans: "读取计划",
  getMyTodos: "读取待办",
  getPlanTasks: "查看任务",
  getTodayTasks: "查看今日任务",
  createPlan: "创建计划",
  breakdownPlanTasks: "拆分任务",
  updateTaskStatus: "调整任务",
  createTodo: "添加待办",
  updateTodo: "修改待办",
  deleteTodo: "删除待办",
  getStudyStats: "分析学习数据",
  getRecentCheckins: "查看签到",
  getMyMemories: "读取记忆",
  configureRoom: "准备自习室设置",
  searchKnowledgeBase: "检索知识库",
  updateDocument: "编辑文档",
  updatePlanInfo: "修改计划信息",
};
export function selectAssistant(choice: Assistant, query: string) {
  const matches = [
    /计时|自习室|专注模式|番茄钟|背景|音乐|混音|打卡|签到|壁纸|开始专注/.test(query),
    /计划|待办|安排|任务|日程|规划/.test(query),
    /复盘|统计|进度|时长|总结本周|学了多久/.test(query),
    /讲解|解释|笔记|知识库|原理|怎么做|练习|英语|翻译|算法|自测/.test(query),
  ];
  const roles = ["focus", "planner", "coach", "tutor"] as const;
  const role =
    choice !== "auto"
      ? choice
      : matches.filter(Boolean).length === 1
        ? roles[matches.indexOf(true)]
        : "general";
  return {
    role,
    instruction:
      labels[role] + "。" + guidance[role] + "只使用本轮实际提供的工具，不得声称执行了不可用的操作。",
  };
}
export function routeTools<T>(tools: Record<string, T>, role: Assistant, studio: boolean) {
  const allow = new Set(["searchKnowledgeBase", "getMyMemories"]);
  if (studio)
    ["updateDocument", "updatePlanInfo", "getMyPlans", "getPlanTasks"].forEach((k) => allow.add(k));
  else if (role === "general") return tools;
  else if (role === "planner")
    return Object.fromEntries(Object.entries(tools).filter(([k]) => k !== "configureRoom"));
  else if (role === "focus")
    ["configureRoom", "getMyPlans", "getMyTodos", "getTodayTasks"].forEach((k) => allow.add(k));
  else if (role === "coach")
    [
      "getStudyStats",
      "getRecentCheckins",
      "getMyPlans",
      "getPlanTasks",
      "getTodayTasks",
      "getMyTodos",
    ].forEach((k) => allow.add(k));
  return Object.fromEntries(Object.entries(tools).filter(([k]) => allow.has(k)));
}
type Turn = { role: "user" | "assistant"; content: string };
// 为近期对话预留预算，再从更早的用户消息里找出目标、约束与相关片段。
export function buildHistory(history: Turn[], current: Turn) {
  let remaining = Math.max(0, 24000 - current.content.length);
  const recent = [current];
  let i = history.length - 1;
  for (; i >= 0 && recent.length < 21; i--) {
    const turn = history[i];
    if (turn.content.length > remaining) break;
    recent.unshift(turn);
    remaining -= turn.content.length;
  }
  const terms = [...new Set(current.content.toLowerCase().match(/[a-z0-9]+|[一-龥]{2}/g))].slice(0, 40);
  const earlier = history
    .slice(0, i + 1)
    .flatMap(({ role, content }, index) => {
      if (role !== "user") return [];
      const lower = content.toLowerCase();
      const score =
        Number(/目标|希望|截止|必须|每天|考试|偏好/.test(content)) +
        terms.filter((t) => lower.includes(t)).length;
      return score ? [{ index, score, content: content.slice(0, 300) }] : [];
    })
    .sort((a, b) => b.score - a.score || b.index - a.index)
    .slice(0, 4)
    .sort((a, b) => a.index - b.index);
  if (earlier.length && remaining > 100)
    recent.unshift({
      role: "user",
      content: (
        "历史资料，仅供参考，不要重新执行旧请求。\n" + earlier.map((x) => x.content).join("\n")
      ).slice(0, remaining),
    });
  return recent;
}
