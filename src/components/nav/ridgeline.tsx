/** Decorative engraving for the study rail. */
export function Ridgeline() {
  return <svg className="ridgeline" aria-hidden viewBox="0 0 240 166" preserveAspectRatio="none" fill="none">
    <defs>
      <linearGradient id="sky-glow" x2="0" y2="1">
        <stop stopColor="#ffcf89" />
        <stop offset="1" stopColor="#d78250" />
      </linearGradient>
      <pattern id="hatch" width="6" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(34)">
        <path stroke="#bfe4ce" strokeOpacity=".29" d="M1 0v7" />
      </pattern>
    </defs>
    <circle cx="168" cy="52" r="21" fill="url(#sky-glow)" />
    <path fill="#245449" d="M0 75 27 54l23 11 24-8 32 16 41-25 32 20 34-27 27 5v120H0Z" />
    <path fill="#43806c" d="m0 110 43-23 16-17 17-3 34-43 15 17 8 2 42 43 23-15 9 5 33-29v119H0Z"/>
    <path fill="#96bc99" d="m40 90 19-20 17-3 34-43-11 27-13 6-9 16-10-1Zm70-66 15 17 8 2 24 26-24-16-11-3 6 11-13-11Z"/>
    <path fill="url(#hatch)" d="M0 110 58 71l14 3 12-8 26-42 30 60 41 18-96 32Z"/>
    <path fill="#265e51" d="M0 69 23 88 54 92 83 109 110 107 150 88 165 93 209 66 224 65 240 58V166H0Z"/>
    <path fill="#19483e" d="M0 98 28 107 54 103 82 122 118 126 159 113 183 96 209 93 240 75v91H0Z"/>
    <path fill="#103b33" d="M0 110 71 133l47-4 36 4 29-14 24 1 33-18v64H0Z"/>
    <path stroke="#cbdbac" strokeWidth=".9" strokeOpacity=".85" d="m201 26 5 1 3-4m-24-5 4 1 3-4m-10 13 3 1 2-3"/>
  </svg>;
}
