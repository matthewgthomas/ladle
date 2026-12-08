#!/usr/bin/env python3
"""Serve the dish roster editor on loopback and save validated changes."""

import argparse
import hashlib
import json
import re
import subprocess
import tempfile
from collections import defaultdict
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from stat import S_IMODE
from threading import Lock

from ingest import (ORIGINAL_RECIPES, ROOT, available_recipe_rows, csv_rows, read_json, source_provenance,
                    validate_selection, write_json)


EDITORIAL = ROOT / "data/editorial"
EDITOR = ROOT / "tools/dish-editor"
ASSETS = {
    "/": (EDITOR / "index.html", "text/html; charset=utf-8"),
    "/editor.css": (EDITOR / "editor.css", "text/css; charset=utf-8"),
    "/editor.js": (EDITOR / "editor.js", "text/javascript; charset=utf-8"),
    "/search.js": (ROOT / "src/core/search.js", "text/javascript; charset=utf-8"),
    "/favicon.svg": (ROOT / "public/favicon.svg", "image/svg+xml"),
    "/dm-sans-regular.woff2": (ROOT / "public/fonts/dm-sans-regular.woff2", "font/woff2"),
    "/dm-sans-bold.woff2": (ROOT / "public/fonts/dm-sans-bold.woff2", "font/woff2"),
    "/fraunces-bold.woff2": (ROOT / "public/fonts/fraunces-bold.woff2", "font/woff2"),
}


def revision(content):
    return hashlib.sha256(content).hexdigest()


class RosterChanged(Exception):
    pass


class DishEditor:
    def __init__(self, source, selection):
        self.source = source
        self.selection = selection
        self.lock = Lock()
        originals = read_json(ORIGINAL_RECIPES)
        self.library = available_recipe_rows(source, originals)
        fields = ("name", "prep_time", "cook_time", "serves", "difficulty")
        self.recipes = [
            {"id": identity, **{field: row[field].strip() for field in fields if row.get(field) not in (None, "", "NA")}}
            for identity, row in self.library.items()
        ]
        self.ingredients = defaultdict(list)
        ingredient_file = source / "ingredients.csv"
        if ingredient_file.is_file():
            for row in csv_rows(ingredient_file, ("recipe_id", "ingredient")):
                self.ingredients[row["recipe_id"]].append(row["ingredient"])
        self.ingredients.update((recipe["id"], recipe["ingredients"]) for recipe in originals)

    @staticmethod
    def puzzle_links():
        return [
            {
                "id": puzzle["id"],
                "version": puzzle["version"],
                "dish_id": puzzle["dish_id"],
                "source_id": puzzle["reference_recipe_id"].removeprefix("recipe-"),
                "accepted_dish_ids": puzzle.get("accepted_dish_ids", []),
                "related_dish_ids": puzzle.get("editorial_explanation", {}).get("related_dish_ids", []),
            }
            for puzzle in read_json(EDITORIAL / "puzzles.json")["puzzles"]
        ]

    def load(self):
        content = self.selection.read_bytes()
        return {
            "roster": json.loads(content),
            "revision": revision(content),
            "recipes": self.recipes,
            "puzzles": self.puzzle_links(),
        }

    def save(self, roster, expected_revision):
        with self.lock, tempfile.TemporaryDirectory(dir=self.selection.parent) as staging:
            self.check_revision(expected_revision)
            self.validate(roster)
            candidate = Path(staging) / "dishes.json"
            write_json(candidate, roster)
            validation = subprocess.run(
                ["node", "scripts/export-game.mjs", "--validate-editorial", "--dishes", str(candidate.resolve())],
                cwd=ROOT, capture_output=True, text=True, check=False,
            )
            if validation.returncode:
                raise ValueError(validation.stderr.strip() or "Editorial validation failed.")
            new_revision = revision(candidate.read_bytes())
            self.check_revision(expected_revision)
            candidate.chmod(S_IMODE(self.selection.stat().st_mode))
            candidate.replace(self.selection)
            return new_revision

    def check_revision(self, expected_revision):
        if revision(self.selection.read_bytes()) != expected_revision:
            raise RosterChanged("The roster changed on disk. Copy any edits you want to keep, then reload the editor.")

    def validate(self, roster):
        if not isinstance(roster, dict) or not isinstance(roster.get("dishes"), list):
            raise ValueError("The roster needs a dishes array.")
        for dish in roster["dishes"]:
            if not isinstance(dish, dict) or not isinstance(dish.get("id"), str):
                raise ValueError("Every dish needs an ID.")
            for field in ("source_url", "source_rights", "review_status"):
                if field in dish and not isinstance(dish[field], str):
                    raise ValueError(f"{dish['id']}: {field} must be text.")
            for field in ("guess_eligible", "puzzle_eligible"):
                if field in dish and not isinstance(dish[field], bool):
                    raise ValueError(f"{dish['id']}: {field} must be true or false.")
        validate_selection(roster, self.library)
        by_id = {dish["id"]: dish for dish in roster["dishes"]}
        for puzzle in self.puzzle_links():
            for identity in (puzzle["dish_id"], *puzzle["accepted_dish_ids"]):
                if by_id.get(identity, {}).get("guess_eligible") is False:
                    raise ValueError(f"{identity}: keep guesses enabled for the {puzzle['id']} puzzle.")


class EditorHandler(BaseHTTPRequestHandler):
    def send_bytes(self, code, content, media_type):
        self.send_response(code)
        self.send_header("Content-Type", media_type)
        self.send_header("Content-Length", str(len(content)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Security-Policy",
                         "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
        self.end_headers()
        self.wfile.write(content)

    def send_json(self, code, value):
        content = json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode()
        self.send_bytes(code, content, "application/json; charset=utf-8")

    def valid_host(self):
        host = self.headers.get("Host")
        port = self.server.server_port
        if host in (f"127.0.0.1:{port}", f"localhost:{port}"):
            return True
        self.send_json(HTTPStatus.FORBIDDEN, {"error": "Open the editor using its loopback URL."})
        return False

    def do_GET(self):
        if not self.valid_host():
            return
        editor = self.server.editor
        try:
            if self.path in ASSETS:
                path, media_type = ASSETS[self.path]
                self.send_bytes(HTTPStatus.OK, path.read_bytes(), media_type)
            elif self.path == "/api/editor":
                self.send_json(HTTPStatus.OK, editor.load())
            elif (match := re.fullmatch(r"/api/recipes/([0-9]+)", self.path)) and match[1] in editor.library:
                identity = match[1]
                raw = editor.library[identity]
                source_url = None if isinstance(raw.get("ingredients"), list) else source_provenance(editor.source, identity)
                self.send_json(HTTPStatus.OK, {
                    "ingredients": editor.ingredients.get(identity, []),
                    "source_url": source_url,
                })
            else:
                self.send_json(HTTPStatus.NOT_FOUND, {"error": "Page not found."})
        except (OSError, ValueError, KeyError) as error:
            self.send_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"error": str(error)})

    def do_PUT(self):
        if not self.valid_host():
            return
        if self.path != "/api/editor":
            self.send_json(HTTPStatus.NOT_FOUND, {"error": "Page not found."})
            return
        if (self.headers.get("Origin") != f"http://{self.headers['Host']}"
                or self.headers.get_content_type() != "application/json"):
            self.send_json(HTTPStatus.FORBIDDEN, {"error": "Save from the local editor page."})
            return
        try:
            length = int(self.headers.get("Content-Length", 0))
            if not 0 < length <= 8_000_000:
                raise ValueError("The roster request is empty or too large.")
            payload = json.loads(self.rfile.read(length))
            if not isinstance(payload, dict):
                raise ValueError("Invalid roster request.")
            new_revision = self.server.editor.save(payload.get("roster"), payload.get("revision"))
            self.send_json(HTTPStatus.OK, {"revision": new_revision})
        except RosterChanged as error:
            self.send_json(HTTPStatus.CONFLICT, {"error": str(error)})
        except ValueError as error:
            self.send_json(HTTPStatus.BAD_REQUEST, {"error": str(error)})
        except (OSError, KeyError) as error:
            self.send_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"error": str(error)})

    def log_request(self, code="-", size="-"):
        if str(code).startswith(("4", "5")):
            super().log_request(code, size)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=ROOT / "recipes", help="Directory containing the recipe CSVs")
    parser.add_argument("--selection", type=Path, default=EDITORIAL / "dishes.json", help="Roster to edit")
    parser.add_argument("--port", type=int, default=4174, help="Loopback port (default: 4174)")
    args = parser.parse_args()
    try:
        editor = DishEditor(args.source, args.selection.resolve())
        with ThreadingHTTPServer(("127.0.0.1", args.port), EditorHandler) as server:
            server.editor = editor
            print(f"Dish editor is open at http://127.0.0.1:{server.server_port}/", flush=True)
            server.serve_forever()
    except KeyboardInterrupt:
        pass
    except (OSError, ValueError) as error:
        parser.exit(1, f"Cannot start the dish editor: {error}\n")


if __name__ == "__main__":
    main()
