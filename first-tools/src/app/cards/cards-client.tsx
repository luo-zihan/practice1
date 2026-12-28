"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { GENRES, type Genre, type Song } from "../lottery/genres";
import styles from "./cards.module.css";

type Rarity = "N" | "R" | "SR" | "SSR";

const RARITY: Record<
  Rarity,
  { weight: number; rank: number; label: string; stars: number; color: string }
> = {
  N: { weight: 55, rank: 0, label: "普通", stars: 1, color: "#a1a1aa" },
  R: { weight: 30, rank: 1, label: "稀有", stars: 2, color: "#60a5fa" },
  SR: { weight: 12, rank: 2, label: "超稀有", stars: 3, color: "#c084fc" },
  SSR: { weight: 3, rank: 3, label: "傳說", stars: 4, color: "#fbbf24" },
};
const RARITY_ORDER: readonly Rarity[] = ["N", "R", "SR", "SSR"];
const RARITY_CLASS: Record<Rarity, string> = {
  N: styles.rN,
  R: styles.rR,
  SR: styles.rSR,
  SSR: styles.rSSR,
};

const PACK_SIZE = 5;
const STORAGE_KEY = "music-cards-v1";

type Entry = { genre: Genre; song: Song; key: string };

/** 卡池：每一首歌就是一張卡 */
const POOL: readonly Entry[] = GENRES.flatMap((genre) =>
  genre.songs.map((song) => ({ genre, song, key: `${genre.id}:${song.title}` })),
);

type Card = Entry & { uid: string; rarity: Rarity; isNew: boolean };
type Owned = { count: number; best: Rarity };
type Collection = { draws: number; owned: Record<string, Owned> };

const EMPTY: Collection = { draws: 0, owned: {} };

const pick = <T,>(arr: readonly T[]): T =>
  arr[Math.floor(Math.random() * arr.length)];

/** 依權重抽稀有度；min 用於保底 */
function rollRarity(min: Rarity = "N"): Rarity {
  const options = RARITY_ORDER.filter((r) => RARITY[r].rank >= RARITY[min].rank);
  const total = options.reduce((sum, r) => sum + RARITY[r].weight, 0);
  let x = Math.random() * total;
  for (const r of options) {
    x -= RARITY[r].weight;
    if (x < 0) return r;
  }
  return options[options.length - 1];
}

function loadCollection(): Collection {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return EMPTY;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.draws === "number" && parsed.owned && typeof parsed.owned === "object") {
      return parsed as Collection;
    }
  } catch {
    // 無痕模式或資料損壞時，當作新圖鑑
  }
  return EMPTY;
}

function saveCollection(c: Collection) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(c));
  } catch {
    // 存不了就算了，不影響抽卡
  }
}

const searchUrl = (s: Song) =>
  `https://www.youtube.com/results?search_query=${encodeURIComponent(`${s.artist ?? ""} ${s.title}`.trim())}`;

export default function CardsClient() {
  const [hand, setHand] = useState<Card[]>([]);
  const [flipped, setFlipped] = useState<Set<string>>(new Set());
  const [collection, setCollection] = useState<Collection>(EMPTY);
  const batch = useRef(0);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  useEffect(() => {
    // 圖鑑只存在瀏覽器裡，掛載後才讀，避免 SSR 不一致
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCollection(loadCollection());
    const t = timers.current;
    return () => t.forEach(clearTimeout);
  }, []);

  function clearTimers() {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  }

  function draw(size: number) {
    clearTimers();
    const rarities = Array.from({ length: size }, () => rollRarity());
    // 多抽保底：至少一張 R 以上
    if (size > 1 && !rarities.some((r) => r !== "N")) {
      rarities[size - 1] = rollRarity("R");
    }

    batch.current += 1;
    const seen = new Set(Object.keys(collection.owned));
    const cards: Card[] = rarities.map((rarity, i) => {
      const entry = pick(POOL);
      const isNew = !seen.has(entry.key);
      seen.add(entry.key);
      return { ...entry, rarity, isNew, uid: `${batch.current}-${i}` };
    });

    const owned = { ...collection.owned };
    for (const c of cards) {
      const prev = owned[c.key];
      owned[c.key] = {
        count: (prev?.count ?? 0) + 1,
        best: prev && RARITY[prev.best].rank >= RARITY[c.rarity].rank ? prev.best : c.rarity,
      };
    }
    const next = { draws: collection.draws + size, owned };
    setCollection(next);
    saveCollection(next);

    setHand(cards);
    setFlipped(new Set());
  }

  function flip(uid: string) {
    setFlipped((prev) => new Set(prev).add(uid));
  }

  function flipAll() {
    clearTimers();
    hand
      .filter((c) => !flipped.has(c.uid))
      .forEach((c, i) => {
        timers.current.push(setTimeout(() => flip(c.uid), i * 180));
      });
  }

  function resetCollection() {
    if (!window.confirm("確定要清空圖鑑嗎？")) return;
    setCollection(EMPTY);
    saveCollection(EMPTY);
  }

  const allFlipped = hand.length > 0 && hand.every((c) => flipped.has(c.uid));
  const best = hand.reduce<Rarity | null>(
    (b, c) => (b === null || RARITY[c.rarity].rank > RARITY[b].rank ? c.rarity : b),
    null,
  );
  const newCount = hand.filter((c) => c.isNew).length;
  const ownedCount = Object.keys(collection.owned).length;

  return (
    <div className="flex w-full max-w-4xl flex-col items-center gap-8">
      <div className="flex flex-wrap justify-center gap-3">
        <button
          type="button"
          onClick={() => draw(1)}
          className="rounded-full bg-white px-8 py-3 text-lg font-bold text-purple-900 shadow-lg shadow-purple-500/30 transition hover:scale-105 active:scale-95"
        >
          單抽
        </button>
        <button
          type="button"
          onClick={() => draw(PACK_SIZE)}
          className="rounded-full bg-gradient-to-r from-amber-300 to-pink-400 px-8 py-3 text-lg font-bold text-purple-950 shadow-lg shadow-pink-500/30 transition hover:scale-105 active:scale-95"
        >
          {PACK_SIZE} 連抽
          <span className="ml-2 text-xs font-semibold opacity-70">保底 R</span>
        </button>
      </div>

      <div className="flex min-h-[14rem] flex-wrap items-start justify-center gap-4">
        {hand.length === 0 && (
          <p className="self-center text-lg text-white/70">每首歌都是一張卡，抽抽看今天會遇到哪一首！</p>
        )}
        {hand.map((card, i) => (
          <CardView
            key={card.uid}
            card={card}
            index={i}
            flipped={flipped.has(card.uid)}
            onFlip={() => flip(card.uid)}
          />
        ))}
      </div>

      <div className="h-10 text-center" aria-live="polite">
        {hand.length > 0 && !allFlipped && (
          <button
            type="button"
            onClick={flipAll}
            className="rounded-full border border-white/30 px-6 py-2 text-white/90 transition hover:bg-white/10"
          >
            點卡片翻開，或 全部翻開
          </button>
        )}
        {allFlipped && best && (
          <p className="text-lg text-white/85">
            本次最高：
            <span className="font-black" style={{ color: RARITY[best].color }}>
              {best} {RARITY[best].label}
            </span>
            {newCount > 0 && <span className="ml-3 text-emerald-300">新收錄 {newCount} 張！</span>}
          </p>
        )}
      </div>

      <details className="w-full max-w-3xl rounded-2xl border border-white/15 bg-white/5 p-4 open:bg-white/10">
        <summary className="cursor-pointer select-none font-bold">
          📖 我的圖鑑　{ownedCount} / {POOL.length}
          <span className="ml-3 text-sm font-normal text-white/60">累計抽了 {collection.draws} 張</span>
        </summary>
        <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-white/10">
          <div
            className="h-full rounded-full bg-gradient-to-r from-emerald-300 to-sky-400 transition-all"
            style={{ width: `${(ownedCount / POOL.length) * 100}%` }}
          />
        </div>
        <div className="mt-4 space-y-4">
          {GENRES.map((g) => (
            <div key={g.id}>
              <h3 className="mb-2 text-sm font-bold" style={{ color: `hsl(${g.hue} 90% 75%)` }}>
                {g.emoji} {g.name}
              </h3>
              <ul className="flex flex-wrap gap-2">
                {g.songs.map((s) => {
                  const o = collection.owned[`${g.id}:${s.title}`];
                  return (
                    <li
                      key={s.title}
                      className={`rounded-lg border px-2.5 py-1 text-sm ${o ? "bg-white/10" : "border-white/10 text-white/35"}`}
                      style={o ? { borderColor: RARITY[o.best].color } : undefined}
                    >
                      {o ? (
                        <>
                          <span className="mr-1.5 text-xs font-black" style={{ color: RARITY[o.best].color }}>
                            {o.best}
                          </span>
                          {s.title}
                          {o.count > 1 && <span className="ml-1 text-xs text-white/50">×{o.count}</span>}
                        </>
                      ) : (
                        "？？？"
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
        {ownedCount > 0 && (
          <button
            type="button"
            onClick={resetCollection}
            className="mt-4 text-sm text-white/50 underline hover:text-white/80"
          >
            清空圖鑑
          </button>
        )}
      </details>
    </div>
  );
}

function CardView({
  card,
  index,
  flipped,
  onFlip,
}: {
  card: Card;
  index: number;
  flipped: boolean;
  onFlip: () => void;
}) {
  const r = RARITY[card.rarity];
  const vars = {
    "--i": index,
    "--hue": card.genre.hue,
    "--rarity": r.color,
  } as CSSProperties;

  return (
    <div
      className={`${styles.card} ${styles.deal} ${RARITY_CLASS[card.rarity]} ${flipped ? styles.flipped : ""}`}
      style={vars}
    >
      <div className={styles.inner}>
        {/* 背面：稀有度越高，光芒越強（偷偷暗示） */}
        <button
          type="button"
          onClick={onFlip}
          className={`${styles.face} ${styles.back}`}
          tabIndex={flipped ? -1 : 0}
          aria-hidden={flipped}
          aria-label={`翻開第 ${index + 1} 張卡`}
        >
          <span className={styles.emblem}>♪</span>
        </button>

        {/* 正面 */}
        <div className={`${styles.face} ${styles.front}`} aria-hidden={!flipped}>
          <div className="flex items-center justify-between">
            <span
              className="rounded-md bg-black/40 px-1.5 py-0.5 text-xs font-black"
              style={{ color: r.color }}
            >
              {card.rarity}
            </span>
            {card.isNew && (
              <span className="rounded-md bg-emerald-400 px-1.5 py-0.5 text-[10px] font-black text-emerald-950">
                NEW
              </span>
            )}
          </div>

          <div className="flex flex-1 flex-col items-center justify-center">
            <span className="text-5xl drop-shadow-lg">{card.genre.emoji}</span>
            <span className="mt-1 text-xs font-semibold text-white/75">
              {card.genre.name}
              {card.genre.name !== card.genre.en && ` · ${card.genre.en}`}
            </span>
          </div>

          <div className="rounded-lg bg-black/35 p-2">
            <p className="line-clamp-2 text-sm font-black leading-tight">{card.song.title}</p>
            {card.song.artist && (
              <p className="mt-0.5 truncate text-[11px] text-white/65">{card.song.artist}</p>
            )}
            <div className="mt-1 flex items-center justify-between">
              <span className="text-xs tracking-tighter" style={{ color: r.color }}>
                {"★".repeat(r.stars)}
              </span>
              <a
                href={searchUrl(card.song)}
                target="_blank"
                rel="noopener noreferrer"
                tabIndex={flipped ? 0 : -1}
                className="rounded-md bg-white/15 px-1.5 py-0.5 text-[11px] hover:bg-white/30"
              >
                ▶ 聽
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
