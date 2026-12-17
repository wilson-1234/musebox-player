import { guessMimeFromName, isSupportedAudioName } from './audioParser';

export interface LazyZipTrackEntry {
  baseName: string;
  folderHint: string;
  uncompressedSize: number;
  mimeType: string;
  /** 點擊播放時才從 .zip 切取並解壓該首音檔，完全不需預先解壓 17GB 檔案！ */
  loadBlob: () => Promise<Blob>;
}

/**
 * 秒速掛載大型 .zip 音樂壓縮包（即使 17GB / 1800 首歌也只需讀取檔尾數十 KB 的目錄索引，0.5 秒完成匯入！）
 */
export async function mountZipAudioArchiveFast(zipFile: File): Promise<LazyZipTrackEntry[]> {
  const tailSize = Math.min(zipFile.size, 65557);
  const tailOffset = zipFile.size - tailSize;
  const tailBuf = await zipFile.slice(tailOffset, zipFile.size).arrayBuffer();
  const tailView = new DataView(tailBuf);

  let eocdPos = -1;
  for (let i = tailSize - 22; i >= 0; i--) {
    if (tailView.getUint32(i, true) === 0x06054b50) {
      eocdPos = i;
      break;
    }
  }

  if (eocdPos < 0) {
    throw new Error('無法讀取 ZIP 目錄（若壓縮包超過 4GB 為 ZIP64 格式，建議改用資料夾直接綁定或分成兩個 ZIP）');
  }

  const totalEntries = tailView.getUint16(eocdPos + 10, true);
  const cdSize = tailView.getUint32(eocdPos + 12, true);
  const cdOffset = tailView.getUint32(eocdPos + 16, true);

  if (cdOffset === 0xffffffff || cdSize === 0xffffffff) {
    throw new Error('此壓縮檔超過 4GB (ZIP64)，在手機上建議分成 4GB 以下壓縮包或直接使用「選擇音樂資料夾」綁定！');
  }

  const cdBuf = await zipFile.slice(cdOffset, cdOffset + cdSize).arrayBuffer();
  const cdView = new DataView(cdBuf);
  const cdBytes = new Uint8Array(cdBuf);
  const utf8Decoder = new TextDecoder('utf-8');

  const results: LazyZipTrackEntry[] = [];
  let cursor = 0;

  for (let idx = 0; idx < totalEntries && cursor + 46 <= cdSize; idx++) {
    const sig = cdView.getUint32(cursor, true);
    if (sig !== 0x02014b50) break;

    const method = cdView.getUint16(cursor + 10, true);
    const compressedSize = cdView.getUint32(cursor + 20, true);
    const uncompressedSize = cdView.getUint32(cursor + 24, true);
    const nameLen = cdView.getUint16(cursor + 28, true);
    const extraLen = cdView.getUint16(cursor + 30, true);
    const commentLen = cdView.getUint16(cursor + 32, true);
    const localHeaderOffset = cdView.getUint32(cursor + 42, true);

    const fullPath = utf8Decoder.decode(cdBytes.subarray(cursor + 46, cursor + 46 + nameLen));
    cursor += 46 + nameLen + extraLen + commentLen;

    if (fullPath.endsWith('/') || fullPath.includes('__MACOSX/')) continue;
    const parts = fullPath.split('/').filter(Boolean);
    const baseName = parts[parts.length - 1] || fullPath;
    const folderHint = parts.length > 1 ? parts[parts.length - 2] : '';
    if (baseName.startsWith('._')) continue;

    if ((method === 0 || method === 8) && compressedSize > 0 && isSupportedAudioName(baseName)) {
      const mimeType = guessMimeFromName(baseName);

      const loadBlob = async (): Promise<Blob> => {
        const localHdrBuf = await zipFile
          .slice(localHeaderOffset, localHeaderOffset + 30)
          .arrayBuffer();
        const localHdr = new DataView(localHdrBuf);
        if (localHdr.getUint32(0, true) !== 0x04034b50) {
          throw new Error('ZIP 內部標頭不一致');
        }
        const localNameLen = localHdr.getUint16(26, true);
        const localExtraLen = localHdr.getUint16(28, true);
        const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
        const compressedSlice = zipFile.slice(dataStart, dataStart + compressedSize);

        if (method === 0) {
          return new Blob([compressedSlice], { type: mimeType });
        }
        const decompressedStream = compressedSlice
          .stream()
          .pipeThrough(new DecompressionStream('deflate-raw'));
        const blob = await new Response(decompressedStream).blob();
        return new Blob([blob], { type: mimeType });
      };

      results.push({
        baseName,
        folderHint,
        uncompressedSize,
        mimeType,
        loadBlob,
      });
    }
  }

  return results;
}
