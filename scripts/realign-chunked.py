"""GPU chunked Whisper transcription with optional speed/pitch restoration & ballad onset-fix.

Backward-compatible usage:
  python scripts/realign-chunked.py <audio_path> [lang_or_auto] [out_txt]

Extended usage:
  python scripts/realign-chunked.py <audio_path> zh out.txt --speed 0.8333   # 1.2x sped-up -> restore 1/1.2
  python scripts/realign-chunked.py <audio_path> en out.txt --speed 1.25     # 0.8x slowed  -> restore 1/0.8
  python scripts/realign-chunked.py <audio_path> zh out.txt --onset-fix      # ballad w[1].start - 0.32s onset fix
  python scripts/realign-chunked.py <audio_path> zh out.txt --prompt "歌詞提示"
"""
import argparse
import glob
import os
import site
import subprocess
import numpy as np

for sp in site.getsitepackages():
    for b in glob.glob(os.path.join(sp, "nvidia", "*", "bin")):
        os.add_dll_directory(b)
        os.environ["PATH"] = b + os.pathsep + os.environ.get("PATH", "")

from faster_whisper import WhisperModel


def get_native_sample_rate(path: str) -> int:
    sr_str = subprocess.check_output([
        "ffprobe", "-v", "error", "-select_streams", "a:0",
        "-show_entries", "stream=sample_rate",
        "-of", "default=noprint_wrappers=1:nokey=1", path,
    ]).decode().strip()
    return int(sr_str) if sr_str.isdigit() else 44100


def main():
    parser = argparse.ArgumentParser(description="Chunked GPU Whisper alignment")
    parser.add_argument("path", help="Audio file path (.mp3/.m4a/.wav)")
    parser.add_argument("lang", nargs="?", default="auto", help="Language code or 'auto'")
    parser.add_argument("out_txt", nargs="?", default=None, help="Output transcript path")
    parser.add_argument("--speed", type=float, default=1.0,
                        help="Playback speed multiplier before Whisper (e.g. 1.25 for 0.8x slowed, 0.8333 for 1.2x sped-up)")
    parser.add_argument("--onset-fix", action="store_true",
                        help="Use word[1].start - 0.32s when word[0] sticks to previous pause (for ballads)")
    parser.add_argument("--prompt", type=str, default=None, help="Optional initial_prompt")
    parser.add_argument("--chunk", type=int, default=90, help="Chunk duration in seconds (default 90)")
    args = parser.parse_args()

    path = os.path.abspath(args.path)
    speed = args.speed

    if abs(speed - 1.0) > 1e-4:
        sr = get_native_sample_rate(path)
        af = ["-af", f"asetrate={sr}*{speed},aresample=16000", "-ac", "1"]
        print(f"NATIVE SR={sr}, restore={speed:.4f}x", flush=True)
    else:
        af = ["-ac", "1", "-ar", "16000"]

    raw = subprocess.check_output(["ffmpeg", "-v", "error", "-i", path] + af + ["-f", "f32le", "pipe:1"])
    audio = np.frombuffer(raw, dtype=np.float32)
    restored_dur = len(audio) / 16000.0
    print(f"DURATION: {restored_dur * speed:.2f}s (proc={restored_dur:.2f}s)", flush=True)

    model = WhisperModel(r"C:\Users\Wilson\.cache\faster-whisper-large-v3-turbo", device="cuda", compute_type="float16")
    out_f = open(args.out_txt, "w", encoding="utf-8") if args.out_txt else None
    try:
        for ss in range(0, int(restored_dur) + 1, args.chunk):
            chunk = audio[ss * 16000:(ss + args.chunk) * 16000]
            if len(chunk) < 1600:
                continue
            if out_f:
                out_f.write(f"\n--- {ss * speed:5.1f}s -> {min(ss + args.chunk, restored_dur) * speed:5.1f}s ---\n")
            segs, _ = model.transcribe(
                chunk,
                language=None if args.lang == "auto" else args.lang,
                beam_size=5,
                temperature=0.0,
                vad_filter=False,
                condition_on_previous_text=False,
                repetition_penalty=1.15,
                no_repeat_ngram_size=4,
                word_timestamps=True,
                initial_prompt=args.prompt,
            )
            for s in segs:
                t0 = (s.start + ss) * speed
                t1 = (s.end + ss) * speed
                if args.onset_fix and s.words and len(s.words) >= 2:
                    w0 = (s.words[0].start + ss) * speed
                    w1 = (s.words[1].start + ss) * speed
                    if (w1 - w0) > 0.75:
                        t0 = max(w0, w1 - 0.32)
                line = f"[{t0:6.2f} -> {t1:6.2f}] {s.text.strip()}"
                if out_f:
                    out_f.write(line + "\n")
                print(line, flush=True)
    finally:
        if out_f:
            out_f.close()
            print("SAVED:", args.out_txt, flush=True)


if __name__ == "__main__":
    main()
