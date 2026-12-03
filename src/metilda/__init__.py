from __future__ import absolute_import
import os

# Enable headless matplotlib
import matplotlib
matplotlib.use('Agg')

import decimal
from flask import Flask, render_template, send_from_directory, abort
from flask.json.provider import DefaultJSONProvider
from flask_compress import Compress
from flask_cors import CORS
from werkzeug.security import safe_join


class CustomJSONProvider(DefaultJSONProvider):
    """Flask 3.x: custom JSON provider for decimal.Decimal serialization."""

    def default(self, obj):
        if isinstance(obj, decimal.Decimal):
            return float(obj)
        return super().default(obj)


app = Flask(__name__,
            static_folder="../../frontend/build/static",
            template_folder="../../frontend/build")
app.config["SOUNDS"] = os.path.join(os.path.dirname(__file__), "sounds")
app.config["PICTURES"] = os.path.join(os.path.dirname(__file__), "pictures")
app.config["SPECTROGRAMS"] = os.path.join(os.path.dirname(__file__), "saved_spectrograms")

app.json_provider_class = CustomJSONProvider
app.json = CustomJSONProvider(app)
Compress(app)
CORS(app)
import metilda.controllers.pitch_art_wizard
import metilda.controllers.mail
import metilda.controllers.controller_firestore

app.config["REACT_BUILD_DIR"] = os.path.abspath(
    os.path.join(app.root_path, app.template_folder)
)

@app.route('/')
@app.route('/<path:path>')
def react_app(path=None):
    build_dir = app.config["REACT_BUILD_DIR"]

    if path:
        safe_path = safe_join(build_dir, path)

        # Reject directory traversal.
        if safe_path is None:
            abort(404)

        # Serve existing React build assets.
        if os.path.isfile(safe_path):
            return send_from_directory(build_dir, path)

        asset_extensions = {
            ".js", ".css", ".json", ".ico", ".png",
            ".jpg", ".jpeg", ".svg", ".webp",
            ".woff", ".woff2", ".ttf", ".map",
        }

        if (
            path.startswith("static/")
            or os.path.splitext(path)[1].lower() in asset_extensions
        ):
            abort(404)

    # Serve React's entry point from the configured build directory.
    return send_from_directory(build_dir, "index.html")


def get_app():
    return app