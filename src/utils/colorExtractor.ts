/**
 * 隨專輯封面動態取色引擎 (Dynamic Accent Engine - v1.12)
 *
 * 透過離屏 24x24 Canvas 極速萃取專輯封面最具代表性的鮮明主色（單次 < 2ms），
 * 並自動針對淺色主題校準明度與飽和度，確保按鈕白字與淺底文字都保有清晰對比度。
 */

export interface DynamicCoverPalette {
  accent: string;
  accentHover: string;
  accentSoft: string;
  bgActive: string;
  barTint: string;
  glow: string;
  hue: number;
}

const paletteCache = new Map<string, DynamicCoverPalette | null>();
const MAX_CACHE_SIZE = 200;

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const delta = max - min;
  const l = (max + min) / 2;

  if (delta === 0) return [0, 0, l];

  const s = l > 0.5 ? delta / (2 - max - min) : delta / (max + min);
  let h = 0;
  if (max === rn) {
    h = ((gn - bn) / delta + (gn < bn ? 6 : 0)) / 6;
  } else if (max === gn) {
    h = ((bn - rn) / delta + 2) / 6;
  } else {
    h = ((rn - gn) / delta + 4) / 6;
  }
  return [h * 360, s, l];
}

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

function buildLightFriendlyPalette(hue: number, avgSat: number): DynamicCoverPalette {
  const h = Math.round(((hue % 360) + 360) % 360);
  const s = Math.round(clamp(avgSat * 100, 54, 78));

  // 黃/黃綠色相在白底上視覺偏亮，自動微降明度以維持清晰對比度
  const isBrightHue = h >= 42 && h <= 165;
  const l = isBrightHue ? 36 : 44;
  const lHover = l - 7;

  return {
    accent: `hsl(${h} ${s}% ${l}%)`,
    accentHover: `hsl(${h} ${s}% ${lHover}%)`,
    accentSoft: `hsl(${h} ${s}% 50% / 0.14)`,
    bgActive: `hsl(${h} ${s}% 50% / 0.16)`,
    barTint: `hsl(${h} ${Math.min(s, 72)}% 58% / 0.11)`,
    glow: `hsl(${h} ${Math.min(s, 78)}% 54% / 0.28)`,
    hue: h,
  };
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load cover image'));
    img.src = src;
  });
}

/**
 * 從封面圖片 URL 提取最適合淺色主題的主色盤；
 * 若圖片為純黑白灰、無有效像素或載入失敗，回傳 null（自動維持目前主題色）。
 */
export async function extractDynamicPaletteFromCover(
  coverUrl?: string | null
): Promise<DynamicCoverPalette | null> {
  if (!coverUrl) return null;
  if (paletteCache.has(coverUrl)) {
    return paletteCache.get(coverUrl) ?? null;
  }

  try {
    const img = await loadImage(coverUrl);
    const size = 24;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;

    ctx.drawImage(img, 0, 0, size, size);
    const { data } = ctx.getImageData(0, 0, size, size);

    // 將色相分成 18 個區間（每區 20 度），依飽和度與明度適中度加權計分
    const BUCKETS = 18;
    const weights = new Float64Array(BUCKETS);
    const hueSin = new Float64Array(BUCKETS);
    const hueCos = new Float64Array(BUCKETS);
    const satSum = new Float64Array(BUCKETS);

    let totalVibrantWeight = 0;

    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3];
      if (a < 140) continue;

      const [h, s, l] = rgbToHsl(data[i], data[i + 1], data[i + 2]);

      // 略過過暗、過白與近乎無彩度的黑白灰像素
      if (l < 0.08 || l > 0.92 || s < 0.16) continue;

      const bucket = Math.floor(h / (360 / BUCKETS)) % BUCKETS;
      // 明度越接近 0.5、飽和度越鮮明，權重越高
      const lightnessFactor = 1 - Math.abs(l - 0.5) * 1.35;
      const weight = (0.35 + s * 1.8) * Math.max(0.15, lightnessFactor);

      const rad = (h * Math.PI) / 180;
      weights[bucket] += weight;
      hueSin[bucket] += Math.sin(rad) * weight;
      hueCos[bucket] += Math.cos(rad) * weight;
      satSum[bucket] += s * weight;
      totalVibrantWeight += weight;
    }

    // 整張封面幾乎是黑白灰時，不硬染灰濁色，回傳 null 沿用主題色
    if (totalVibrantWeight < 4) {
      cacheResult(coverUrl, null);
      return null;
    }

    let bestBucket = 0;
    for (let i = 1; i < BUCKETS; i++) {
      if (weights[i] > weights[bestBucket]) {
        bestBucket = i;
      }
    }

    const bestWeight = weights[bestBucket];
    if (bestWeight <= 0) {
      cacheResult(coverUrl, null);
      return null;
    }

    const avgHue = (Math.atan2(hueSin[bestBucket], hueCos[bestBucket]) * 180) / Math.PI;
    const avgSat = satSum[bestBucket] / bestWeight;
    const palette = buildLightFriendlyPalette(avgHue, avgSat);

    cacheResult(coverUrl, palette);
    return palette;
  } catch {
    cacheResult(coverUrl, null);
    return null;
  }
}

function cacheResult(key: string, value: DynamicCoverPalette | null) {
  if (paletteCache.size >= MAX_CACHE_SIZE) {
    const firstKey = paletteCache.keys().next().value;
    if (firstKey !== undefined) {
      paletteCache.delete(firstKey);
    }
  }
  paletteCache.set(key, value);
}

const SEED_HUES = [239, 199, 160, 28, 258, 173, 350];

/**
 * 當歌曲沒有內嵌專輯封面（例如千首極速索引模式）時，
 * 依照與 TrackCover 相同的雜湊規則推算完全呼應漸層封面的動態色票。
 */
export function buildDynamicPaletteFromSeed(seed: string): DynamicCoverPalette {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  const hue = SEED_HUES[Math.abs(hash) % SEED_HUES.length];
  return buildLightFriendlyPalette(hue, 0.72);
}

/**
 * 將動態色票套用至根節點 CSS 變數；傳入 null 則清除並平滑回復目前主題色。
 */
export function applyDynamicPalette(palette: DynamicCoverPalette | null): void {
  const root = document.documentElement;
  if (!palette) {
    root.removeAttribute('data-dynamic-accent');
    root.style.removeProperty('--dynamic-accent');
    root.style.removeProperty('--dynamic-accent-hover');
    root.style.removeProperty('--dynamic-accent-soft');
    root.style.removeProperty('--dynamic-bg-active');
    root.style.removeProperty('--dynamic-bar-tint');
    root.style.removeProperty('--dynamic-glow');
    return;
  }

  root.setAttribute('data-dynamic-accent', 'active');
  root.style.setProperty('--dynamic-accent', palette.accent);
  root.style.setProperty('--dynamic-accent-hover', palette.accentHover);
  root.style.setProperty('--dynamic-accent-soft', palette.accentSoft);
  root.style.setProperty('--dynamic-bg-active', palette.bgActive);
  root.style.setProperty('--dynamic-bar-tint', palette.barTint);
  root.style.setProperty('--dynamic-glow', palette.glow);
}
