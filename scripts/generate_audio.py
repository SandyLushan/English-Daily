#!/usr/bin/env python3
"""
Generate natural, podcast-grade US English .m4a study audio and exact segment cues
from a lesson.json file using Microsoft Edge Neural TTS (`edge-tts`) + macOS `afconvert`.

Recommended invocation:
  /Users/jialushan/Workspace/English-Daily/.venv/bin/python scripts/generate_audio.py lessons/day-001/lesson.json
"""

from __future__ import annotations

import asyncio
import json
import subprocess
import sys
import tempfile
import wave
from pathlib import Path

import edge_tts

SAMPLE_RATE = 24000
AAC_BITRATE = 64000

FEMALE_VOICES = [
    "en-US-AvaNeural",
    "en-US-AriaNeural",
    "en-US-JennyNeural",
]
MALE_VOICES = [
    "en-US-AndrewNeural",
    "en-US-GuyNeural",
    "en-US-ChristopherNeural",
]


async def synth_mp3(text: str, voices: list[str], rate: str, out_mp3: Path) -> str:
    """Synthesize text with retry and automatic neural voice fallback."""
    last_err: Exception | None = None
    for voice in voices:
        for attempt in range(3):
            try:
                comm = edge_tts.Communicate(text=text, voice=voice, rate=rate)
                await comm.save(str(out_mp3))
                if out_mp3.exists() and out_mp3.stat().st_size >= 1024:
                    await asyncio.sleep(0.25)
                    return voice
                raise RuntimeError("Empty audio output from edge-tts")
            except Exception as exc:  # noqa: BLE001
                last_err = exc
                if out_mp3.exists():
                    out_mp3.unlink(missing_ok=True)
                await asyncio.sleep(1.0 * (attempt + 1))
    raise RuntimeError(f"Failed to synthesize segment after retries: {text[:40]!r}") from last_err


def mp3_to_wav(in_mp3: Path, out_wav: Path) -> float:
    """Convert MP3 to 24kHz mono 16-bit PCM WAV and return duration in seconds."""
    subprocess.run(
        [
            "afconvert",
            "-f",
            "WAVE",
            "-d",
            f"LEI16@{SAMPLE_RATE}",
            "-c",
            "1",
            str(in_mp3),
            str(out_wav),
        ],
        check=True,
    )
    with wave.open(str(out_wav), "rb") as w:
        return w.getnframes() / float(w.getframerate())


def wav_to_m4a(in_wav: Path, out_m4a: Path, bitrate: int = AAC_BITRATE) -> None:
    out_m4a.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(
        [
            "afconvert",
            "-f",
            "m4af",
            "-d",
            "aac",
            "-b",
            str(bitrate),
            str(in_wav),
            str(out_m4a),
        ],
        check=True,
    )
    if out_m4a.stat().st_size < 8192:
        raise RuntimeError(f"Generated audio {out_m4a.name} is unexpectedly small.")


def merge_wavs_with_cues(
    segments: list[tuple[Path, float]],
    out_wav: Path,
) -> list[dict[str, float]]:
    """
    Concatenate (wav_path, trailing_pause_sec) items and return exact
    [{"start": ..., "end": ...}, ...] timestamps for each segment.
    """
    cues: list[dict[str, float]] = []
    cursor = 0.0
    with wave.open(str(out_wav), "wb") as out_w:
        out_w.setnchannels(1)
        out_w.setsampwidth(2)
        out_w.setframerate(SAMPLE_RATE)

        for idx, (wf, pause_sec) in enumerate(segments):
            with wave.open(str(wf), "rb") as in_w:
                frames = in_w.readframes(in_w.getnframes())
                dur = in_w.getnframes() / float(in_w.getframerate())
            start = round(cursor, 3)
            end = round(cursor + dur, 3)
            cues.append({"start": start, "end": end})
            out_w.writeframes(frames)
            cursor += dur

            if idx < len(segments) - 1 and pause_sec > 0:
                pause_frames = int(SAMPLE_RATE * pause_sec)
                out_w.writeframes(b"\x00\x00" * pause_frames)
                cursor += pause_frames / float(SAMPLE_RATE)

    return cues


async def build_lesson_audio(lesson_json_path: Path) -> None:
    lesson = json.loads(lesson_json_path.read_text(encoding="utf-8"))
    lesson_dir = lesson_json_path.parent
    audio_dir = lesson_dir / "audio"
    audio_dir.mkdir(parents=True, exist_ok=True)

    cues_manifest: dict[str, list[dict[str, float]]] = {}
    used_female = FEMALE_VOICES[0]
    used_male = MALE_VOICES[0]

    with tempfile.TemporaryDirectory() as tmpdir:
        tmp = Path(tmpdir)

        # 1. TED Reading Excerpt — Normal (-2%) & Slow (-22%) paragraph-by-paragraph
        paragraphs = [
            p.get("en", "").strip()
            for p in lesson.get("reading", {}).get("paragraphs", [])
            if p.get("en", "").strip()
        ]
        if paragraphs:
            normal_segs: list[tuple[Path, float]] = []
            slow_segs: list[tuple[Path, float]] = []
            for idx, text in enumerate(paragraphs):
                mp3_n = tmp / f"ted_n_{idx}.mp3"
                wav_n = tmp / f"ted_n_{idx}.wav"
                used_female = await synth_mp3(text, FEMALE_VOICES, "-2%", mp3_n)
                mp3_to_wav(mp3_n, wav_n)
                normal_segs.append((wav_n, 0.65))

                mp3_s = tmp / f"ted_s_{idx}.mp3"
                wav_s = tmp / f"ted_s_{idx}.wav"
                await synth_mp3(text, [used_female] + FEMALE_VOICES, "-22%", mp3_s)
                mp3_to_wav(mp3_s, wav_s)
                slow_segs.append((wav_s, 0.78))

            merged_n = tmp / "ted_normal.wav"
            cues_manifest["ted_normal"] = merge_wavs_with_cues(normal_segs, merged_n)
            wav_to_m4a(merged_n, audio_dir / "ted_excerpt_normal.m4a")

            merged_s = tmp / "ted_slow.wav"
            cues_manifest["ted_slow"] = merge_wavs_with_cues(slow_segs, merged_s)
            wav_to_m4a(merged_s, audio_dir / "ted_excerpt_slow.m4a")
            print(f"[1/3] TED reading tracks ready ({used_female})", flush=True)

        # 2. Everyday Life Dialogue — Natural two-person US conversation
        dialogue_lines = lesson.get("speaking", {}).get("dialogue", [])
        if dialogue_lines:
            speakers: list[str] = []
            dlg_segs: list[tuple[Path, float]] = []
            for idx, line in enumerate(dialogue_lines):
                spk = line.get("speaker", "A")
                if spk not in speakers:
                    speakers.append(spk)
                is_female = speakers.index(spk) % 2 == 0
                voice_pool = [used_female] + FEMALE_VOICES if is_female else [used_male] + MALE_VOICES
                mp3_d = tmp / f"dlg_{idx}.mp3"
                wav_d = tmp / f"dlg_{idx}.wav"
                chosen = await synth_mp3(line.get("en", "").strip(), voice_pool, "-2%", mp3_d)
                if not is_female:
                    used_male = chosen
                mp3_to_wav(mp3_d, wav_d)
                dlg_segs.append((wav_d, 0.34))

            merged_d = tmp / "dialogue.wav"
            cues_manifest["dialogue"] = merge_wavs_with_cues(dlg_segs, merged_d)
            wav_to_m4a(merged_d, audio_dir / "dialogue_normal.m4a")
            print(f"[2/3] Dialogue track ready ({used_female} & {used_male})", flush=True)

        # 3. Vocabulary & Daily Example Drill — Clear term + natural example per card
        vocab_items = lesson.get("vocabulary", [])
        if vocab_items:
            card_wavs: list[tuple[Path, float]] = []
            for idx, item in enumerate(vocab_items):
                term = item.get("term", "").strip()
                example = item.get("daily_example", {}).get("en", "").strip()
                sub_segs: list[tuple[Path, float]] = []

                mp3_t = tmp / f"voc_t_{idx}.mp3"
                wav_t = tmp / f"voc_t_{idx}.wav"
                await synth_mp3(term, [used_female] + FEMALE_VOICES, "-8%", mp3_t)
                mp3_to_wav(mp3_t, wav_t)
                sub_segs.append((wav_t, 0.42))

                if example:
                    ex_pool = [used_male] + MALE_VOICES if idx % 2 == 1 else [used_female] + FEMALE_VOICES
                    mp3_e = tmp / f"voc_e_{idx}.mp3"
                    wav_e = tmp / f"voc_e_{idx}.wav"
                    await synth_mp3(example, ex_pool, "-3%", mp3_e)
                    mp3_to_wav(mp3_e, wav_e)
                    sub_segs.append((wav_e, 0.0))

                card_wav = tmp / f"voc_card_{idx}.wav"
                merge_wavs_with_cues(sub_segs, card_wav)
                card_wavs.append((card_wav, 0.75))

            merged_v = tmp / "vocab.wav"
            cues_manifest["vocab_drill"] = merge_wavs_with_cues(card_wavs, merged_v)
            wav_to_m4a(merged_v, audio_dir / "vocab_drill.m4a")
            print(f"[3/3] Vocab drill track ready ({len(vocab_items)} items)", flush=True)

    cues_path = audio_dir / "cues.json"
    cues_path.write_text(
        json.dumps(
            {
                "engine": "edge-tts",
                "voices": {
                    "female_us": used_female,
                    "male_us": used_male,
                },
                "tracks": cues_manifest,
            },
            ensure_ascii=False,
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )

    print(
        f"Generated natural neural audio & cues in {audio_dir} "
        f"(female={used_female}, male={used_male})",
        flush=True,
    )


if __name__ == "__main__":
    if len(sys.argv) != 2:
        print("Usage: generate_audio.py <path/to/lesson.json>", file=sys.stderr)
        sys.exit(1)
    asyncio.run(build_lesson_audio(Path(sys.argv[1]).resolve()))
