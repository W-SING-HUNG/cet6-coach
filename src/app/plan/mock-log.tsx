"use client";

import { sessionArgs } from "@/lib/study-session";
import Link from "next/link";
import { ClipboardCheck, ListChecks, Pencil, Plus, Timer, X } from "lucide-react";
import { useEffect, useId, useRef, useState, useTransition, type FormEvent } from "react";
import { useRunningMock } from "@/components/study-timer";
import { useDraftGuard } from "@/components/ui/use-draft-guard";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { Panel } from "@/components/ui/panel";
import { Notice } from "@/components/ui/states";
import { type MockAssessment, isAwaitingReview, mockStandard, MOCK_STANDARD } from "@/domain/full-mock";
import type { MockGuidance } from "@/domain/mock-guidance";
import type { FullMockResult } from "@/domain/models";
import { addDays, formatDisplayDate } from "@/lib/date";
import { saveMaintenanceAction } from "./maintenance-actions";
import { saveFullMockAction } from "./mock-actions";

interface MockProps {
  today: string;
  cycleId: string;
  startOn: string;
  endOn: string;
  results: FullMockResult[];
}

const checks = [
  ["fresh", "首次接触这份试卷，之前没看过题目、答案或讲解。"],
  ["strict", "全程按考试要求独立完成写作、听力、阅读和翻译。没暂停、查词或看答案，音频只放一遍。"],
  ["writingPassed", "作文已复核，符合题意和字数要求，观点清晰、有具体论据，语言错误不妨碍理解。"],
  ["translationPassed", "翻译已复核，关键信息完整，数字和逻辑关系准确，表达通顺，无明显误译。"],
] as const;

export function MockForm({
  today, cycleId, startOn, endOn, results, taskId, elapsedMinutes, initialDate, maintenanceDate, onSaved,
}: MockProps & { onSaved?: () => void; taskId?: string; elapsedMinutes?: number; initialDate?: string; maintenanceDate?: string }) {
  const id = useId();
  const lastDate = today < endOn ? today : endOn;
  const [date, setDate] = useState(taskId ? today : initialDate ?? lastDate);
  const [minutes, setMinutes] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [pending, startTransition] = useTransition();
  const live = useRunningMock();
  const mustFinish = !!live && date === today;
  const [dirty, setDirty] = useState(false);
  useDraftGuard(dirty && !pending && !saved);
  const prior = results.find((item) => item.cycleId === cycleId && item.date === date);
  if (lastDate < startOn || (taskId && today > endOn)) return null;

  const elapsed = minutes ?? prior?.elapsedMinutes ?? elapsedMinutes ?? "";
  const practiceOnly = Number(elapsed) > 0 &&
    (Number(elapsed) < MOCK_STANDARD.minMinutes || Number(elapsed) > MOCK_STANDARD.maxMinutes);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || mustFinish) return;
    const fields = new FormData(event.currentTarget);
    const numberOf = (key: string) => {
      const raw = fields.get(key);
      return typeof raw === "string" && raw.trim() !== "" ? Number(raw) : null;
    };
    const values = {
      cycleId, date, paper: fields.get("paper"),
      elapsedMinutes: numberOf("elapsedMinutes"),
      listening: numberOf("listening"), reading: numberOf("reading"),
      fresh: fields.has("fresh"), strict: fields.has("strict"),
      writingPassed: fields.has("writingPassed"), translationPassed: fields.has("translationPassed"),
      ...(fields.has("reviewFailed") ? { reviewFailed: true } : {}),
    };
    setSaved(false);
    if (values.reviewFailed && values.writingPassed && values.translationPassed) {
      setError("作文和翻译都通过时，请取消勾选「已收到未通过的批改结果」。");
      return;
    }
    setError("");
    startTransition(async () => {
      try {
        const result = maintenanceDate
          ? await saveMaintenanceAction(cycleId, maintenanceDate, { action: "mock", score: values, prior }, ...sessionArgs())
          : await saveFullMockAction(values, taskId, prior, ...sessionArgs());
        if (result.ok) {
          setMinutes(null);
          setSaved(true);
          onSaved?.();
        } else setError(result.error);
      } catch {
        setError("暂时无法确认保存结果。请刷新后查看整卷记录。");
      }
    });
  }

  return (
    <form className="@container min-w-0 space-y-4 text-sm" onSubmit={submit}
      onChange={() => { setError(""); setSaved(false); setDirty(true); }}>
      {mustFinish && <Notice tone="warn">
        今天的模考还在计时，请停笔后再登记。
        <Link className="ml-2 underline" href={"/practice/" + encodeURIComponent(live.id)}>回到模考</Link>
      </Notice>}
      <p className="leading-relaxed text-content-soft">
        用配套原版音频做完整卷后再对答案。登记实际作答时间，批改用时另算。
      </p>
      <fieldset key={JSON.stringify(prior)} className="grid min-w-0 gap-4" disabled={pending}>
        <div className="grid gap-3 @md:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]">
          {taskId || maintenanceDate ? (
            <div>
              <p className="text-[13px] font-medium text-content">作答日期</p>
              <p className="mt-2">{formatDisplayDate(date)}</p>
            </div>
          ) : (
            <Field label="作答日期" htmlFor={id + "-date"}>
              <Input id={id + "-date"} type="date" value={date} min={startOn} max={lastDate}
                required onChange={(event) => { setDate(event.target.value); setMinutes(null); }} />
            </Field>
          )}
          <Field label="试卷名称" htmlFor={id + "-paper"} hint={prior ? "这天已有记录，可订正同一份卷的成绩。" : "写清年份、月份和套次，每天登记一份。"}>
            <Input key={date} id={id + "-paper"} name="paper" placeholder="如 2025 年 6 月第一套" required maxLength={80} defaultValue={prior?.paper} readOnly={!!prior} />
          </Field>
        </div>
        <div key={date} className="grid grid-cols-2 gap-3 @md:grid-cols-3">
          <Field className="col-span-2 @md:col-auto" label="实际用时（分钟）" htmlFor={id + "-elapsed"} hint={`整卷验收计入 ${MOCK_STANDARD.minMinutes}–${MOCK_STANDARD.maxMinutes} 分钟。`}>
            <Input id={id + "-elapsed"} name="elapsedMinutes" type="number" inputMode="numeric" min={1} max={360}
              required value={elapsed} onChange={(event) => setMinutes(event.target.value)} />
          </Field>
          <Field label="听力答对题数" htmlFor={id + "-listening"} hint="共 25 题">
            <Input id={id + "-listening"} name="listening" type="number" inputMode="numeric" min={0} max={25} required defaultValue={prior?.listening} />
          </Field>
          <Field label="阅读答对题数" htmlFor={id + "-reading"} hint="共 30 题">
            <Input id={id + "-reading"} name="reading" type="number" inputMode="numeric" min={0} max={30} required defaultValue={prior?.reading} />
          </Field>
        </div>
        {practiceOnly ? (
          <p className="flex items-start gap-2 rounded-sm bg-warn-soft px-3 py-2 text-[13px] text-warn" role="status">
            <Timer className="mt-0.5 size-4 shrink-0" aria-hidden />
            这次用时超出验收范围。记录可保存，供你复盘。
          </p>
        ) : null}
        <fieldset key={"checks" + date} className="min-w-0">
          <legend className="flex items-center gap-2 font-semibold text-content">
            <ListChecks className="size-4 text-accent" aria-hidden /> 逐项确认，符合才勾选
          </legend>
          <p className="my-2 text-[13px] leading-relaxed text-content-soft">
            写作和翻译建议请老师或有批改经验的人逐项复核。没把握的先留空，拿到反馈后再订正。
          </p>
          <div className="grid gap-2 @lg:grid-cols-2">
            {checks.map(([key, text]) => (
              <label key={key} className="flex min-h-11 cursor-pointer items-start gap-3 rounded-sm border border-edge bg-surface-raised p-3 leading-relaxed text-content transition-colors hover:border-accent/50 has-checked:border-accent/50 has-checked:bg-accent-soft">
                <input type="checkbox" name={key} defaultChecked={prior?.[key]} className="mt-1 size-4 shrink-0 accent-accent" />
                {text}
              </label>
            ))}
          </div>
          <label className="mt-2 flex min-h-11 cursor-pointer items-start gap-3 rounded-sm bg-surface p-3 leading-relaxed text-content">
            <input type="checkbox" name="reviewFailed" defaultChecked={prior?.reviewFailed} className="mt-1 size-4 shrink-0 accent-accent" />
            <span>已收到未通过的批改结果
              <span className="block text-[13px] text-content-soft">作文或翻译至少一项确认未通过才勾选。还在等反馈时留空，保留待复核状态。</span>
            </span>
          </label>
        </fieldset>
      </fieldset>
      {error ? <Notice tone="danger">{error}</Notice> : null}
      {saved ? (
        <Notice tone="success">
          整卷记录已保存。
          <Link href="/today" className="ml-2 font-medium underline">返回今日</Link>
          <Link href={maintenanceDate ? "/plan#maintenance" : taskId ? "/plan/mocks" : "#mock-comparison"}
            className="ml-3 font-medium underline">{maintenanceDate ? "查看维持计划" : "查看整卷对照"}</Link>
        </Notice>
      ) : null}
      <Button type="submit" disabled={mustFinish} loading={pending} loadingText="正在保存…" size="lg">
        {prior ? "保存订正" : "保存整卷记录"}
      </Button>
    </form>
  );
}

const adviceTitles = {
  none: "等待摸底",
  excluded: "这份卷只用于复盘",
  stale: "需要更新依据",
  single: "单次线索，先验证",
  repeated: "连续两次出现的缺口",
  review: "等待写译复核",
  met: "单卷达到训练线",
};

function NextDrill({ guidance }: { guidance: MockGuidance }) {
  if (guidance.kind === "none") return null;
  return (
    <section aria-label="训练建议的依据" className="space-y-1.5 rounded-md bg-accent-soft/70 p-4 text-sm leading-relaxed text-content-soft">
      <h3 className="font-medium text-content">{adviceTitles[guidance.kind]}</h3>
      <p>{guidance.reason}</p>
      <p>{guidance.next}</p>
      <details className="pt-1 text-[13px]">
        <summary className="cursor-pointer py-1 font-medium text-accent">为什么这样安排？</summary>
        <p>优先科目看本轮近 {MOCK_STANDARD.windowDays} 天的自报整卷。最近两次都符合独立限时、新卷和用时要求，
          相隔至少 {MOCK_STANDARD.gapDays} 天，同一科两次都没到线时优先练这一科。
          否则按最近一份卷各科还差的题数占该科总题数的比例安排。差距相同时先练听力。</p>
        <p className="mt-1">差 1–2 题练限时，听力差至少 5 题或阅读差至少 6 题先拆段，其余分组练。
          近 28 天相邻两套有效新卷间隔至少 3 天才比较题数。连续未过线且没有多答对时换练法。分档只用来选练习。</p>
        <p className="mt-1">卷面题数只能提示先练哪科。题型分值不同，错因要回到原题核实。缺少批改结果时，写译只提醒核对。</p>
      </details>
    </section>
  );
}

function RecordCheck({ date, assessment, waiting }: { date: string; assessment: MockAssessment; waiting: boolean }) {
  const check = assessment.checks.find((item) => item.date === date);
  if (!check) return null;
  if (waiting) return <p className="mt-1 text-[13px] text-warn">待写译复核 · 收到反馈后请订正这份记录</p>;
  return (
    <p className={check.issues.length ? "mt-1 text-[13px] text-warn" : "mt-1 text-[13px] text-accent"}>
      {check.issues.length ? "本次验收未通过 · " + check.issues.join("，") : "本次验收单卷达标"}
    </p>
  );
}

export function MockLog(props: MockProps & {
  checkpointStart: string | null;
  targetScore?: number;
  assessment: MockAssessment;
  guidance: MockGuidance;
}) {
  const { cycleId, startOn, endOn, today } = props;
  const records = props.results.filter((item) => item.cycleId === cycleId && item.date >= startOn &&
    item.date <= endOn && item.date <= today).sort((a, b) => b.date.localeCompare(a.date));
  const { ready, message, qualifying } = props.assessment;
  const standard = mockStandard(props.targetScore);
  const [editing, setEditing] = useState<string | null>(null);
  const editor = useRef<HTMLDivElement>(null);
  const [justSaved, setJustSaved] = useState(false);
  useEffect(() => {
    if (editing) {
      editor.current?.focus({ preventScroll: true });
      editor.current?.scrollIntoView({ block: "start" });
    }
  }, [editing]);
  const from = addDays(endOn, 1 - MOCK_STANDARD.windowDays);
  const windowStart = props.checkpointStart && props.checkpointStart > from ? props.checkpointStart : from;
  return (
    <Panel id="mock-log" className="min-w-0 scroll-mt-24 space-y-4 sm:p-6" aria-labelledby="mock-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="mock-title" className="flex scroll-mt-24 items-center gap-2 text-base font-semibold text-content sm:text-lg">
          <ClipboardCheck className="size-5 text-accent" aria-hidden />
          {editing ? "填写成绩" : "整卷验收标准"}
        </h2>
        {today >= startOn ? (
          <Button variant={editing ? "secondary" : "primary"} aria-expanded={editing !== null} aria-controls="mock-form"
            icon={editing ? <X className="size-4" aria-hidden /> : <Plus className="size-4" aria-hidden />}
            onClick={() => { setJustSaved(false); setEditing(editing ? null : today < endOn ? today : endOn); }}>
            {editing ? "收起表单" : "登记整卷"}
          </Button>
        ) : null}
      </div>
      <div id="mock-form" ref={editor} tabIndex={-1} role="group" aria-label="登记或订正整卷" hidden={!editing}
        className="scroll-mt-24 rounded-md border border-edge bg-surface p-3 sm:p-5">
        {editing ? <MockForm key={editing} {...props} initialDate={editing} onSaved={() => { setEditing(null); setJustSaved(true); }} /> : null}
      </div>
      <div hidden={!!editing} className="space-y-4">
        {justSaved && <Notice tone="success">整卷记录已保存，验收结果已更新。</Notice>}
        <div id="mock-comparison" tabIndex={-1}
          className="scroll-mt-24 space-y-3 text-sm leading-relaxed text-content-soft">
          <dl className="mock-criteria tabular">
            <div><dt>听力至少答对</dt><dd>{standard.listening}<span> / 25</span></dd></div>
            <div><dt>阅读至少答对</dt><dd>{standard.reading}<span> / 30</span></dd></div>
            <div><dt>用时（分钟）</dt><dd>{standard.minMinutes}–{standard.maxMinutes}</dd></div>
          </dl>
          <p>
            {props.checkpointStart && <>取 {formatDisplayDate(windowStart)} 至 {formatDisplayDate(endOn)} 的最后两次记录。</>}
            两套不同的新卷至少间隔 {MOCK_STANDARD.gapDays} 天，均须独立限时做完四部分，写作和翻译都通过复核。
          </p>
          <p className="text-[13px]">
            {props.targetScore ? <strong className="font-medium text-accent">目标 {props.targetScore} 分 · </strong> : null}
            由你登记成绩，答对题数不能直接换算为六级分数。
          </p>
        </div>
        <Notice tone={ready ? "success" : "info"} title={ready ? "本轮两次整卷验收均达标" : `最近两份中单卷达标 ${qualifying}/2`}>
          {today > endOn && ready ? "寒假验收结果已保留。最新复测和练习量请看开学维持计划。" : message}
        </Notice>
        {today <= endOn ? <NextDrill guidance={props.guidance} /> : null}
        {records.length ? (
          <ul className="divide-y divide-edge border-y border-edge">
            {records.map((item) => (
              <li key={item.date} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div className="min-w-0 text-sm leading-relaxed">
                  <p className="text-[13px] text-content-soft">{item.date} · {!props.checkpointStart || item.date < windowStart ? "前期练习" : "验收期"} · {item.elapsedMinutes} 分钟</p>
                  <h3 className="break-words font-medium text-content">{item.paper}</h3>
                  <p className="tabular text-content">听力 {item.listening}/25 · 阅读 {item.reading}/30</p>
                  <p className="text-[13px] text-content-soft">
                    {item.fresh ? "新卷" : "已接触过"} · {item.strict ? "按考试要求完成" : "未按考试要求完成"} ·
                    作文{item.writingPassed ? "已通过" : "未确认通过"} · 翻译{item.translationPassed ? "已通过" : "未确认通过"}
                    {item.reviewFailed ? " · 已收到未通过的反馈" : null}
                  </p>
                  <RecordCheck date={item.date} assessment={props.assessment} waiting={isAwaitingReview(item, records, props.targetScore)} />
                </div>
                <Button variant="secondary" aria-label={`订正 ${item.date} 的记录`} aria-controls="mock-form"
                  icon={<Pencil className="size-3.5" aria-hidden />} onClick={() => {
                    if (editing === item.date) editor.current?.focus();
                    else { setJustSaved(false); setEditing(item.date); }
                  }}>订正</Button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </Panel>
  );
}
