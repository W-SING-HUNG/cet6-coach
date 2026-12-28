"use client";

import { useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { BriefcaseBusiness, ChevronDown, Coffee, Pencil, Sunrise } from "lucide-react";
import { minutesLabel } from "@/lib/utils";
import { StudySlider } from "./ui/study-slider";
import { Button } from "./ui/button";
import { Input } from "./ui/field";
import styles from "./study-time-fields.module.css";

const week = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];
const labels = { weekday: "工作日每天", weekend: "周末每天" };
type Day = keyof typeof labels;

function duration(minutes: number) {
  if (minutes === 0) return "休息";
  return minutesLabel(minutes).replace(/ 分$/, " 分钟");
}

function scaleFor(minutes: number) {
  if (minutes <= 180) return 180;
  return minutes <= 300 ? 300 : 600;
}

function TimeSlider({ label, value, max, onChange, onEdit, disabled }: {
  disabled: boolean;
  label: string;
  value: number;
  max: number;
  onChange: (minutes: number) => void;
  onEdit: () => void;
}) {
  const tickCount = max === 180 ? 3 : 5;
  const ticks = Array.from({ length: tickCount + 1 }, (_, i) => i * max / tickCount);
  const text = duration(value);
  const Icon = label === labels.weekday ? BriefcaseBusiness : Sunrise;
  return (
    <div className={styles.row}>
      <div className={styles.caption}>
        <span><Icon aria-hidden size={17} strokeWidth={1.7} />{label}</span>
        <button type="button" className={styles.edit} onClick={onEdit} aria-haspopup="dialog"
          aria-label={`${label} ${text}，手动输入分钟数`}>
          <span>{text.split(/(\d+)/).map((part, i) => i % 2 ? <strong key={i}>{part}</strong> : part)}</span>
          <Pencil aria-hidden size={13} />
        </button>
      </div>
      <div className={styles.track}>
        <StudySlider label={label} value={value} max={max} step={5} disabled={disabled}
          valueText={text} onChange={onChange} ticks={ticks} showLabels={label === labels.weekend} />
      </div>
    </div>
  );
}

export function StudyTimeFields({
  weekday, weekend, weeklyRestDay, onWeeklyRestDayChange, onWeekdayChange, onWeekendChange, disabled,
}: {
  weekday: number;
  weekend: number;
  weeklyRestDay: number | null;
  onWeeklyRestDayChange: (day: number | null) => void;
  onWeekdayChange: (minutes: number) => void;
  onWeekendChange: (minutes: number) => void;
  disabled: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [day, setDay] = useState<Day>("weekday");
  const [draft, setDraft] = useState("");
  const valid = /^\d+$/.test(draft) && Number(draft) <= 600;
  const values = { weekday, weekend };
  const change = { weekday: onWeekdayChange, weekend: onWeekendChange };
  // 两条滑杆保持相同的刻度，拖动期间不改变范围，避免滑块跳动。
  const [scale, setScale] = useState(() => scaleFor(Math.max(weekday, weekend)));
  const max = Math.max(scale, scaleFor(Math.max(weekday, weekend)));
  const rest = weeklyRestDay === null ? 0 : weeklyRestDay === 0 || weeklyRestDay === 6 ? weekend : weekday;
  const weekly = weekday * 5 + weekend * 2 - rest;

  function edit(key: Day) {
    // 先更新标签与分钟数，再由原生弹窗聚焦并选中本次的数值。
    flushSync(() => {
      setDay(key);
      setDraft(String(values[key]));
    });
    dialog.current?.showModal();
  }

  function apply() {
    if (!valid || disabled) return;
    const minutes = Number(draft);
    setScale(scaleFor(Math.max(minutes, day === "weekday" ? weekend : weekday)));
    change[day](minutes);
    dialog.current?.close();
  }

  return (
    <fieldset disabled={disabled} className={styles.fields}>
      <legend>
        <span>每天能学多久</span>
        <span className={styles.total} aria-live="polite" aria-atomic="true">每周约 {weekly ? duration(weekly) : "0 分钟"}</span>
      </legend>
      <div className={styles.surface}>
        {(["weekday", "weekend"] as const).map(key => (
          <TimeSlider key={key} disabled={disabled} label={labels[key]} value={values[key]} max={max}
            onChange={change[key]} onEdit={() => edit(key)} />
        ))}
        <div className={styles.rest}>
          <label htmlFor="study-weekly-rest"><Coffee aria-hidden size={17} strokeWidth={1.7} />每周固定休息</label>
          <div>
            <select id="study-weekly-rest" value={weeklyRestDay ?? ""}
              onChange={event => onWeeklyRestDayChange(event.target.value === "" ? null : Number(event.target.value))}>
              {[1, 2, 3, 4, 5, 6, 0].map(day => <option key={day} value={day}>{week[day]}</option>)}
              <option value="">不设固定日期</option>
            </select>
            <ChevronDown aria-hidden size={16} />
          </div>
        </div>
      </div>
      {weekly === 0 && <p className="text-sm text-warn" role="status">两项都设为休息，常规计划将不会安排学习任务。</p>}
      <dialog ref={dialog} aria-labelledby={id} className={styles.dialog}>
        <h3 id={id}>{labels[day]}的学习时间</h3>
        <div className="mt-4 flex items-center gap-3">
          <Input autoComplete="off" inputMode="numeric" enterKeyHint="done" aria-label={`${labels[day]}（分钟）`}
            aria-invalid={!valid} aria-describedby={id + "-hint"} value={draft}
            onFocus={event => event.currentTarget.select()}
            onChange={event => setDraft(event.target.value)}
            onKeyDown={event => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                event.preventDefault();
                apply();
              }
            }} />
          <span className="shrink-0 text-sm">分钟</span>
        </div>
        <p id={id + "-hint"} className={valid ? "text-content-soft" : "text-danger"}>
          {valid ? "可填 0 到 600 分钟，填 0 表示休息。" : "请输入 0 到 600 之间的整数。"}
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => dialog.current?.close()}>取消</Button>
          <Button disabled={!valid} onClick={apply}>应用</Button>
        </div>
      </dialog>
    </fieldset>
  );
}
