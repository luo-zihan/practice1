export type Song = {
  title: string;
  /** 未填寫時只用歌名搜尋 */
  artist?: string;
};

export type Genre = {
  id: string;
  name: string;
  en: string;
  emoji: string;
  /** 主色色相 (0–360)，用於結果卡片配色 */
  hue: number;
  description: string;
  songs: Song[];
};

export const GENRES: readonly Genre[] = [
  {
    id: "pop",
    name: "流行",
    en: "Pop",
    emoji: "🎤",
    hue: 330,
    description: "朗朗上口的旋律，最適合邊走路邊哼。",
    songs: [
      { title: "告白氣球", artist: "周杰倫" },
      { title: "小幸運", artist: "田馥甄" },
      { title: "光年之外", artist: "G.E.M. 鄧紫棋" },
      { title: "演員", artist: "薛之謙" },
      { title: "年少有為", artist: "李榮浩" },
      { title: "日不落", artist: "蔡依林" },
    ],
  },
  {
    id: "rock",
    name: "搖滾",
    en: "Rock",
    emoji: "🎸",
    hue: 0,
    description: "吉他破音一下，把今天的疲憊全部甩掉。",
    songs: [
      { title: "海闊天空", artist: "Beyond" },
      { title: "倔強", artist: "五月天" },
      { title: "孤勇者", artist: "陳奕迅" },
      { title: "怒放的生命", artist: "汪峰" },
      { title: "無地自容", artist: "黑豹樂隊" },
    ],
  },
  {
    id: "jazz",
    name: "爵士",
    en: "Jazz",
    emoji: "🎷",
    hue: 35,
    description: "慵懶的薩克斯風，配一杯咖啡剛剛好。",
    songs: [
      { title: "夜上海", artist: "周璇" },
      { title: "玫瑰玫瑰我愛你", artist: "姚莉" },
      { title: "夜來香", artist: "鄧麗君" },
      { title: "Fly Me to the Moon", artist: "Frank Sinatra" },
      { title: "Don't Know Why", artist: "Norah Jones" },
    ],
  },
  {
    id: "hiphop",
    name: "嘻哈",
    en: "Hip-Hop",
    emoji: "🎧",
    hue: 50,
    description: "跟著節拍點頭，今天的態度就是自信。",
    songs: [
      { title: "雙截棍", artist: "周杰倫" },
      { title: "本草綱目", artist: "周杰倫" },
      { title: "野狼disco", artist: "寶石Gem" },
      { title: "我愛台妹", artist: "MC HotDog 熱狗" },
      { title: "收斂水", artist: "蛋堡" },
    ],
  },
  {
    id: "electronic",
    name: "電子",
    en: "Electronic",
    emoji: "🎛️",
    hue: 190,
    description: "重拍一下，整個房間都變成舞池。",
    songs: [
      { title: "Faded", artist: "Alan Walker" },
      { title: "小蘋果", artist: "筷子兄弟" },
      { title: "卡路里", artist: "火箭少女101" },
      { title: "怪美的", artist: "蔡依林" },
      { title: "Wake Me Up", artist: "Avicii" },
    ],
  },
  {
    id: "rnb",
    name: "R&B",
    en: "R&B",
    emoji: "💜",
    hue: 275,
    description: "柔軟的律動與轉音，適合夜晚慢慢聽。",
    songs: [
      { title: "那個女孩", artist: "陶喆" },
      { title: "怪天氣", artist: "黃宣" },
      { title: "和你", artist: "余佳運" },
      { title: "普通朋友", artist: "陶喆" },
      { title: "壞殺手", artist: "探長" },
      { title: "小孩", artist: "羅森濤" },
      { title: "迷宮", artist: "依加" },
    ],
  },
  {
    id: "folk",
    name: "民謠",
    en: "Folk",
    emoji: "🪕",
    hue: 120,
    description: "一把木吉他，說一個溫柔的故事。",
    songs: [
      { title: "成都", artist: "趙雷" },
      { title: "南山南", artist: "馬頔" },
      { title: "董小姐", artist: "宋冬野" },
      { title: "理想三旬", artist: "陳鴻宇" },
      { title: "旅行的意義", artist: "陳綺貞" },
      { title: "早安晨之美", artist: "盧廣仲" },
    ],
  },
  {
    id: "guofeng",
    name: "古風",
    en: "Guofeng",
    emoji: "🏮",
    hue: 15,
    description: "一曲古韻，仗劍天涯，聽完彷彿穿越回江湖。",
    songs: [
      { title: "不染", artist: "毛不易" },
      { title: "不謂俠" },
      { title: "江湖之間" },
      { title: "須盡歡" },
      { title: "天下", artist: "張杰" },
    ],
  },
  {
    id: "foreign",
    name: "外語",
    en: "Foreign",
    emoji: "🌍",
    hue: 160,
    description: "聽不懂歌詞也沒關係，旋律一下就上頭。",
    songs: [
      { title: "Shape of You", artist: "Ed Sheeran" },
      { title: "See You Again", artist: "Wiz Khalifa ft. Charlie Puth" },
      { title: "Despacito", artist: "Luis Fonsi" },
      { title: "Lemon", artist: "米津玄師" },
      { title: "Dynamite", artist: "BTS" },
      { title: "Blinding Lights", artist: "The Weeknd" },
    ],
  },
  {
    id: "xiachen",
    name: "下沉",
    en: "Xiachen",
    emoji: "🫠",
    hue: 345,
    description: "接地氣的洗腦神曲，一聽就上頭，越聽越停不下來。",
    songs: [
      { title: "樂在其中" },
      { title: "夜南京" },
      { title: "大泡泡寶典" },
      { title: "欲" },
      { title: "Hush" },
      { title: "喝酒輔導班" },
    ],
  },
];
