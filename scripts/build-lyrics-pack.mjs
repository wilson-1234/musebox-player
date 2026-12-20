#!/usr/bin/env node
/**
 * 余音 Echo v1.21：把音樂資料夾裡所有 .lrc 打包成一個 echo-lyrics-pack.json，
 * 供 Android App 以「匯入歌詞包」一次配對全部歌曲（App 讀不到音檔旁的 .lrc）。
 *
 * 用法：node scripts/build-lyrics-pack.mjs [音樂資料夾] [輸出檔]
 * 預設：./期末專題音樂整理20261217 → ./echo-lyrics-pack.json
 *
 * 格式：{ format: "echo-lyrics-pack", version: 1, count, lyrics: { "相對路徑去副檔名（/ 分隔）": "lrc 文字" } }
 */
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve(process.argv[2] ?? '期末專題音樂整理20261217');
const outFile = path.resolve(process.argv[3] ?? 'echo-lyrics-pack.json');

/** 讀檔並轉成文字：支援 UTF-8（含 BOM）與 UTF-16 LE/BE */
function decodeText(buf) {
  if (buf[0] === 0xff && buf[1] === 0xfe) return buf.subarray(2).toString('utf16le');
  if (buf[0] === 0xfe && buf[1] === 0xff) {
    const swapped = Buffer.from(buf.subarray(2));
    swapped.swap16();
    return swapped.toString('utf16le');
  }
  return buf.toString('utf8').replace(/^\uFEFF/, '');
}

async function walk(dir, rel, out, depth = 0) {
  if (depth > 12) return;
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name === '重複') continue;
    const abs = path.join(dir, entry.name);
    const relPath = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      await walk(abs, relPath, out, depth + 1);
    } else if (entry.isFile() && /\.lrc$/i.test(entry.name)) {
      const text = decodeText(await readFile(abs)).trim();
      if (text) out[relPath.replace(/\.[^./]+$/, '')] = text;
    }
  }
}

const lyrics = {};
await walk(root, '', lyrics);
const count = Object.keys(lyrics).length;
const pack = { format: 'echo-lyrics-pack', version: 1, count, lyrics };
await writeFile(outFile, JSON.stringify(pack), 'utf8');

const synced = Object.values(lyrics).filter((t) => /\[\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?\]/.test(t)).length;
console.log(`已輸出 ${outFile}`);
console.log(`共 ${count} 首歌詞（有時間軸 ${synced} 首、純文字 ${count - synced} 首）`);
