import { useId } from "react";

/** The same engraving sits in the study rail and the answer card. */
export function Ridgeline({ className = "ridgeline" }: { className?: string }) {
  const id = useId();
  return (
    <svg className={className} aria-hidden viewBox="0 0 240 138" preserveAspectRatio="xMidYMax slice" fill="none">
      <defs>
        <linearGradient id={id + "-light"} x2="0" y2="1">
          <stop stopColor="#f9dda7" />
          <stop offset="1" stopColor="#e9ac6b" />
        </linearGradient>
        <linearGradient id={id + "-mist"} x2="0" y2="1">
          <stop stopColor="#76a992" stopOpacity=".42" />
          <stop offset="1" stopColor="#52927b" stopOpacity=".06" />
        </linearGradient>
        <pattern id={id + "-ink"} width="3" height="3" patternUnits="userSpaceOnUse" patternTransform="rotate(33)">
          <path d="M0 0v3" stroke="#bddace" strokeWidth=".6" />
        </pattern>
      </defs>
      <g stroke="#a3ccbb" strokeOpacity=".26" strokeWidth=".65">
        <path d="M92 38h49m32 0h56M63 50h123m9 0h22M3 62h52m107 0h78M41 27h48m36 0h42" />
        <circle cx="156" cy="49" r="31" strokeDasharray="1.5 3" />
      </g>
      <circle cx="156" cy="49" r="15" fill={`url(#${id}-light)`} />
      <path fill="#245248" d="M0 67 10 60l8 5 5-3 13 10 16-7 7 5 8-8 23-8 24 14 10-5 5 4 11-3 12-9 4 2 15-10 8 8 10-3 19 12 21-13 11 4v83H0Z" />
      <path fill={`url(#${id}-mist)`} stroke="#8cbaa4" strokeWidth=".8" strokeLinejoin="round" d="m-2 95 36-17 10 1 9-4 14-13 5 1 10-10 5-2 8-12 6-1 8-12 7 9 4 7 7 4 9 13 8 2 9 8 14 3 13 7 7 1 29-13 26-2v78H-2Z" />
      <path fill={`url(#${id}-ink)`} d="M34 78 44 79l9-4 14-13 5 1 10-10 5-2 8-12 6-1 8-12-11 25-10 4-8 12-16 7-21 12-32 9zm77-46 9 11 7 4 9 12 8 2 8 8-21-7-11-9Z" />
      <path stroke="#c6ddc6" strokeWidth=".7" strokeLinejoin="round" opacity=".75" d="m58 78 12-12 5 1 12-14 11-3 11-24-3 19 4 5-5 11m-11-8-6 10-9 3-8 9m44-34 9 9 6 10 12 6" />
      <path fill="#123f37" stroke="#507e71" strokeWidth=".7" d="M-3 76 8 77l16 7 5-1 10 6 18 3 9-4 7 2 14-8 11-1 15-9 20 9 13-3 15 1 10-6 9 3 9-9 7 2 10-6 6 2 15-9 16-1v91H-3Z" />
      <path fill="#0d322d" stroke="#3c695e" strokeWidth=".7" d="M-2 89q25 0 62 12l27-4 14-4 25 5 28-7 10 1 28-12 12 1 21-9 17 1v73H-2Z" />
      <path d="M28 109h142m-90 6h139m-106 6h43" stroke="#6ba38f" opacity=".35" strokeWidth=".6" />
    </svg>
  );
}
