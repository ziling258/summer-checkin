import Link from "next/link";
import RegisterForm from "./register-form";

/**
 * 自助注册默认关闭（对应 auth.ts 的 emailAndPassword.disableSignUp）。
 * 页面层先给一句明确说明，否则用户要填完表单才看到「注册失败」。
 * 需要开放时：ALLOW_SIGNUP=true 重新构建。
 */
export default function RegisterPage() {
  if (process.env.ALLOW_SIGNUP === "true") {
    return <RegisterForm />;
  }

  return (
    <div className="w-full">
      <div className="mb-6 inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/40 px-3 py-1 text-[11px] font-medium text-muted-foreground">
        注册暂未开放
      </div>
      <h1 className="text-[26px] font-semibold leading-tight text-foreground">
        本站目前关闭了自助注册
      </h1>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
        站点没有配置邮件服务，无法验证邮箱，所以不开放匿名注册。
        需要账号请联系管理员开通；已有账号可以直接登录。
      </p>
      <Link
        href="/login"
        className="mt-8 flex h-11 w-full items-center justify-center rounded-xl bg-primary text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
      >
        去登录
      </Link>
      <p className="mt-4 rounded-lg border border-border/60 bg-muted/20 p-3 text-[11px] leading-relaxed text-muted-foreground">
        管理员建号：
        <span className="break-all text-foreground">
          node node_modules/tsx/dist/cli.mjs scripts/create-user.ts &lt;邮箱&gt; &lt;密码&gt; [昵称]
        </span>
      </p>
    </div>
  );
}
