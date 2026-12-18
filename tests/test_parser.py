from fastapi.testclient import TestClient

from src.api import app
from src.parser import parse_repository

client = TestClient(app)


def test_parse_self_repository() -> None:
    graph = parse_repository(".")
    assert graph.total_files >= 2
    assert graph.total_nodes > 0
    assert graph.total_edges > 0
    assert len(graph.hotspots) > 0


def test_api_health_and_graph() -> None:
    health = client.get("/api/health")
    assert health.status_code == 200
    assert health.json()["status"] == "ok"

    resp = client.get("/api/graph?path=.")
    assert resp.status_code == 200
    data = resp.json()
    assert data["total_nodes"] > 0
    assert len(data["hotspots"]) > 0