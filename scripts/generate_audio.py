#!/usr/bin/env python3
"""
Generate mobile-friendly .m4a (AAC) study audio files from a lesson.json file
using macOS built-in `say` and `afconvert`.

Usage:
  python3 scripts/generate_audio.py lessons/day-001/lesson.json
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path


def list_available_voices() -> set[str]:
    result = subprocess.run(
        ["say", "-v", "?"],
        capture_output=True,
        text=True,
        check=True,
    )
    voices: set[str] = set()
    for line in result.stdout.splitlines():
        if not line.strip():
            continue
        name = line.split("  ")[0].strip()
        if name:
            voices.add(name)
    return voices


def pick_voice(available: set[str], candidates: list[str], fallback: str = "Samantha") -> str:
    for voice in candidates:
        if voice in available:
            return voice
    return fallback


def synthesize_segment(text: str, voice: str, rate: int, out_aiff: Path) -> None:
    subprocess.run(
        ["say", "-v", voice, "-r", str(rate), "-o", str(out_aiff), text],
        check=True,
    )


def convert_to_m4a(in_aiff: Path, out_m4a: Path, bitrate: int = 48000) -> None:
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
            str(in_aiff),
            str(out_m4a),
        ],
        check=True,
    )
    if out_m4a.stat().st_size < 8192:
        raise RuntimeError(
            f"Generated audio {out_m4a.name} is unexpectedly tiny ({out_m4a.stat().st_size} bytes). "
            "macOS `say` requires access to the system speech synthesis service."
        )


def concat_aiff_files(aiff_files: list[Path], out_aiff: Path) -> None:
    """Concatenate multiple AIFF files by converting them to uniform PCM WAV first."""
    import wave

    wav_files: list[Path] = []
    with tempfile.TemporaryDirectory() as tmpdir:
        tmp = Path(tmpdir)
        for idx, src in enumerate(aiff_files):
            dst = tmp / f"seg_{idx:03d}.wav"
            subprocess.run(
                [
                    "afconvert",
                    "-f",
                    "WAVE",
                    "-d",
                    "LEI16@22050",
                    "-c",
                    "1",
                    str(src),
                    str(dst),
                ],
                check=True,
            )
            wav_files.append(dst)

        merged_wav = tmp / "merged.wav"
        silence_frames = b"\x00\x00" * int(22050 * 0.45)  # 450ms natural pause
        with wave.open(str(merged_wav), "wb") as out_w:
            out_w.setnchannels(1)
            out_w.setsampwidth(2)
            out_w.setframerate(22050)
            for idx, wf in enumerate(wav_files):
                with wave.open(str(wf), "rb") as in_w:
                    out_w.writeframes(in_w.readframes(in_w.getnframes()))
                if idx < len(wav_files) - 1:
                    out_w.writeframes(silence_frames)

        shutil.copyfile(merged_wav, out_aiff)


def build_lesson_audio(lesson_json_path: Path) -> None:
    lesson = json.loads(lesson_json_path.read_text(encoding="utf-8"))
    lesson_dir = lesson_json_path.parent
    audio_dir = lesson_dir / "audio"
    audio_dir.mkdir(parents=True, exist_ok=True)

    available = list_available_voices()
    primary_us = pick_voice(
        available,
        ["Ava (Enhanced)", "Ava", "Allison", "Alex", "Samantha"],
        fallback="Samantha",
    )
    partner_voice = pick_voice(
        available,
        ["Evan (Enhanced)", "Tom", "Aaron", "Daniel", "Alex", "Samantha"],
        fallback=primary_us,
    )

    with tempfile.TemporaryDirectory() as tmpdir:
        tmp = Path(tmpdir)

        # 1. TED Reading Excerpt (Normal 168 wpm & Slow 132 wpm)
        excerpt_paragraphs = lesson.get("reading", {}).get("paragraphs", [])
        excerpt_text = "\n\n".join(p.get("en", "") for p in excerpt_paragraphs if p.get("en"))
        if excerpt_text.strip():
            normal_aiff = tmp / "ted_normal.aiff"
            synthesize_segment(excerpt_text, primary_us, 168, normal_aiff)
            convert_to_m4a(normal_aiff, audio_dir / "ted_excerpt_normal.m4a")

            slow_aiff = tmp / "ted_slow.aiff"
            synthesize_segment(excerpt_text, primary_us, 130, slow_aiff)
            convert_to_m4a(slow_aiff, audio_dir / "ted_excerpt_slow.m4a")

        # 2. Everyday Life Dialogue (Two distinct natural voices)
        dialogue_lines = lesson.get("speaking", {}).get("dialogue", [])
        if dialogue_lines:
            speakers: list[str] = []
            seg_aiffs: list[Path] = []
            for idx, line in enumerate(dialogue_lines):
                spk = line.get("speaker", "A")
                if spk not in speakers:
                    speakers.append(spk)
                voice = primary_us if speakers.index(spk) % 2 == 0 else partner_voice
                seg_path = tmp / f"dlg_{idx:03d}.aiff"
                synthesize_segment(line.get("en", ""), voice, 165, seg_path)
                seg_aiffs.append(seg_path)
            merged_wav = tmp / "dialogue_merged.wav"
            concat_aiff_files(seg_aiffs, merged_wav)
            convert_to_m4a(merged_wav, audio_dir / "dialogue_normal.m4a")

        # 3. Vocabulary & Example Drill
        vocab_items = lesson.get("vocabulary", [])
        if vocab_items:
            vocab_aiffs: list[Path] = []
            for idx, item in enumerate(vocab_items):
                term = item.get("term", "")
                example = item.get("daily_example", {}).get("en", "")
                spoken = f"Number {idx + 1}. {term}. {term}. {example}"
                seg_path = tmp / f"voc_{idx:03d}.aiff"
                synthesize_segment(spoken, primary_us, 150, seg_path)
                vocab_aiffs.append(seg_path)
            merged_vocab = tmp / "vocab_merged.wav"
            concat_aiff_files(vocab_aiffs, merged_vocab)
            convert_to_m4a(merged_vocab, audio_dir / "vocab_drill.m4a")

    print(
        f"Generated audio in {audio_dir} "
        f"(primary={primary_us}, partner={partner_voice})"
    )


if __name__ == "__main__":
    if len(sys.argv) != 2:
        print("Usage: python3 scripts/generate_audio.py <path/to/lesson.json>", file=sys.stderr)
        sys.exit(1)
    build_lesson_audio(Path(sys.argv[1]).resolve())
