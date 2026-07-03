"""
Team Availability Tracker - Backend API (v2)
Flask application with SQLite database for managing teams, members, and availability.
"""

import os
import sqlite3
from flask import Flask, request, jsonify, g
from flask_cors import CORS

app = Flask(__name__)
CORS(app)

DATABASE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "database.db")

# ---------------------------------------------------------------------------
# Database helpers
# ---------------------------------------------------------------------------

def get_db():
    """Open a new database connection if there is none yet for the current request."""
    if "db" not in g:
        g.db = sqlite3.connect(DATABASE)
        g.db.row_factory = sqlite3.Row
        g.db.execute("PRAGMA foreign_keys = ON")
    return g.db


@app.teardown_appcontext
def close_db(exception):
    """Close the database connection at the end of the request."""
    db = g.pop("db", None)
    if db is not None:
        db.close()


def init_db():
    """Create tables and seed sample data if empty."""
    db = sqlite3.connect(DATABASE)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA foreign_keys = ON")

    # Create teams table
    db.execute(
        """
        CREATE TABLE IF NOT EXISTS teams (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name VARCHAR(100) NOT NULL UNIQUE,
            description VARCHAR(255) DEFAULT ''
        )
        """
    )

    # Create users table with team_id FK
    db.execute(
        """
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name VARCHAR(100) NOT NULL,
            available BOOLEAN DEFAULT 0,
            team_id INTEGER,
            FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE SET NULL
        )
        """
    )
    db.commit()

    # Seed teams if empty
    team_count = db.execute("SELECT COUNT(*) AS cnt FROM teams").fetchone()["cnt"]
    if team_count == 0:
        teams_seed = [
            ("Engineering", "Backend and frontend development team"),
            ("Design", "UI/UX and visual design team"),
            ("Marketing", "Growth and marketing team"),
        ]
        db.executemany(
            "INSERT INTO teams (name, description) VALUES (?, ?)", teams_seed
        )
        db.commit()

    # Seed users if empty
    user_count = db.execute("SELECT COUNT(*) AS cnt FROM users").fetchone()["cnt"]
    if user_count == 0:
        # Fetch team ids
        eng_id = db.execute("SELECT id FROM teams WHERE name = 'Engineering'").fetchone()["id"]
        des_id = db.execute("SELECT id FROM teams WHERE name = 'Design'").fetchone()["id"]
        mkt_id = db.execute("SELECT id FROM teams WHERE name = 'Marketing'").fetchone()["id"]

        users_seed = [
            ("John Smith", True, eng_id),
            ("Sarah Johnson", False, des_id),
            ("Michael Lee", True, eng_id),
            ("Emma Wilson", False, mkt_id),
        ]
        db.executemany(
            "INSERT INTO users (name, available, team_id) VALUES (?, ?, ?)", users_seed
        )
        db.commit()

    db.close()


# ---------------------------------------------------------------------------
# Serialisation helpers
# ---------------------------------------------------------------------------

def user_to_dict(row):
    """Convert a user row (with joined team name) to a JSON-friendly dict."""
    d = {
        "id": row["id"],
        "name": row["name"],
        "available": bool(row["available"]),
        "team_id": row["team_id"],
    }
    # team_name may be present from a JOIN
    try:
        d["team_name"] = row["team_name"] if row["team_name"] else None
    except (IndexError, KeyError):
        d["team_name"] = None
    return d


def team_to_dict(row):
    """Convert a team row to a dict."""
    return {
        "id": row["id"],
        "name": row["name"],
        "description": row["description"],
    }


# ---------------------------------------------------------------------------
# User endpoints
# ---------------------------------------------------------------------------

@app.route("/users", methods=["GET"])
def get_users():
    """Retrieve all team members with their team name."""
    db = get_db()
    rows = db.execute(
        """
        SELECT u.id, u.name, u.available, u.team_id, t.name AS team_name
        FROM users u
        LEFT JOIN teams t ON u.team_id = t.id
        ORDER BY u.id
        """
    ).fetchall()
    return jsonify([user_to_dict(r) for r in rows]), 200


@app.route("/users", methods=["POST"])
def create_user():
    """Create a new team member (Admin)."""
    data = request.get_json(silent=True)
    if data is None or "name" not in data:
        return jsonify({"error": "Invalid request body. 'name' field is required."}), 400

    name = str(data["name"]).strip()
    if not name:
        return jsonify({"error": "Name cannot be empty."}), 400
    if len(name) > 100:
        return jsonify({"error": "Name must be 100 characters or less."}), 400

    team_id = data.get("team_id")
    available = bool(data.get("available", False))

    db = get_db()

    # Validate team_id if provided
    if team_id is not None:
        if not isinstance(team_id, int):
            return jsonify({"error": "Invalid team_id. Must be an integer."}), 400
        team = db.execute("SELECT id FROM teams WHERE id = ?", (team_id,)).fetchone()
        if team is None:
            return jsonify({"error": "Team not found."}), 404

    cursor = db.execute(
        "INSERT INTO users (name, available, team_id) VALUES (?, ?, ?)",
        (name, available, team_id),
    )
    db.commit()

    new_user = db.execute(
        """
        SELECT u.id, u.name, u.available, u.team_id, t.name AS team_name
        FROM users u LEFT JOIN teams t ON u.team_id = t.id
        WHERE u.id = ?
        """,
        (cursor.lastrowid,),
    ).fetchone()

    return jsonify(user_to_dict(new_user)), 201


@app.route("/users/<int:user_id>", methods=["DELETE"])
def delete_user(user_id):
    """Delete a team member (Admin)."""
    db = get_db()
    user = db.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
    if user is None:
        return jsonify({"error": "User not found."}), 404

    db.execute("DELETE FROM users WHERE id = ?", (user_id,))
    db.commit()
    return jsonify({"message": f"User '{user['name']}' deleted successfully."}), 200


@app.route("/users/<int:user_id>/availability", methods=["PUT"])
def update_availability(user_id):
    """Update a team member's availability status."""
    data = request.get_json(silent=True)
    if data is None or "available" not in data:
        return jsonify({"error": "Invalid request body. 'available' field is required."}), 400

    available_value = data["available"]
    if not isinstance(available_value, bool):
        return jsonify({"error": "Invalid value for 'available'. Must be a boolean."}), 400

    db = get_db()
    user = db.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
    if user is None:
        return jsonify({"error": "User not found."}), 404

    db.execute(
        "UPDATE users SET available = ? WHERE id = ?", (available_value, user_id)
    )
    db.commit()

    updated = db.execute(
        """
        SELECT u.id, u.name, u.available, u.team_id, t.name AS team_name
        FROM users u LEFT JOIN teams t ON u.team_id = t.id
        WHERE u.id = ?
        """,
        (user_id,),
    ).fetchone()

    return jsonify(user_to_dict(updated)), 200


# ---------------------------------------------------------------------------
# Team endpoints
# ---------------------------------------------------------------------------

@app.route("/teams", methods=["GET"])
def get_teams():
    """Retrieve all teams with member counts and availability stats."""
    db = get_db()
    teams = db.execute("SELECT * FROM teams ORDER BY id").fetchall()

    result = []
    for team in teams:
        members = db.execute(
            "SELECT id, name, available FROM users WHERE team_id = ?", (team["id"],)
        ).fetchall()
        total = len(members)
        available = sum(1 for m in members if m["available"])
        result.append({
            **team_to_dict(team),
            "member_count": total,
            "available_count": available,
            "unavailable_count": total - available,
        })

    return jsonify(result), 200


@app.route("/teams", methods=["POST"])
def create_team():
    """Create a new team (Admin)."""
    data = request.get_json(silent=True)
    if data is None or "name" not in data:
        return jsonify({"error": "Invalid request body. 'name' field is required."}), 400

    name = str(data["name"]).strip()
    if not name:
        return jsonify({"error": "Team name cannot be empty."}), 400
    if len(name) > 100:
        return jsonify({"error": "Team name must be 100 characters or less."}), 400

    description = str(data.get("description", "")).strip()[:255]

    db = get_db()

    # Check uniqueness
    existing = db.execute("SELECT id FROM teams WHERE name = ?", (name,)).fetchone()
    if existing:
        return jsonify({"error": f"Team '{name}' already exists."}), 409

    cursor = db.execute(
        "INSERT INTO teams (name, description) VALUES (?, ?)", (name, description)
    )
    db.commit()

    new_team = db.execute("SELECT * FROM teams WHERE id = ?", (cursor.lastrowid,)).fetchone()
    return jsonify({**team_to_dict(new_team), "member_count": 0, "available_count": 0, "unavailable_count": 0}), 201


@app.route("/teams/<int:team_id>", methods=["DELETE"])
def delete_team(team_id):
    """Delete a team (Admin). Members become unassigned."""
    db = get_db()
    team = db.execute("SELECT * FROM teams WHERE id = ?", (team_id,)).fetchone()
    if team is None:
        return jsonify({"error": "Team not found."}), 404

    # Unassign members (FK ON DELETE SET NULL handles this, but be explicit)
    db.execute("UPDATE users SET team_id = NULL WHERE team_id = ?", (team_id,))
    db.execute("DELETE FROM teams WHERE id = ?", (team_id,))
    db.commit()

    return jsonify({"message": f"Team '{team['name']}' deleted successfully."}), 200


# ---------------------------------------------------------------------------
# Dashboard stats
# ---------------------------------------------------------------------------

@app.route("/dashboard/stats", methods=["GET"])
def dashboard_stats():
    """Aggregated dashboard statistics."""
    db = get_db()

    total_members = db.execute("SELECT COUNT(*) AS cnt FROM users").fetchone()["cnt"]
    available = db.execute("SELECT COUNT(*) AS cnt FROM users WHERE available = 1").fetchone()["cnt"]
    total_teams = db.execute("SELECT COUNT(*) AS cnt FROM teams").fetchone()["cnt"]

    # Per-team breakdown
    teams = db.execute("SELECT * FROM teams ORDER BY id").fetchall()
    team_breakdown = []
    for team in teams:
        members = db.execute(
            "SELECT available FROM users WHERE team_id = ?", (team["id"],)
        ).fetchall()
        t_total = len(members)
        t_avail = sum(1 for m in members if m["available"])
        team_breakdown.append({
            "id": team["id"],
            "name": team["name"],
            "member_count": t_total,
            "available_count": t_avail,
            "unavailable_count": t_total - t_avail,
        })

    # Unassigned
    unassigned = db.execute(
        "SELECT COUNT(*) AS cnt FROM users WHERE team_id IS NULL"
    ).fetchone()["cnt"]

    return jsonify({
        "total_members": total_members,
        "available": available,
        "unavailable": total_members - available,
        "total_teams": total_teams,
        "unassigned_members": unassigned,
        "team_breakdown": team_breakdown,
    }), 200


# ---------------------------------------------------------------------------
# Entry point
# ---------------------------------------------------------------------------

if __name__ == "__main__":
    init_db()
    app.run(debug=True, port=5000)
