"use client";

import * as Slider from "@radix-ui/react-slider";
import styles from "./study-slider.module.css";

interface StudySliderProps {
  label: string;
  value: number;
  valueText: string;
  min?: number;
  max: number;
  step?: number;
  disabled?: boolean;
  onChange: (value: number) => void;
  onCancel?: () => void;
  ticks?: number[];
  showLabels?: boolean;
}

export function StudySlider({
  label, value, valueText, min = 0, max, step = 1, disabled, onChange, onCancel, ticks, showLabels,
}: StudySliderProps) {
  // 精确输入可落在两个刻度之间，下一次按方向键先到相邻刻度。
  const aligned = (value - min) % step === 0;
  return (
    <Slider.Root
      data-study-slider=""
      className={styles.control}
      disabled={disabled}
      min={min} max={max} step={aligned ? step : 1} value={[value]}
      onValueChange={([next]) => {
        const round = next > value ? Math.ceil : Math.floor;
        onChange(aligned ? next : min + round((next - min) / step) * step);
      }}
      onKeyDown={event => {
        if (event.key === "Escape" && onCancel) {
          event.preventDefault();
          onCancel();
        }
      }}
    >
      <Slider.Track className={styles.rail}>
        <Slider.Range className={styles.fill} />
        {ticks?.map(time => (
          <span aria-hidden key={time} className={styles.tick} data-filled={time <= value}
            style={{ left: (time - min) / (max - min) * 100 + "%" }}>
            {showLabels && <span>{time ? time / 60 + "h" : "休息"}</span>}
          </span>
        ))}
      </Slider.Track>
      <Slider.Thumb className={styles.thumb} aria-label={label} aria-valuetext={valueText}>
        <span aria-hidden className={styles.dot} />
      </Slider.Thumb>
    </Slider.Root>
  );
}
