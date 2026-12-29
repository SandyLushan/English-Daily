#!/usr/bin/env python3
"""
Zero-network helper to prepare GitHub Git Data API payloads for direct `gh api` calls.
Because Antigravity's GitHub plugin injects auth only for top-level `gh` invocations,
this script prepares base64 blob/tree/commit JSON files locally in /tmp/ed_publish.

Usage:
  1) python3 scripts/prepare_publish.py pack
     -> writes /tmp/ed_publish/manifest.json and /tmp/ed_publish/blob_<idx>.json
  2) For each entry in manifest.json, run `gh api -X POST repos/SandyLushan/English-Daily/git/blobs --input /tmp/ed_publish/blob_<idx>.json --jq .sha`
     and save results to /tmp/ed_publish/blob_<idx>.sha
  3) python3 scripts/prepare_publish.py build-tree <base_tree_sha>
     -> writes /tmp/ed_publish/tree.json
  4) Run `gh api -X POST repos/SandyLushan/English-Daily/git/trees --input /tmp/ed_publish/tree.json --jq .sha`
  5) python3 scripts/prepare_publish.py build-commit <parent_sha> <new_tree_sha> "<commit message>"
     -> writes /tmp/ed_publish/commit.json
  6) Run `gh api -X POST repos/SandyLushan/English-Daily/git/commits --input /tmp/ed_publish/commit.json --jq .sha`
  7) Run `gh api -X PATCH repos/SandyLushan/English-Daily/git/refs/heads/main -f sha=<new_commit_sha>`
"""

from __future__ import annotations

import base64
import json
import shutil
import subprocess
import sys
from pathlib import Path


ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = Path("/tmp/ed_publish")


def get_changed_files() -> list[tuple[str, str]]:
    res = subprocess.run(
        ["git", "-C", str(ROOT), "status", "--porcelain", "-uall"],
        capture_output=True,
        text=True,
        check=True,
    )
    changes: list[tuple[str, str]] = []
    for line in res.stdout.splitlines():
        if not line.strip():
            continue
        code = line[:2].strip()
        rel = line[3:].strip().strip('"')
        if rel:
            changes.append((code, rel))
    return changes


def cmd_pack() -> None:
    if OUT_DIR.exists():
        shutil.rmtree(OUT_DIR)
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    changes = get_changed_files()
    manifest: list[dict] = []
    for idx, (code, rel) in enumerate(changes):
        full_path = ROOT / rel
        if "D" in code or not full_path.exists():
            manifest.append({"idx": idx, "path": rel, "deleted": True})
            continue
        raw = full_path.read_bytes()
        blob_file = OUT_DIR / f"blob_{idx}.json"
        blob_file.write_text(
            json.dumps(
                {
                    "content": base64.b64encode(raw).decode("ascii"),
                    "encoding": "base64",
                }
            ),
            encoding="utf-8",
        )
        mode = "100755" if full_path.stat().st_mode & 0o111 else "100644"
        manifest.append(
            {
                "idx": idx,
                "path": rel,
                "mode": mode,
                "deleted": False,
                "blob_json": str(blob_file),
                "sha_file": str(OUT_DIR / f"blob_{idx}.sha"),
            }
        )

    (OUT_DIR / "manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    print(json.dumps(manifest, ensure_ascii=False, indent=2))


def cmd_build_tree(base_tree_sha: str) -> None:
    manifest = json.loads((OUT_DIR / "manifest.json").read_text(encoding="utf-8"))
    tree_entries: list[dict] = []
    for item in manifest:
        if item.get("deleted"):
            tree_entries.append(
                {"path": item["path"], "mode": "100644", "type": "blob", "sha": None}
            )
        else:
            sha = Path(item["sha_file"]).read_text(encoding="utf-8").strip()
            tree_entries.append(
                {
                    "path": item["path"],
                    "mode": item["mode"],
                    "type": "blob",
                    "sha": sha,
                }
            )
    payload = {"base_tree": base_tree_sha, "tree": tree_entries}
    (OUT_DIR / "tree.json").write_text(json.dumps(payload), encoding="utf-8")
    print(f"Wrote {OUT_DIR / 'tree.json'} with {len(tree_entries)} entry(ies).")


def cmd_build_commit(parent_sha: str, new_tree_sha: str, message: str) -> None:
    payload = {
        "message": message,
        "tree": new_tree_sha,
        "parents": [parent_sha],
    }
    (OUT_DIR / "commit.json").write_text(json.dumps(payload), encoding="utf-8")
    print(f"Wrote {OUT_DIR / 'commit.json'}.")


def main() -> None:
    if len(sys.argv) < 2:
        sys.exit("Usage: prepare_publish.py <pack|build-tree|build-commit> ...")
    sub = sys.argv[1]
    if sub == "pack":
        cmd_pack()
    elif sub == "build-tree":
        cmd_build_tree(sys.argv[2])
    elif sub == "build-commit":
        cmd_build_commit(sys.argv[2], sys.argv[3], sys.argv[4])
    else:
        sys.exit(f"Unknown subcommand: {sub}")


if __name__ == "__main__":
    main()
