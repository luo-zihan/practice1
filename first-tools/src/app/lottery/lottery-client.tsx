"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { GENRES, type Genre } from "./genres";
import styles from "./lottery.module.css";

type Variant = "shake" | "spin" | "slot" | "orbit" | "burst" | "cat";

/** 抽到這個風格時，一律播放小貓噴鼻血的特別動畫 */
const SPECIAL_GENRE_ID = "xiachen";

// 一般抽籤可用的動畫（cat 是下沉限定，不在這裡）
const VARIANTS: readonly Variant[] = ["shake", "spin", "slot", "orbit", "burst"];

const VARIANT_LABEL: Record<Variant, string> = {
  shake: "搖籤",
  spin: "旋轉籤筒",
  slot: "命運跑馬燈",
  orbit: "星光環繞",
  burst: "籤枝亂舞",
  cat: "小貓噴鼻血（下沉限定）",
};

const CAPTIONS = [
  "籤神正在聆聽你的心情…",
  "搖一搖，今天的旋律快出現了…",
  "音符正在排隊中…",
  "宇宙正在幫你挑歌…",
  "等等，好像聽到鼓聲了…",
  "把耳朵準備好…",
];

// 籤筒裡固定的籤枝外觀（不隨機，避免 SSR / hydration 不一致）
const STICKS = [
  { left: 22, rot: -14, height: 150 },
  { left: 32, rot: -7, height: 168 },
  { left: 42, rot: -3, height: 158 },
  { left: 50, rot: 2, height: 176 },
  { left: 58, rot: 6, height: 160 },
  { left: 67, rot: 10, height: 170 },
  { left: 76, rot: 15, height: 152 },
];

type Particle = {
  dx: number;
  dy: number;
  rot: number;
  delay: number;
  hue: number;
  size: number;
  start: number;
  radius: number;
};

type Draw = {
  id: number;
  variant: Variant;
  duration: number;
  hue: number;
  dir: 1 | -1;
  amp: number;
  speed: number;
  turns: number;
  jump: number;
  flight: number;
  decel: number;
  slotStart: number;
  particles: Particle[];
  caption: string;
  result: Genre;
};

const rand = (min: number, max: number) => min + Math.random() * (max - min);
const pick = <T,>(arr: readonly T[]): T =>
  arr[Math.floor(Math.random() * arr.length)];

/** 產生一次抽籤：動畫種類不與上一次重複，且所有參數都隨機 */
function createDraw(prev: Draw | null): Draw {
  const result = pick(GENRES.filter((g) => g.id !== prev?.result.id));
  const isSpecial = result.id === SPECIAL_GENRE_ID;
  const variant: Variant = isSpecial
    ? "cat"
    : pick(VARIANTS.filter((v) => v !== prev?.variant));
  const hue = Math.floor(rand(0, 360));
  const count = Math.floor(rand(10, 22));

  return {
    id: (prev?.id ?? 0) + 1,
    variant,
    duration: Math.round(isSpecial ? rand(3800, 4400) : rand(2200, 3400)),
    hue,
    dir: Math.random() < 0.5 ? 1 : -1,
    amp: rand(8, 20),
    speed: rand(0.12, 0.25),
    turns: Math.floor(rand(2, 6)),
    jump: rand(20, 50),
    flight: rand(0.7, 1.2),
    decel: rand(1.06, 1.12),
    slotStart: Math.floor(rand(0, GENRES.length)),
    particles: Array.from({ length: count }, () => ({
      dx: rand(-150, 150),
      dy: rand(-230, -80),
      rot: rand(-540, 540),
      delay: rand(0, 1),
      hue: (hue + rand(-60, 60) + 360) % 360,
      size: rand(6, 14),
      start: rand(0, 360),
      radius: rand(80, 130),
    })),
    caption: isSpecial ? "咦？籤筒裡跑出一隻小貓…" : pick(CAPTIONS),
    result,
  };
}

type Phase = "idle" | "drawing" | "revealed";

export default function LotteryClient() {
  const [phase, setPhase] = useState<Phase>("idle");
  const [draw, setDraw] = useState<Draw | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  function handleDraw() {
    if (phase === "drawing") return;
    const next = createDraw(draw);
    setDraw(next);
    setPhase("drawing");
    timer.current = setTimeout(() => setPhase("revealed"), next.duration);
  }

  const drawing = phase === "drawing" && draw;
  const revealed = phase === "revealed" && draw;

  return (
    <div className="flex flex-col items-center gap-8">
      {drawing && draw.variant === "cat" ? (
        <CatScene key={draw.id} draw={draw} />
      ) : (
        <Jar draw={draw} phase={phase} />
      )}

      <div className="h-16 text-center">
        {drawing && draw.variant === "slot" && <SlotReel key={draw.id} draw={draw} />}
        {drawing && draw.variant !== "slot" && (
          <p className="animate-pulse text-lg text-white/80">{draw.caption}</p>
        )}
        {phase === "idle" && (
          <p className="text-lg text-white/70">今天想聽什麼？交給籤筒決定吧！</p>
        )}
      </div>

      <button
        type="button"
        onClick={handleDraw}
        disabled={phase === "drawing"}
        className="rounded-full bg-white px-10 py-3 text-lg font-bold text-purple-900 shadow-lg shadow-purple-500/30 transition hover:scale-105 active:scale-95 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:scale-100"
      >
        {phase === "idle" ? "抽今日風格" : phase === "drawing" ? "抽籤中…" : "再抽一次"}
      </button>

      <div aria-live="polite" className="w-full">
        {revealed && <ResultCard key={draw.id} draw={draw} />}
      </div>
    </div>
  );
}

function Jar({ draw, phase }: { draw: Draw | null; phase: Phase }) {
  const drawing = phase === "drawing" && draw !== null;

  let jarClass = "";
  if (drawing) {
    const classes: Record<Variant, string | undefined> = {
      shake: styles.shake,
      spin: styles.spin,
      slot: styles.pulse,
      orbit: styles.pulse,
      burst: styles.bounce,
      cat: undefined, // 小貓動畫由 CatScene 負責，不會用到籤筒
    };
    jarClass = classes[draw.variant] ?? "";
  }

  const vars = {
    "--hue": draw?.hue ?? 280,
    "--duration": `${draw?.duration ?? 0}ms`,
    "--speed": `${draw?.speed ?? 0.2}s`,
    "--amp": `${draw?.amp ?? 0}deg`,
    "--turns": draw?.turns ?? 0,
    "--dir": draw?.dir ?? 1,
    "--jump": `${draw?.jump ?? 0}px`,
  } as CSSProperties;

  const accent = phase === "revealed" && draw ? draw.result.hue : (draw?.hue ?? 280);

  return (
    <div className="relative h-72 w-56" style={vars}>
      <div className={`${styles.glow} pointer-events-none absolute -inset-12 rounded-full`} />

      {/* 籤筒本體：key 讓每次抽籤都重新播放動畫 */}
      <div key={drawing ? draw.id : "still"} className={`relative h-full w-full ${jarClass}`}>
        {STICKS.map((s, i) => (
          <div
            key={i}
            className="absolute bottom-24 w-3 rounded-t-full border border-amber-900/40 bg-gradient-to-b from-amber-200 to-amber-500"
            style={{
              left: `${s.left}%`,
              height: s.height,
              transform: `translateX(-50%) rotate(${s.rot}deg)`,
              transformOrigin: "50% 100%",
            }}
          />
        ))}
        <div
          className="absolute bottom-0 left-1/2 flex h-44 w-44 -translate-x-1/2 items-center justify-center rounded-t-xl rounded-b-[2.5rem] border-4 border-white/30 shadow-2xl transition-colors duration-500"
          style={{
            background: `linear-gradient(160deg, hsl(${accent} 70% 55%), hsl(${accent} 70% 30%))`,
          }}
        >
          <span className="text-5xl font-black text-white/90 drop-shadow">籤</span>
        </div>
      </div>

      {/* 星光環繞粒子 */}
      {drawing &&
        draw.variant === "orbit" &&
        draw.particles.map((p, i) => (
          <span
            key={`${draw.id}-${i}`}
            className={`${styles.orbit} pointer-events-none absolute left-1/2 top-1/2 rounded-full`}
            style={
              {
                width: p.size,
                height: p.size,
                marginLeft: -p.size / 2,
                marginTop: -p.size / 2,
                background: `hsl(${p.hue} 95% 70%)`,
                boxShadow: `0 0 12px hsl(${p.hue} 95% 70%)`,
                "--start": `${p.start}deg`,
                "--r": `${p.radius}px`,
                "--delay": `${p.delay * 0.3}s`,
              } as CSSProperties
            }
          />
        ))}

      {/* 籤枝亂舞粒子 */}
      {drawing &&
        draw.variant === "burst" &&
        draw.particles.map((p, i) => (
          <span
            key={`${draw.id}-${i}`}
            className={`${styles.fly} pointer-events-none absolute bottom-40 left-1/2 h-12 w-2 rounded-full`}
            style={
              {
                background: `hsl(${p.hue} 90% 65%)`,
                "--dx": `${p.dx}px`,
                "--dy": `${p.dy}px`,
                "--rot": `${p.rot}deg`,
                "--delay": `${p.delay}s`,
                "--flight": `${draw.flight}s`,
              } as CSSProperties
            }
          />
        ))}

      {/* 揭曉：中籤的那一支籤彈出來 */}
      {phase === "revealed" && draw && (
        <div
          key={`rise-${draw.id}`}
          className={`${styles.stickRise} absolute bottom-24 left-1/2 flex h-44 w-12 flex-col items-center justify-start gap-1 rounded-t-full border-2 border-white/60 pt-4 text-white shadow-xl`}
          style={{
            background: `linear-gradient(180deg, hsl(${draw.result.hue} 85% 60%), hsl(${draw.result.hue} 80% 40%))`,
          }}
        >
          <span className="text-2xl">{draw.result.emoji}</span>
          <span className="text-sm font-bold [writing-mode:vertical-rl]">
            {draw.result.name}
          </span>
        </div>
      )}
    </div>
  );
}

/**
 * 下沉限定動畫：小貓登場 → 看到結果眼睛變愛心、激動發抖 → 噴鼻血 → 幸福昏倒。
 * 所有階段共用 --duration，以百分比對齊時間軸；鼻血噴濺的數量與軌跡每次隨機。
 */
function CatScene({ draw }: { draw: Draw }) {
  const vars = {
    "--duration": `${draw.duration}ms`,
    "--amp": `${Math.max(4, draw.amp / 2)}deg`,
  } as CSSProperties;
  const bleedStart = draw.duration * 0.58;

  return (
    <div className="relative h-72 w-56" style={vars}>
      <div
        className={`${styles.glow} pointer-events-none absolute -inset-12 rounded-full`}
        style={{ "--hue": 345 } as CSSProperties}
      />
      <svg viewBox="0 0 200 240" className="relative h-full w-full overflow-visible">
        <g className={styles.catWrap}>
          {/* 身體與尾巴 */}
          <path d="M150 215 q40 -10 30 -50" stroke="#f0a050" strokeWidth="12" fill="none" strokeLinecap="round" />
          <ellipse cx="100" cy="200" rx="58" ry="36" fill="#f6b26b" />
          {/* 耳朵 */}
          <polygon points="48,70 60,18 92,52" fill="#f6b26b" />
          <polygon points="152,70 140,18 108,52" fill="#f6b26b" />
          <polygon points="58,60 64,32 82,52" fill="#ffc9d6" />
          <polygon points="142,60 136,32 118,52" fill="#ffc9d6" />
          {/* 頭 */}
          <circle cx="100" cy="100" r="60" fill="#f6b26b" />
          <path d="M80 48 q20 12 40 0" stroke="#e08a3c" strokeWidth="5" fill="none" strokeLinecap="round" />
          {/* 一般眼睛 */}
          <g className={styles.eyesNormal}>
            <circle cx="76" cy="95" r="9" fill="#2b2b2b" />
            <circle cx="124" cy="95" r="9" fill="#2b2b2b" />
            <circle cx="79" cy="92" r="3" fill="#fff" />
            <circle cx="127" cy="92" r="3" fill="#fff" />
          </g>
          {/* 愛心眼 */}
          <g className={styles.eyesHeart}>
            <path className={styles.heartbeat} d="M76 106 l-13 -13 a7.5 7.5 0 0 1 13 -8 a7.5 7.5 0 0 1 13 8 z" fill="#ff3b6b" />
            <path className={styles.heartbeat} d="M124 106 l-13 -13 a7.5 7.5 0 0 1 13 -8 a7.5 7.5 0 0 1 13 8 z" fill="#ff3b6b" />
          </g>
          {/* 腮紅 */}
          <g className={styles.blush}>
            <ellipse cx="62" cy="118" rx="11" ry="6" fill="#ff7b9c" />
            <ellipse cx="138" cy="118" rx="11" ry="6" fill="#ff7b9c" />
          </g>
          {/* 鼻子、嘴巴、鬍鬚 */}
          <polygon points="94,110 106,110 100,118" fill="#e0607e" />
          <path d="M100 118 q-8 10 -16 4 M100 118 q8 10 16 4" stroke="#7a4a2a" strokeWidth="2.5" fill="none" strokeLinecap="round" />
          <path d="M40 108 l30 4 M38 122 l32 -2 M160 108 l-30 4 M162 122 l-32 -2" stroke="#7a4a2a" strokeWidth="2" strokeLinecap="round" />
          {/* 鼻血 */}
          <rect className={styles.bloodStream} x="95" y="116" width="4" height="34" rx="2" fill="#d90429" />
          <rect className={styles.bloodStream} x="102" y="116" width="4" height="44" rx="2" fill="#d90429" />
          {draw.particles.map((p, i) => (
            <circle
              key={i}
              className={styles.drop}
              cx="100"
              cy="116"
              r={p.size / 3}
              fill="#e5383b"
              style={
                {
                  "--dx": `${p.dx * 0.6}px`,
                  "--dy": `${Math.abs(p.dy) * 0.5}px`,
                  "--delay": `${bleedStart + p.delay * 500}ms`,
                } as CSSProperties
              }
            />
          ))}
        </g>
        {/* 激動符號 */}
        <text x="160" y="40" className={styles.exclaim} fontSize="34" fontWeight="900" fill="#ffd166">
          !!
        </text>
        <text x="8" y="60" className={styles.floatHeart} fontSize="22" fill="#ff5d8f">
          ♥
        </text>
        <text x="172" y="96" className={styles.floatHeart} fontSize="16" fill="#ff5d8f" style={{ animationDelay: "0.4s" }}>
          ♥
        </text>
        <text x="100" y="28" textAnchor="middle" className={styles.puff} fontSize="30" fontWeight="900" fill="#ff4d6d">
          噗——！
        </text>
      </svg>
    </div>
  );
}

/** 跑馬燈：風格名稱快速輪播，逐漸減速，最後停在結果上 */
function SlotReel({ draw }: { draw: Draw }) {
  const [index, setIndex] = useState(draw.slotStart);

  useEffect(() => {
    let elapsed = 0;
    let delay = 45;
    let i = draw.slotStart;
    let t: ReturnType<typeof setTimeout>;

    const tick = () => {
      elapsed += delay;
      if (elapsed >= draw.duration - 200) {
        setIndex(GENRES.findIndex((g) => g.id === draw.result.id));
        return;
      }
      i = (i + 1) % GENRES.length;
      setIndex(i);
      delay *= draw.decel;
      t = setTimeout(tick, delay);
    };

    t = setTimeout(tick, delay);
    return () => clearTimeout(t);
  }, [draw]);

  const g = GENRES[index];
  return (
    <p
      className="text-4xl font-black tracking-wider"
      style={{ color: `hsl(${g.hue} 90% 72%)` }}
    >
      {g.emoji} {g.name}
    </p>
  );
}

function ResultCard({ draw }: { draw: Draw }) {
  const g = draw.result;
  return (
    <section
      className={`${styles.pop} mx-auto w-full max-w-xl rounded-3xl border border-white/15 bg-white/10 p-6 shadow-2xl backdrop-blur`}
      style={{ boxShadow: `0 20px 60px -20px hsl(${g.hue} 90% 55% / 0.6)` }}
    >
      <p className="text-sm text-white/60">本次動畫：{VARIANT_LABEL[draw.variant]}</p>
      <h2 className="mt-1 text-3xl font-black">
        {g.emoji} 今日風格：
        <span style={{ color: `hsl(${g.hue} 90% 72%)` }}>{g.name}</span>
        {g.name !== g.en && <span className="ml-2 text-lg font-medium text-white/60">{g.en}</span>}
      </h2>
      <p className="mt-2 text-white/80">{g.description}</p>

      <h3 className="mt-6 mb-3 font-bold text-white/90">推薦歌單</h3>
      <ol className="space-y-2">
        {g.songs.map((s, i) => (
          <li key={s.title}>
            <a
              href={`https://www.youtube.com/results?search_query=${encodeURIComponent(`${s.artist ?? ""} ${s.title}`.trim())}`}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-3 rounded-xl bg-white/5 px-4 py-2.5 transition hover:bg-white/15"
            >
              <span
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-bold text-black"
                style={{ background: `hsl(${g.hue} 90% 72%)` }}
              >
                {i + 1}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{s.title}</span>
                {s.artist && (
                  <span className="block truncate text-sm text-white/60">{s.artist}</span>
                )}
              </span>
              <span className="text-xs text-white/50">▶ 搜尋</span>
            </a>
          </li>
        ))}
      </ol>
    </section>
  );
}
