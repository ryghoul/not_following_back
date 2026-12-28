"""
Find Instagram accounts you follow that don't follow you back.

Uses the JSON data export from Instagram:
  Settings -> Accounts Center -> Your information and permissions ->
  Download your information -> select "Followers and following", format = JSON.

Usage:
  python not_following_back.py <path-to-export>            # folder or .zip; saves to not_following_back.txt
  python not_following_back.py <path> --output result.txt  # save to a different file
  python not_following_back.py <path> --fans               # also show who follows you but you don't follow back
"""

import argparse
import json
import re
import sys
import zipfile
from datetime import datetime
from pathlib import Path, PurePosixPath

FOLLOWERS_RE = re.compile(r"^followers(_\d+)?\.json$")
FOLLOWING_RE = re.compile(r"^following\.json$")


def load_export_files(path: Path) -> tuple[list, list]:
    """Return (followers_json_docs, following_json_docs) from a folder or zip."""
    followers_docs, following_docs = [], []

    if path.is_file() and path.suffix.lower() == ".zip":
        with zipfile.ZipFile(path) as zf:
            for name in zf.namelist():
                base = PurePosixPath(name).name
                if FOLLOWERS_RE.match(base):
                    followers_docs.append(json.loads(zf.read(name).decode("utf-8")))
                elif FOLLOWING_RE.match(base):
                    following_docs.append(json.loads(zf.read(name).decode("utf-8")))
    elif path.is_dir():
        for file in path.rglob("*.json"):
            if FOLLOWERS_RE.match(file.name):
                followers_docs.append(json.loads(file.read_text(encoding="utf-8")))
            elif FOLLOWING_RE.match(file.name):
                following_docs.append(json.loads(file.read_text(encoding="utf-8")))
    else:
        sys.exit(f"Error: '{path}' is not a folder or .zip file.")

    if not followers_docs:
        sys.exit("Error: no followers_*.json file found. Did you export in JSON format?")
    if not following_docs:
        sys.exit("Error: no following.json file found. Did you export in JSON format?")
    return followers_docs, following_docs


def extract_entries(doc) -> list[dict]:
    """Entries are either a top-level list or wrapped, e.g. {"relationships_following": [...]}."""
    if isinstance(doc, list):
        return doc
    if isinstance(doc, dict):
        entries = []
        for value in doc.values():
            if isinstance(value, list):
                entries.extend(value)
        return entries
    return []


def username_from_entry(entry: dict) -> tuple[str | None, int | None]:
    """Pull (username, timestamp) out of an entry, handling old and new export formats."""
    data = (entry.get("string_list_data") or [{}])[0]
    name = data.get("value") or entry.get("title")
    if not name and data.get("href"):
        # e.g. https://www.instagram.com/_u/username or https://www.instagram.com/username/
        name = data["href"].rstrip("/").split("/")[-1]
    return (name.strip().lower() if name else None), data.get("timestamp")


def build_map(docs: list) -> dict[str, int | None]:
    result = {}
    for doc in docs:
        for entry in extract_entries(doc):
            if isinstance(entry, dict):
                name, ts = username_from_entry(entry)
                if name:
                    result[name] = ts
    return result


def format_list(title: str, users: dict[str, int | None]) -> str:
    lines = [f"{title} ({len(users)})", "-" * (len(title) + 8)]
    for name in sorted(users):
        ts = users[name]
        since = f"  (since {datetime.fromtimestamp(ts):%Y-%m-%d})" if ts else ""
        lines.append(f"{name:<32} https://www.instagram.com/{name}{since}")
    return "\n".join(lines)


def main():
    parser = argparse.ArgumentParser(description="Find who you follow on Instagram that doesn't follow you back.")
    parser.add_argument("export_path", type=Path, help="Path to the unzipped export folder or the .zip file")
    parser.add_argument("-o", "--output", type=Path, default=Path("not_following_back.txt"),
                        help="Text file to save the results to (default: not_following_back.txt)")
    parser.add_argument("--fans", action="store_true", help="Also list people who follow you that you don't follow back")
    args = parser.parse_args()

    followers_docs, following_docs = load_export_files(args.export_path)
    followers = build_map(followers_docs)
    following = build_map(following_docs)

    not_back = {u: following[u] for u in following.keys() - followers.keys()}

    report = [
        f"Followers: {len(followers)}   Following: {len(following)}",
        "",
        format_list("Not following you back", not_back),
    ]
    if args.fans:
        fans = {u: followers[u] for u in followers.keys() - following.keys()}
        report += ["", format_list("You don't follow back", fans)]

    text = "\n".join(report)
    print(text)
    args.output.write_text(text + "\n", encoding="utf-8")
    print(f"\nSaved to {args.output.resolve()}")


if __name__ == "__main__":
    main()
