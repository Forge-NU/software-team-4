from app.campus_routing import PilotError, opening_start


class Query:
    def __init__(self, row):
        self.row = row

    def fetchone(self):
        return self.row


class Database:
    def __init__(self, row):
        self.row = row
        self.sql = ""

    def execute(self, sql, params=None):
        self.sql = sql
        self.params = params
        return Query(self.row)


def test_opening_start_keeps_a_normal_snap(monkeypatch):
    monkeypatch.setattr(
        "app.campus_routing.snap_start",
        lambda *args, **kwargs: {"point": {"coordinates": [-71.09, 42.339]}},
    )
    db = Database({"point": {"coordinates": [-71.1, 42.3]}})

    assert opening_start(db, True) == [-71.09, 42.339]
    assert db.sql == ""


def test_opening_start_uses_an_allowed_edge_when_the_nearest_is_excluded(monkeypatch):
    def excluded(*args, **kwargs):
        raise PilotError("excluded_start", "Move the pin.", 4)

    monkeypatch.setattr("app.campus_routing.snap_start", excluded)
    db = Database({"point": {"coordinates": [-71.091, 42.339]}})

    assert opening_start(db, True) == [-71.091, 42.339]
    assert "walk_edges" in db.sql
    assert db.params == (-71.0903, 42.3389, True)


def test_opening_start_returns_none_for_other_snap_errors(monkeypatch):
    def missing(*args, **kwargs):
        raise PilotError("no_walking_path", "No path.", 4)

    monkeypatch.setattr("app.campus_routing.snap_start", missing)
    db = Database({"point": {"coordinates": [-71.091, 42.339]}})

    assert opening_start(db, False) is None
    assert db.sql == ""
