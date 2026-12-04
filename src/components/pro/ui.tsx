import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

// Briques visuelles du thème violet « Monitoring PRO » (maquettes v86 PC / v87 iPhone).

export function Panel({ title, icon: Icon, action, children, className = "" }: { title?: string; icon?: LucideIcon; action?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={`rounded-2xl border border-violet-500/15 bg-[#15102a]/90 p-4 shadow-[0_10px_40px_-20px_rgba(124,58,237,0.45)] sm:p-5 ${className}`}>
    {(title || action) && <header className="mb-3 flex items-center justify-between gap-3">
      {title && <h2 className="flex items-center gap-2 text-sm font-semibold text-white">{Icon && <Icon size={16} className="text-violet-400" />}{title}</h2>}
      {action}
    </header>}
    {children}
  </section>;
}

export function Stat({ label, value, sub, icon: Icon, tone = "default" }: { label: string; value: ReactNode; sub?: ReactNode; icon?: LucideIcon; tone?: "default" | "up" | "down" }) {
  const color = tone === "up" ? "text-emerald-400" : tone === "down" ? "text-rose-400" : "text-white";
  return <div className="flex min-w-0 items-start gap-3 rounded-2xl border border-violet-500/15 bg-[#15102a]/90 p-3.5 sm:p-4">
    {Icon && <span className="hidden shrink-0 rounded-xl bg-violet-500/15 p-2 text-violet-300 sm:inline-flex"><Icon size={18} /></span>}
    <div className="min-w-0">
      <p className="text-xs leading-tight text-violet-200/70">{label}</p>
      <p className={`mt-1 whitespace-nowrap text-lg font-semibold tabular-nums sm:text-xl ${color}`}>{value}</p>
      {sub && <p className="mt-0.5 text-[11px] leading-tight text-violet-200/50">{sub}</p>}
    </div>
  </div>;
}

export function Pill({ children, tone = "violet" }: { children: ReactNode; tone?: "violet" | "red" | "green" | "amber" | "gray" }) {
  const tones = {
    violet: "border-violet-400/40 bg-violet-500/20 text-violet-100",
    red: "border-rose-400/30 bg-rose-500/10 text-rose-200",
    green: "border-emerald-400/30 bg-emerald-500/10 text-emerald-200",
    amber: "border-amber-400/30 bg-amber-500/10 text-amber-100",
    gray: "border-white/10 bg-white/5 text-violet-100/70",
  } as const;
  return <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${tones[tone]}`}>{children}</span>;
}

export function Row({ label, value, tone }: { label: string; value: ReactNode; tone?: "up" | "down" }) {
  return <div className="flex items-center justify-between gap-3 border-b border-white/5 py-2 text-sm last:border-0">
    <span className="text-violet-100/70">{label}</span>
    <span className={`font-medium tabular-nums ${tone === "up" ? "text-emerald-400" : tone === "down" ? "text-rose-400" : "text-white"}`}>{value}</span>
  </div>;
}

export function Empty({ icon: Icon, title, text }: { icon: LucideIcon; title: string; text: string }) {
  return <div className="flex flex-col items-center gap-2 py-8 text-center">
    <Icon size={28} className="text-violet-300/70" />
    <p className="text-sm font-semibold text-white">{title}</p>
    <p className="max-w-xs text-xs text-violet-100/60">{text}</p>
  </div>;
}

export const toneOf = (value: number | null | undefined) => value == null || Math.abs(value) < 0.005 ? undefined : value > 0 ? "up" as const : "down" as const;
