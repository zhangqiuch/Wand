import { vectorLength } from '../recognition/geometry.js';

/** @typedef {import('../types.js').Vec2} Vec2 */
/** @typedef {import('../types.js').Spell} Spell */

const TAU = Math.PI * 2;

/** @param {number} t @returns {Vec2} */
const lerp2 = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

/** @param {number} cx @param {number} cy @param {number} r @param {number} start @param {number} end @param {number} steps @returns {Vec2[]} */
function arc(cx, cy, r, start, end, steps) {
  const out = [];
  for (let i = 0; i <= steps; i++) {
    const a = start + (end - start) * (i / steps);
    out.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
  }
  return out;
}

/** @param {Vec2} a @param {Vec2} b @param {number} steps @returns {Vec2[]} */
function line(a, b, steps = 8) {
  const out = [];
  for (let i = 0; i <= steps; i++) out.push(lerp2(a, b, i / steps));
  return out;
}

/** @param {Vec2} p0 @param {Vec2} p1 @param {Vec2} p2 @param {Vec2} p3 @param {number} steps @returns {Vec2[]} */
function cubic(p0, p1, p2, p3, steps = 16) {
  const out = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, u = 1 - t;
    out.push({
      x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
      y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y,
    });
  }
  return out;
}

/** @param {Vec2[][]} parts @returns {Vec2[]} */
function join(...parts) {
  const out = [];
  for (const part of parts) {
    for (const p of part) {
      const prev = out[out.length - 1];
      if (!prev || Math.hypot(prev.x - p.x, prev.y - p.y) > 0.002) out.push(p);
    }
  }
  return out;
}

/**
 * Resample a path so the ghost guide and recognition templates stay cheap and consistent.
 * @param {Vec2[]} points
 * @param {number} count
 * @returns {Vec2[]}
 */
export function resample(points, count = 48) {
  if (points.length < 2) return points.slice();
  const lengths = [0];
  for (let i = 1; i < points.length; i++) {
    lengths.push(lengths[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
  }
  const total = lengths[lengths.length - 1];
  if (total < 1e-6) return points.slice(0, count);
  const out = [];
  for (let i = 0; i < count; i++) {
    const target = (i / (count - 1)) * total;
    let j = 1;
    while (j < lengths.length - 1 && lengths[j] < target) j++;
    const t = (target - lengths[j - 1]) / Math.max(1e-9, lengths[j] - lengths[j - 1]);
    out.push(lerp2(points[j - 1], points[j], t));
  }
  return out;
}

// --- gesture path generators (normalized 0..1, y down) ---------------------

const lumos = join(
  arc(0.5, 0.42, 0.145, -Math.PI / 2, -Math.PI / 2 + TAU, 28),
  line({ x: 0.5, y: 0.42 }, { x: 0.5, y: 0.16 }, 8),
);

const incendio = join(
  line({ x: 0.30, y: 0.68 }, { x: 0.50, y: 0.24 }, 12),
  line({ x: 0.50, y: 0.24 }, { x: 0.70, y: 0.68 }, 12),
  line({ x: 0.70, y: 0.68 }, { x: 0.32, y: 0.68 }, 12),
  line({ x: 0.32, y: 0.68 }, { x: 0.82, y: 0.30 }, 10),
);

const wingardium = join(
  line({ x: 0.24, y: 0.36 }, { x: 0.48, y: 0.72 }, 12),
  line({ x: 0.48, y: 0.72 }, { x: 0.72, y: 0.30 }, 12),
  line({ x: 0.72, y: 0.30 }, { x: 0.80, y: 0.15 }, 8),
);

const aguamenti = join(
  cubic({ x: 0.20, y: 0.48 }, { x: 0.30, y: 0.24 }, { x: 0.42, y: 0.24 }, { x: 0.50, y: 0.44 }, 16),
  cubic({ x: 0.50, y: 0.44 }, { x: 0.58, y: 0.64 }, { x: 0.70, y: 0.64 }, { x: 0.78, y: 0.42 }, 16),
  line({ x: 0.78, y: 0.42 }, { x: 0.76, y: 0.70 }, 7),
);

const alohomora = join(
  arc(0.5, 0.47, 0.245, -Math.PI / 2, -Math.PI / 2 + TAU, 34),
  line({ x: 0.5, y: 0.47 }, { x: 0.5, y: 0.86 }, 10),
);

const locomotor = join(
  line({ x: 0.62, y: 0.18 }, { x: 0.28, y: 0.55 }, 12),
  line({ x: 0.28, y: 0.55 }, { x: 0.76, y: 0.55 }, 14),
  line({ x: 0.76, y: 0.55 }, { x: 0.76, y: 0.86 }, 10),
);

const meteolojinx = join(
  line({ x: 0.26, y: 0.25 }, { x: 0.74, y: 0.25 }, 14),
  line({ x: 0.74, y: 0.25 }, { x: 0.28, y: 0.70 }, 14),
  line({ x: 0.28, y: 0.70 }, { x: 0.76, y: 0.70 }, 14),
);

const arresto = join(
  line({ x: 0.24, y: 0.78 }, { x: 0.34, y: 0.26 }, 10),
  line({ x: 0.34, y: 0.26 }, { x: 0.46, y: 0.66 }, 10),
  line({ x: 0.46, y: 0.66 }, { x: 0.58, y: 0.26 }, 10),
  line({ x: 0.58, y: 0.26 }, { x: 0.74, y: 0.78 }, 10),
);

/** @type {Spell[]} */
export const SPELLS = [
  {
    id: 'lumos',
    order: 1,
    nameEn: 'Lumos',
    nameZh: '荧光闪烁',
    incantation: 'LOO-mos',
    pronunciation: '卢-莫斯',
    difficulty: '入门',
    color: '#ffd27a',
    accent: '#fff7d6',
    element: '光',
    gesture: {
      label: '小圆 + 向上提',
      hint: '先画一个小圆，回到起点后把杖尖轻轻向上一提，像点亮一盏灯。',
      points: resample(lumos),
    },
    effect: { summary: '光球升起，尘埃被点亮', duration: 3.4, tint: 'rgba(255, 211, 122, 0.16)' },
    tutorial: {
      title: '第一课 · 点亮魔法镜',
      prompt: '跟着金色光轨，慢慢画一个小圆，再向上提笔。',
      success: '魔法镜醒了。第一束光，来自你的魔杖。',
    },
  },
  {
    id: 'incendio',
    order: 2,
    nameEn: 'Incendio',
    nameZh: '火焰熊熊',
    incantation: 'in-SEN-dee-oh',
    pronunciation: '因-森-迪-欧',
    difficulty: '简单',
    color: '#ff7a2f',
    accent: '#ffd36b',
    element: '火',
    gesture: {
      label: '三角 + 右上挑',
      hint: '画一个闭合的三角形，收笔时向右上方挑出去，像擦出一串火星。',
      points: resample(incendio),
    },
    effect: { summary: '火龙卷腾起，火星四散', duration: 3.8, tint: 'rgba(255, 92, 32, 0.15)' },
    tutorial: {
      title: '第二课 · 火种',
      prompt: '先画三角，再向右上方挑笔。动作可以大一点，但不要甩手臂。',
      success: '火舌从杖尖窜起，又乖乖收回。',
    },
  },
  {
    id: 'wingardium',
    order: 3,
    nameEn: 'Wingardium Leviosa',
    nameZh: '悬浮咒',
    incantation: 'win-GAR-dee-um lev-ee-OH-sa',
    pronunciation: '温-加迪姆 · 勒维奥萨',
    difficulty: '进阶',
    color: '#c9a7ff',
    accent: '#f4e9ff',
    element: '悬浮',
    gesture: {
      label: '横 V + 上挑',
      hint: '先向左下再向右上写一个 V，最后向上轻轻一挑——记住，是“swish and flick”。',
      points: resample(wingardium),
    },
    effect: { summary: '紫色光带托起羽毛与尘埃', duration: 4.0, tint: 'rgba(174, 132, 255, 0.14)' },
    tutorial: {
      title: '第三课 · 让东西浮起来',
      prompt: '写一个横着的 V，收笔向上挑。手腕放松，动作要轻。',
      success: '羽毛停在半空，像在等你的下一句话。',
    },
  },
  {
    id: 'aguamenti',
    order: 4,
    nameEn: 'Aguamenti',
    nameZh: '清水如泉',
    incantation: 'AH-gwa-MEN-tee',
    pronunciation: '阿-瓜-门-蒂',
    difficulty: '进阶',
    color: '#4fd8ff',
    accent: '#bff4ff',
    element: '水',
    gesture: {
      label: '横向 S + 下坠',
      hint: '从左向右画一条横着的 S，最后把杖尖向下一坠，水就会从杖尖涌出来。',
      points: resample(aguamenti),
    },
    effect: { summary: '水龙划出弧线，水珠溅上屏幕', duration: 3.8, tint: 'rgba(79, 216, 255, 0.14)' },
    tutorial: {
      title: '第四课 · 清水如泉',
      prompt: '像写一个横着的 S，收笔向下坠。注意保持手腕高度。',
      success: '清水划出一道弧线，在空气里留下细小的彩虹。',
    },
  },
  {
    id: 'alohomora',
    order: 5,
    nameEn: 'Alohomora',
    nameZh: '阿拉霍洞开',
    incantation: 'ah-loh-hoh-MOR-ah',
    pronunciation: '阿拉霍-莫拉',
    difficulty: '进阶',
    color: '#ffc94d',
    accent: '#fff0b8',
    element: '解锁',
    gesture: {
      label: '大圆 + 竖直下顿',
      hint: '先画一个很大的圆，回到起点后竖直向下顿笔，像把钥匙插进锁孔。',
      points: resample(alohomora),
    },
    effect: { summary: '金色锁孔展开，门闩弹开', duration: 3.8, tint: 'rgba(255, 201, 77, 0.15)' },
    tutorial: {
      title: '第五课 · 打开第一道锁',
      prompt: '大圆要画满，收笔向下顿住。这个动作和 Lumos 很像，区别在最后一笔的方向。',
      success: '锁孔里的光一路跑开，门后传来轻轻的“咔哒”声。',
    },
  },
  {
    id: 'locomotor',
    order: 6,
    nameEn: 'Locomotor',
    nameZh: '移动咒',
    incantation: 'loh-koh-MOH-tor',
    pronunciation: '洛-科-莫-托',
    difficulty: '挑战',
    color: '#b7e36b',
    accent: '#f0ffb8',
    element: '移动',
    gesture: {
      label: '4 字形',
      hint: '像在空中写一个数字 4：先斜下，再横右，最后竖直向下穿过横线。',
      points: resample(locomotor),
    },
    effect: { summary: '书本与茶杯排着队跳起圆舞曲', duration: 4.2, tint: 'rgba(183, 227, 107, 0.13)' },
    tutorial: {
      title: '第六课 · 让房间动起来',
      prompt: '写一个“4”：斜下、横右、竖直下穿。中间不要停顿太久。',
      success: '书架上的书一本接一本跳下来，绕着你转了一圈。',
    },
  },
  {
    id: 'meteolojinx',
    order: 7,
    nameEn: 'Meteolojinx',
    nameZh: '气象咒',
    incantation: 'meh-tee-OH-loh-jinks',
    pronunciation: '梅-提-欧-洛-金克斯',
    difficulty: '挑战',
    color: '#8fd8ff',
    accent: '#e8fbff',
    element: '天气',
    gesture: {
      label: '大 Z 字',
      hint: '写一个很大的 Z：上横、斜下、下横。收笔时停一下，让雷云聚起来。',
      points: resample(meteolojinx),
    },
    effect: { summary: '乌云压顶，闪电与雨幕落下', duration: 4.6, tint: 'rgba(94, 132, 210, 0.20)' },
    tutorial: {
      title: '第七课 · 招来一场小雨',
      prompt: '写一个大 Z，三条线要清楚。收笔停半秒，等雷声。',
      success: '乌云在屏幕上方聚拢，第一滴雨落在你的脚边。',
    },
  },
  {
    id: 'arresto',
    order: 8,
    nameEn: 'Arresto Momentum',
    nameZh: '减震止速',
    incantation: 'ah-RES-toh moh-MEN-tum',
    pronunciation: '阿-雷斯-托 · 莫-门-图姆',
    difficulty: '大师',
    color: '#9fc9ff',
    accent: '#e8f3ff',
    element: '时间',
    gesture: {
      label: '竖直 M',
      hint: '像写一个 M：上、下、上、下，四次折返。最后一次向下时停住。',
      points: resample(arresto),
    },
    effect: { summary: '时间冻结，冰晶悬停，颜色褪去', duration: 4.6, tint: 'rgba(140, 180, 255, 0.16)' },
    tutorial: {
      title: '第八课 · 让时间停一下',
      prompt: '写一个竖直的 M，四次折返。最后一笔向下时，屏住呼吸。',
      success: '所有声音都慢了下来，连尘埃都停在空中。',
    },
  },
];

export const SPELL_BY_ID = Object.fromEntries(SPELLS.map((spell) => [spell.id, spell]));

/** @param {string} id @returns {Spell|undefined} */
export function getSpell(id) {
  return SPELL_BY_ID[id];
}

/** @param {Vec2[]} points @returns {number} */
export function pathLength(points) {
  let len = 0;
  for (let i = 1; i < points.length; i++) len += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  return len;
}

export { vectorLength };
