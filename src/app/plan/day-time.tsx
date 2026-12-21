"use client";

import { sessionArgs } from "@/lib/study-session";
import { useState, useTransition } from "react";
import { CalendarClock, ChevronDown } from "lucide-react";
import { DayGrid } from "./day-grid";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Field, Input, ToggleChip } from "@/components/ui/field";
import { Notice } from "@/components/ui/states";
import { formatDisplayDate } from "@/lib/date";
import { setCycleDayAction } from "./actions";

type Day = { date: string; availableMinutes: number; override: number | null; mock?: string; holiday?: boolean };

function duration(minutes: number) {
  return minutes === 0 ? "休息" : `${minutes} 分钟`;
}

export function DayTime({ cycleId, days }: { cycleId: string; days: Day[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [date, setDate] = useState("");
  const [draft, setDraft] = useState<{ date: string; expected: number | null; value: string } | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; message: string } | null>(null);
  const editable = days.filter(day => !day.holiday);
  if (!editable.length) return null;

  const selected = editable.find((day) => day.date === date) ?? editable[0];
  const saved = editable.filter((day) => day.override !== null);
  const editing = draft?.date === selected.date ? draft : null;
  const value = editing?.value ?? String(selected.availableMinutes);
  const minutes = Number(value);
  const valid = value !== "" && Number.isInteger(minutes) && minutes >= 0 && minutes <= 600;

  function edit(value: string) {
    setNotice(null);
    setDraft({ date: selected.date, expected: editing ? editing.expected : selected.override, value });
  }

  function changeDate(next: string) {
    setDate(next);
    setDraft(null);
    setNotice(null);
  }

  function select(day: Day) {
    changeDate(day.date);
    document.getElementById("day-time-minutes")?.focus();
  }

  function save(next: number | null) {
    if (pending || (next !== null && !valid)) return;
    setNotice(null);
    startTransition(async () => {
      try {
        const result = await setCycleDayAction({
          cycleId, date: selected.date, minutes: next,
          expectedMinutes: next !== null && editing ? editing.expected : selected.override,
        }, ...sessionArgs());
        const change = next === null ? "已恢复原安排" : `已设为${duration(next)}`;
        setNotice(result.ok
          ? { ok: true, message: `${formatDisplayDate(selected.date)} ${change}。` }
          : { ok: false, message: result.error });
      } catch {
        setNotice({ ok: false, message: "暂时无法确认是否保存成功，请核对这一天的安排。" });
      }
      setDraft(null);
      router.refresh();
    });
  }

  return (
    <details id="day-time" className="group min-w-0 scroll-mt-24 rounded-md border border-edge bg-surface-raised px-4 text-sm sm:px-6">
      <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 py-3 font-medium text-content hover:text-accent">
        <CalendarClock className="size-5 shrink-0 text-accent" aria-hidden />
        提前调整某一天的时间{saved.length ? `（已调整 ${saved.length} 天）` : ""}
        <ChevronDown className="ml-auto size-4 shrink-0 text-content-soft transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <p className="mb-3 leading-relaxed text-content-soft">
        只改选中的一天，填 0 表示休息。填入学习时间可覆盖每周休息日、除夕和自行登记的休息日。大年初一始终休息。重新预约会清除本轮的单日设置。
      </p>
      <form onSubmit={(event) => { event.preventDefault(); save(minutes); }}>
        <fieldset disabled={pending} className="grid min-w-0 items-start gap-5 pb-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]">
          <div className="min-w-0 rounded-md border border-edge p-2.5 sm:p-4">
            <p className="mb-3 font-semibold">点选要调整的日期</p>
            <DayGrid lockHolidays days={days} selected={selected} onSelect={changeDate} />
          </div>
          <div className="min-w-0 space-y-3">
            <Field label="选择日期" htmlFor="day-time-date">
              <select id="day-time-date" className="h-10 w-full min-w-0 rounded-sm border border-edge-strong bg-surface-raised px-2 text-content"
                value={selected.date} onChange={(event) => changeDate(event.target.value)}>
                {editable.map((day) => (
                  <option key={day.date} value={day.date}>
                    {formatDisplayDate(day.date)} · {duration(day.availableMinutes)}{day.override !== null ? "（已调）" : ""}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="可用时间（分钟）" htmlFor="day-time-minutes"
              error={valid ? null : "请输入 0 到 600 之间的整数。"}>
              <Input id="day-time-minutes" type="number" min={0} max={600} step={1} required
                inputMode="numeric" value={value} onChange={(event) => edit(event.target.value)} />
            </Field>
            <div className="flex flex-wrap gap-2">
              {[0, 30, 60, 130, 180].map((amount) => (
                <ToggleChip key={amount} active={valid && minutes === amount} onClick={() => edit(String(amount))}>
                  {duration(amount)}
                </ToggleChip>
              ))}
            </div>
            <p className="text-[13px] leading-relaxed text-content-soft">
              留出连续 130 分钟才有机会安排整卷。具体日期由系统结合阶段和间隔自动选择。
            </p>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={!valid || minutes === selected.availableMinutes}
                loading={pending} loadingText="保存中…">保存这一天</Button>
              {selected.override !== null ? (
                <Button variant="secondary" onClick={() => save(null)}>恢复原安排</Button>
              ) : null}
            </div>
            {notice ? <Notice tone={notice.ok ? "success" : "danger"}>{notice.message}</Notice> : null}
            {saved.length ? (
              <div className="border-t border-edge pt-3">
                <p className="mb-1 font-medium text-content">已调整的日期</p>
                <ul className="max-h-56 divide-y divide-edge overflow-y-auto">
                  {saved.map((day) => (
                    <li key={day.date}>
                      <button type="button" className="flex min-h-11 w-full flex-wrap items-center justify-between gap-x-3 px-1 py-2 text-left text-[13px] focus-visible:-outline-offset-2"
                        onClick={() => select(day)}>
                        <span>{formatDisplayDate(day.date)} · {duration(day.availableMinutes)}</span>
                        <span className="text-accent">修改</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        </fieldset>
      </form>
    </details>
  );
}
