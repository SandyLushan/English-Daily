#!/usr/bin/env python3
"""
Scan lessons/day-*/lesson.json, rebuild lessons/index.json, and bump sw.js cache version.

Usage:
  python3 scripts/build_site.py
"""

from __future__ import annotations

import json
import re
from datetime import datetime
from pathlib import Path


ROOT = Path(__file__).resolve().parent.parent
LESSONS_DIR = ROOT / "lessons"
PROGRESS_PATH = ROOT / "progress.json"
SW_PATH = ROOT / "sw.js"


def main() -> None:
    LESSONS_DIR.mkdir(parents=True, exist_ok=True)
    items: list[dict] = []

    for lesson_file in sorted(LESSONS_DIR.glob("day-*/lesson.json")):
        data = json.loads(lesson_file.read_text(encoding="utf-8"))
        day_slug = lesson_file.parent.name
        audio_dir = lesson_file.parent / "audio"
        audio_files = []
        if audio_dir.exists():
            audio_files = sorted(
                f"lessons/{day_slug}/audio/{p.name}"
                for p in audio_dir.iterdir()
                if p.suffix in {".m4a", ".json"}
            )
        items.append(
            {
                "day": data.get("day"),
                "slug": day_slug,
                "date": data.get("date"),
                "stage": data.get("stage"),
                "life_scene": data.get("life_scene"),
                "title": data.get("title"),
                "ted": {
                    "title": data.get("ted", {}).get("title"),
                    "speaker": data.get("ted", {}).get("speaker"),
                    "duration": data.get("ted", {}).get("duration"),
                    "url": data.get("ted", {}).get("url"),
                },
                "vocab_count": len(data.get("vocabulary", [])),
                "vocab_preview": [v.get("term") for v in data.get("vocabulary", [])[:4]],
                "audio_files": audio_files,
                "json_path": f"lessons/{day_slug}/lesson.json",
            }
        )

    items.sort(key=lambda x: int(x.get("day") or 0), reverse=True)

    index_payload = {
        "updated_at": datetime.now().astimezone().isoformat(timespec="seconds"),
        "total_lessons": len(items),
        "lessons": items,
    }
    (LESSONS_DIR / "index.json").write_text(
        json.dumps(index_payload, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )

    if SW_PATH.exists():
        sw_text = SW_PATH.read_text(encoding="utf-8")
        new_version = f"english-daily-v{len(items)}-{datetime.now().strftime('%Y%m%d%H%M')}"
        updated_sw = re.sub(
            r"const CACHE_VERSION = '[^']+';",
            f"const CACHE_VERSION = '{new_version}';",
            sw_text,
            count=1,
        )
        SW_PATH.write_text(updated_sw, encoding="utf-8")

    print(f"Built lessons/index.json with {len(items)} lesson(s).")


if __name__ == "__main__":
    main()
