// 临时校验脚本：验证 rehype-sanitize 是否真的剥离危险属性
// 用法：node scripts/verify-sanitize.mjs（校验完可删除）
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ReactMarkdown from "react-markdown";
import rehypeRaw from "rehype-raw";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";

const schema = {
  ...defaultSchema,
  tagNames: [...(defaultSchema.tagNames ?? []), "mark", "u", "details", "summary"],
  attributes: {
    ...defaultSchema.attributes,
    details: ["open"],
    span: ["className"],
    mark: [],
    u: [],
  },
};

const payload = [
  '<img src=x onerror="alert(1)">',
  "",
  '<a href="javascript:alert(2)">点我</a>',
  "",
  '<details open><summary>折叠标题</summary>折叠内容</details>',
  "",
  "<mark>高亮</mark> 和 <u>下划线</u> 应保留",
  "",
  '<span class="ok" style="color:red" onclick="alert(3)">span</span>',
].join("\n");

const html = renderToStaticMarkup(
  React.createElement(
    ReactMarkdown,
    { rehypePlugins: [rehypeRaw, [rehypeSanitize, schema]] },
    payload
  )
);

console.log(html);

const checks = [
  ["onerror 已剥离", !/onerror/i.test(html)],
  ["onclick 已剥离", !/onclick/i.test(html)],
  ["javascript: 协议已剥离", !/javascript:/i.test(html)],
  ["style 属性已剥离", !/style=/i.test(html)],
  ["details 保留", /<details/.test(html)],
  ["summary 保留", /<summary>/.test(html)],
  ["mark 保留", /<mark>/.test(html)],
  ["u 保留", /<u>/.test(html)],
  ["img 标签本身保留", /<img/.test(html)],
];

console.log("\n=== 断言 ===");
let failed = 0;
for (const [label, ok] of checks) {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}`);
  if (!ok) failed++;
}
console.log(failed === 0 ? "\n全部通过" : `\n${failed} 项未通过`);
process.exit(failed === 0 ? 0 : 1);
