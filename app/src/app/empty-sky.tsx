/**
 * The night over an empty planning page, drawn in the manner of Home's
 * (nightscape.svg). One land and one set of stars, and in the middle of the
 * sky what the page is about: a path of stars for the order of scenes, the
 * moon's phases for time, a question no star has finished, two moons that
 * agree, three arcs under way at once, and a balance that holds.
 */
import type { ReactNode } from "react";
import type { InspectorView } from "./inspector-model";

const STARS: readonly (readonly [x: number, y: number, r: number])[] = [
  [34, 92, 0.8],
  [58, 41, 1.2],
  [92, 128, 0.7],
  [104, 70, 0.9],
  [131, 24, 1.1],
  [158, 106, 0.8],
  [176, 52, 0.7],
  [212, 18, 0.9],
  [232, 88, 0.6],
  [266, 30, 0.7],
  [318, 14, 0.9],
  [446, 12, 0.7],
  [498, 26, 1],
  [530, 84, 0.6],
  [556, 38, 0.8],
  [592, 100, 0.8],
  [604, 20, 1.2],
  [640, 62, 0.7],
  [668, 116, 0.9],
  [686, 34, 0.8],
  [718, 78, 1.2],
  [738, 48, 0.7],
];

/** A four-pointed star, as on Home. */
const Star = ({ x, y, size }: { x: number; y: number; size: number }) => (
  <path
    d="M0-9Q1-1 6 0Q1 1 0 9Q-1 1-6 0Q-1-1 0-9"
    fill="#f6dba8"
    transform={`translate(${x} ${y}) scale(${size})`}
  />
);

const PATH = [
  [204, 124],
  [288, 74],
  [378, 108],
  [464, 50],
  [566, 78],
] as const;

/** The first star is lit. The rest wait their turn. */
function ScenePath() {
  const line = (points: readonly (readonly [number, number])[]) =>
    `M${points.map((p) => p.join(" ")).join("L")}`;
  return (
    <>
      <path d={line(PATH.slice(0, 2))} stroke="url(#empty-lit)" />
      <path
        d={line(PATH.slice(1))}
        stroke="#d1b37a"
        strokeDasharray="1 6"
        strokeLinecap="round"
        opacity=".75"
      />
      {PATH.map(([x, y], i) => (
        <g key={x}>
          <circle
            cx={x}
            cy={y}
            r={i === 0 ? 17 : 11}
            fill="#1c1f29"
            stroke="#d1b37a"
            opacity={i === 0 ? 1 : 0.7}
          />
          {i === 0 ? (
            <Star x={x} y={y} size={1.35} />
          ) : (
            <circle cx={x} cy={y} r="2" fill="#f6dba8" opacity=".75" />
          )}
          <text
            x={x}
            y={y + (i === 0 ? 36 : 29)}
            textAnchor="middle"
            className="empty-sky-number"
            opacity={i === 0 ? 1 : 0.65}
          >
            {i + 1}
          </text>
        </g>
      ))}
    </>
  );
}

const PHASES = [0.06, 0.28, 0.6, 1, 0.6, 0.28, 0.06] as const;

/** One turn of the moon, over the arc it travels. */
function Phases() {
  return (
    <>
      <path d="M118 176Q380-52 642 176" stroke="#d1b37a" opacity=".5" />
      <path
        d="M118 188Q380-40 642 188"
        stroke="#d1b37a"
        strokeDasharray="1 7"
        opacity=".5"
      />
      {PHASES.map((lit, i) => {
        const t = 0.08 + (i * 0.84) / 6;
        const x = 118 + 524 * t;
        const y = 176 * (1 - t) ** 2 - 104 * t * (1 - t) + 176 * t ** 2;
        const r = i === 3 ? 34 : 15 + 3 * Math.min(i, 6 - i);
        return (
          <g
            // The phases never change places.
            // biome-ignore lint/suspicious/noArrayIndexKey: as above
            key={i}
            transform={`translate(${x} ${y})${i > 3 ? " scale(-1 1)" : ""}`}
          >
            <circle r={r} fill="#242836" stroke="#d1b37a" strokeOpacity=".5" />
            {lit === 1 ? (
              <circle r={r} fill="url(#empty-moon)" />
            ) : (
              <path
                d={`M0-${r}A${r} ${r} 0 0 1 0 ${r}A${r * Math.abs(1 - 2 * lit)} ${r} 0 0 ${lit < 0.5 ? 0 : 1} 0-${r}Z`}
                fill="url(#empty-moon)"
              />
            )}
          </g>
        );
      })}
    </>
  );
}

const QUESTION = [
  [338, 72],
  [352, 40],
  [386, 26],
  [418, 44],
  [424, 78],
  [398, 104],
  [380, 134],
] as const;

/** Its last star hasn't been found. */
function Question() {
  return (
    <>
      <circle cx="380" cy="106" r="102" stroke="#d1b37a" opacity=".32" />
      <circle
        cx="380"
        cy="106"
        r="94"
        stroke="#d1b37a"
        strokeDasharray="1 6"
        opacity=".5"
      />
      <path
        d={`M${QUESTION.map((p) => p.join(" ")).join("L")}`}
        stroke="#e2c38b"
        strokeLinejoin="round"
      />
      {QUESTION.map(([x, y], i) => (
        <Star key={y} x={x} y={y} size={i % 2 ? 0.95 : 1.35} />
      ))}
      <circle
        cx="380"
        cy="172"
        r="9"
        stroke="#f6dba8"
        strokeDasharray="2.5 3.2"
      />
    </>
  );
}

/** Each on its own course, and in step. */
function TwoMoons() {
  return (
    <>
      <g stroke="#d1b37a">
        <circle cx="316" cy="104" r="86" opacity=".6" />
        <circle cx="444" cy="104" r="86" opacity=".6" />
        <circle cx="316" cy="104" r="76" strokeDasharray="1 6" opacity=".55" />
        <circle cx="444" cy="104" r="76" strokeDasharray="1 6" opacity=".55" />
      </g>
      <circle cx="316" cy="104" r="42" fill="url(#empty-moon)" />
      <circle cx="444" cy="104" r="42" fill="url(#empty-pale)" />
      <Star x={380} y={104} size={1.9} />
      <circle cx="380" cy="46.5" r="2.4" fill="#f6dba8" />
      <circle cx="380" cy="161.5" r="2.4" fill="#f6dba8" />
    </>
  );
}

const ARCS = [
  { from: 150, to: 470, height: 128 },
  { from: 250, to: 610, height: 156 },
  { from: 330, to: 520, height: 74 },
] as const;

/** Arcs that overlap, each with its beginning and its end. */
function Arcs() {
  const ground = 186;
  return ARCS.map(({ from, to, height }, i) => (
    <g key={from}>
      <path
        d={`M${from} ${ground}Q${(from + to) / 2} ${ground - 2 * height} ${to} ${ground}`}
        stroke={i === 1 ? "#e2c38b" : "#d1b37a"}
        strokeDasharray={i === 1 ? undefined : "1 6"}
        strokeLinecap="round"
        opacity={i === 1 ? 1 : 0.7}
      />
      <Star x={from} y={ground} size={0.95} />
      <Star x={(from + to) / 2} y={ground - height} size={i === 1 ? 1.7 : 1} />
      <circle
        cx={to}
        cy={ground}
        r="6"
        stroke="#f6dba8"
        strokeDasharray="2.5 3.2"
      />
    </g>
  ));
}

/** A balance hung from a star, level. */
function Balance() {
  const pan = (x: number) => (
    <g key={x}>
      <path d={`M${x} 74L${x - 40} 146M${x} 74L${x + 40} 146`} opacity=".7" />
      <path d={`M${x - 46} 146Q${x} 190 ${x + 46} 146Z`} fill="#242836" />
      <circle cx={x} cy="132" r="14" fill="url(#empty-moon)" stroke="none" />
    </g>
  );
  return (
    <>
      <g stroke="#d1b37a" strokeLinejoin="round">
        <circle cx="380" cy="104" r="92" strokeDasharray="1 6" opacity=".5" />
        <path d="M264 74Q380 50 496 74" stroke="#e2c38b" />
        <path d="M380 62V192M350 196Q380 184 410 196" />
        {[264, 496].map(pan)}
      </g>
      <Star x={380} y={44} size={1.9} />
      <Star x={264} y={74} size={0.8} />
      <Star x={496} y={74} size={0.8} />
    </>
  );
}

const skies = {
  "reader-order": ScenePath,
  timeline: Phases,
  questions: Question,
  contradictions: TwoMoons,
  etudes: Arcs,
  rules: Balance,
} satisfies Record<InspectorView, () => ReactNode>;

const PINE =
  "M0 0l-2 10 1-1-4 8 3-1-5 8 4-2-5 9 5-2-7 10 6-2-8 11 9-3-1 3 3-2v10h2V45l9 4-3-5 5 2-8-10 5 2-6-9 6 2-6-9 4 1-5-7 3 1-4-8h1Z";
const PINES = [
  [18, 176, 1.5],
  [46, 200, 1.15],
  [72, 186, 1.35],
  [98, 214, 0.95],
  [122, 222, 0.8],
  [148, 234, 0.6],
  [612, 234, 0.6],
  [640, 218, 0.9],
  [664, 206, 1.1],
  [692, 184, 1.4],
  [720, 200, 1.15],
  [744, 172, 1.6],
] as const;

export function EmptySky({ view }: { view: InspectorView }) {
  const Middle = skies[view];
  return (
    <svg
      className="empty-sky"
      viewBox="0 0 760 290"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <radialGradient id="empty-glow">
          <stop stopColor="#5a6073" stopOpacity=".62" />
          <stop offset=".55" stopColor="#3b4152" stopOpacity=".34" />
          <stop offset="1" stopColor="#171a20" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="empty-moon">
          <stop stopColor="#f4d592" />
          <stop offset=".52" stopColor="#f9e7bc" />
          <stop offset="1" stopColor="#c99256" />
        </linearGradient>
        <linearGradient id="empty-pale">
          <stop stopColor="#8f96ab" />
          <stop offset=".5" stopColor="#d6dae6" />
          <stop offset="1" stopColor="#a4abc0" />
        </linearGradient>
        <linearGradient id="empty-lit">
          <stop stopColor="#f6dba8" />
          <stop offset="1" stopColor="#d1b37a" stopOpacity=".6" />
        </linearGradient>
        <linearGradient id="empty-far" x2="0" y2="1">
          <stop stopColor="#5d6376" />
          <stop offset="1" stopColor="#2c303d" />
        </linearGradient>
      </defs>
      <ellipse cx="380" cy="128" rx="376" ry="150" fill="url(#empty-glow)" />
      <g fill="#ffe3ae">
        {STARS.map(([x, y, r]) => (
          <circle key={x} cx={x} cy={y} r={r} />
        ))}
      </g>
      <Star x={76} y={74} size={0.9} />
      <Star x={690} y={86} size={1} />
      <Star x={624} y={36} size={0.6} />
      <path
        fill="url(#empty-far)"
        d="M0 214 62 176l30 18 52-44 36 34 22-8 50 38 46-14 60 22 54-20 48 14 46-26 34 12 52-48 40 36 24-10 104 40v70H0Z"
      />
      <path
        fill="#a7aab7"
        opacity=".5"
        d="m92 194 52-44 36 34-24-14-10 6-8-10-14 18Zm448-4 52-36 40 36-26-18-10 8-10-10-14 16Z"
      />
      <Middle />
      <path
        fill="#262b3b"
        d="M0 226q96 6 166 24l92-8 104 14 96-16 108 8q92-26 194-28v70H0Z"
      />
      <g fill="#14161f">
        {PINES.map(([x, y, size]) => (
          <path
            key={x}
            d={PINE}
            transform={`translate(${x} ${y}) scale(${size})`}
          />
        ))}
        <path d="M0 248q118 0 214 22 166 12 330 0 108-24 216-24v44H0Z" />
      </g>
    </svg>
  );
}
