import assert from 'node:assert/strict';
import test from 'node:test';

// 透過 Node 26 原生 TypeScript 支援直接載入專案原始模組進行真實單元測試！
import {
  detectSmartLanguage,
  extractSmartArtistAndTitle,
  splitCreators,
} from '../src/utils/classifier.ts';
import {
  getExactFileNameKey,
  getSmartSongDedupeKey,
  hasDuplicateCopySuffix,
} from '../src/utils/dedupe.ts';
import { findActiveLyricIndex, parseLrcLyrics } from '../src/utils/lrcParser.ts';
import { buildShuffledOrder, sortTracks } from '../src/utils/sorter.ts';
import { sniffAudioMimeFromBytes } from '../src/utils/audioParser.ts';

test('Classifier: strips downloader prefixes, bitrate tags, and extracts creators cleanly', () => {
  const r1 = extractSmartArtistAndTitle('Abba- Gimme Gimme Gimme (lyrics)_128k.mp3');
  assert.equal(r1.artist, 'Abba');
  assert.equal(r1.title, 'Gimme Gimme Gimme');

  const r2 = extractSmartArtistAndTitle('yt1s.com - TheFatRat - Unity (1).mp3');
  assert.equal(r2.artist, 'TheFatRat');
  assert.equal(r2.title, 'Unity');

  const r3 = extractSmartArtistAndTitle('【初音ミク】千本桜.mp3');
  assert.equal(r3.artist, '初音ミク');
  assert.equal(r3.title, '千本桜');

  assert.deepEqual(splitCreators('周杰倫 feat. 阿信'), ['周杰倫', '阿信']);
  assert.deepEqual(splitCreators('Alok x Alan Walker'), ['Alok', 'Alan Walker']);
});

test('Classifier: detects Chinese, Japanese, Korean, English, Instrumental, and Other languages', () => {
  assert.equal(detectSmartLanguage({ title: '晴天', artist: '周杰倫' }), 'zh');
  assert.equal(detectSmartLanguage({ title: 'アイドル', artist: 'YOASOBI' }), 'ja');
  assert.equal(detectSmartLanguage({ title: 'Lemon', artist: '米津玄師' }), 'ja');
  assert.equal(detectSmartLanguage({ title: '푸른바다', artist: 'NewJeans' }), 'ko');
  assert.equal(detectSmartLanguage({ title: 'No Roots', artist: 'Alice Merton' }), 'en');
  assert.equal(
    detectSmartLanguage({ title: 'Athletics - III - postrock.instrumental', artist: 'Athletics' }),
    'instrumental'
  );
  assert.equal(
    detectSmartLanguage({ title: 'Càng Ngày Càng Không Hiểu', artist: 'Pháo' }),
    'other'
  );
});

test('Dedupe: merges browser (1) copies & yt1s duplicates while preserving videoplayback, years, and remixes', () => {
  assert.equal(getSmartSongDedupeKey('videoplayback (1).m4a'), null);
  assert.equal(getSmartSongDedupeKey('videoplayback (10).m4a'), null);
  assert.notEqual(
    getExactFileNameKey('videoplayback (1).m4a'),
    getExactFileNameKey('videoplayback (10).m4a')
  );

  // 4-digit year (2016) must NOT be treated as duplicate suffix
  assert.equal(hasDuplicateCopySuffix('梁文音 - 分手後不要做朋友(2016).mp3'), false);
  assert.equal(hasDuplicateCopySuffix('yt1s.com - TheFatRat  Unity (1).mp3'), true);

  // Same song across downloader prefix & (1) copy merges cleanly
  assert.equal(
    getSmartSongDedupeKey('yt1s.com - TheFatRat  Unity (1).mp3'),
    getSmartSongDedupeKey('TheFatRat  Unity.mp3')
  );

  // Different remix/slowed versions must stay distinct
  assert.notEqual(
    getSmartSongDedupeKey('Ashreveal - Manasha (OFFICIAL AUDIO).mp3'),
    getSmartSongDedupeKey('Ashreveal, Ashish Swargiary - Manasha (Over Slowed) [Bass Boosted]_128k.mp3')
  );
});

test('LRC Parser: handles multi-timestamp chorus lines, plain text, and active index search', () => {
  const sample = `[ti:Test Song]
[00:05.00]第一句歌詞
[00:12.50][00:45.00]重複副歌
[00:20.00]第二句歌詞`;

  const parsed = parseLrcLyrics(sample);
  assert.equal(parsed.isSynced, true);
  assert.equal(parsed.lines.length, 4);
  assert.equal(parsed.lines[0].text, '第一句歌詞');
  assert.equal(parsed.lines[1].text, '重複副歌');
  assert.equal(parsed.lines[3].time, 45);

  assert.equal(findActiveLyricIndex(parsed.lines, 0), -1);
  assert.equal(findActiveLyricIndex(parsed.lines, 6), 0);
  assert.equal(findActiveLyricIndex(parsed.lines, 13), 1);
  assert.equal(findActiveLyricIndex(parsed.lines, 46), 3);

  const plain = parseLrcLyrics('Line A\nLine B');
  assert.equal(plain.isSynced, false);
  assert.equal(plain.lines.length, 2);
});

test('Magic-Byte Audio Sniffer: detects MP4-in-MP3, WebM-in-MP3, ID3, FLAC, Ogg, WAV', () => {
  // MP4 ftyp header
  const mp4 = new Uint8Array([0x00, 0x00, 0x00, 0x20, 0x66, 0x74, 0x79, 0x70, 0x4d, 0x34, 0x41, 0x20]);
  assert.equal(sniffAudioMimeFromBytes(mp4), 'audio/mp4');

  // WebM EBML header
  const webm = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x00, 0x00, 0x00]);
  assert.equal(sniffAudioMimeFromBytes(webm), 'audio/webm');

  // ID3 MP3
  const id3 = new Uint8Array([0x49, 0x44, 0x33, 0x03, 0x00]);
  assert.equal(sniffAudioMimeFromBytes(id3), 'audio/mpeg');

  // Raw MPEG frame sync
  const rawMp3 = new Uint8Array([0xff, 0xfb, 0x90, 0x64]);
  assert.equal(sniffAudioMimeFromBytes(rawMp3), 'audio/mpeg');

  // FLAC & Ogg & WAV
  assert.equal(sniffAudioMimeFromBytes(new Uint8Array([0x66, 0x4c, 0x61, 0x43])), 'audio/flac');
  assert.equal(sniffAudioMimeFromBytes(new Uint8Array([0x4f, 0x67, 0x67, 0x53])), 'audio/ogg');
  assert.equal(sniffAudioMimeFromBytes(new Uint8Array([0x52, 0x49, 0x46, 0x46])), 'audio/wav');
});

test('Sorter & True Shuffle: natural numeric sort and anchor-preserving Fisher-Yates', () => {
  const mockTracks = [
    { id: '1', title: 'Track 10', artist: 'A', language: 'en', fileDate: 100, addedAt: 1, duration: 10, playCount: 1 },
    { id: '2', title: 'Track 2', artist: 'A', language: 'en', fileDate: 300, addedAt: 2, duration: 20, playCount: 5 },
    { id: '3', title: 'Track 1', artist: 'B', language: 'zh', fileDate: 200, addedAt: 3, duration: 15, playCount: 3 },
  ];

  const byTitle = sortTracks(mockTracks, 'title', 'asc');
  assert.deepEqual(byTitle.map((t) => t.title), ['Track 1', 'Track 2', 'Track 10']);

  const byDateDesc = sortTracks(mockTracks, 'fileDate', 'desc');
  assert.deepEqual(byDateDesc.map((t) => t.id), ['2', '3', '1']);

  const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
  const shuffled = buildShuffledOrder(ids, 'd');
  assert.equal(shuffled[0], 'd');
  assert.equal(shuffled.length, ids.length);
  assert.deepEqual([...shuffled].sort(), [...ids].sort());
});
