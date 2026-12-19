import re
import subprocess
import tempfile
from pathlib import Path

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from src.models import CodebaseGraph, CodeNode
from src.parser import parse_repository

app = FastAPI(
    title="ml-codebase-intel",
    version="0.1.0",
    description="AST codebase intelligence engine and dependency graph API.",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

_cached_graph: CodebaseGraph | None = None
_GITHUB_URL_RE = re.compile(
    r"^https?://github\.com/(?P<owner>[\w.-]+)/(?P<repo>[\w.-]+?)(?:\.git)?/?$"
)


class AnalyzeRequest(BaseModel):
    path: str = "."


class NodeDetailResponse(BaseModel):
    node: CodeNode
    callers: list[dict[str, str]]
    callees: list[dict[str, str]]


def _resolve_repo_path(repo_input: str) -> Path:
    cleaned = repo_input.strip()
    if cleaned.startswith(("http://", "https://")):
        match = _GITHUB_URL_RE.match(cleaned)
        if not match:
            raise ValueError(
                "Enter a valid GitHub repo URL like https://github.com/owner/repo"
            )
        owner = match.group("owner")
        repo = match.group("repo")
        cache_root = Path(tempfile.gettempdir()) / "ml-codebase-intel-cache" / owner
        cache_root.mkdir(parents=True, exist_ok=True)
        target_dir = cache_root / repo

        if not target_dir.exists():
            clone_url = f"https://github.com/{owner}/{repo}.git"
            result = subprocess.run(
                ["git", "clone", "--depth", "1", "--", clone_url, str(target_dir)],
                capture_output=True,
                text=True,
                check=False,
            )
            if result.returncode != 0:
                err_msg = result.stderr.strip() or "Failed to clone repository."
                raise ValueError(f"Git clone failed: {err_msg}")
        return target_dir.resolve()

    return Path(cleaned).resolve()


def _get_or_parse(repo_path: str = ".") -> CodebaseGraph:
    global _cached_graph
    resolved = str(_resolve_repo_path(repo_path))
    if _cached_graph is None or _cached_graph.root_path != resolved:
        _cached_graph = parse_repository(resolved)
    return _cached_graph


@app.get("/api/health")
def health_check() -> dict[str, str]:
    return {"status": "ok", "service": "ml-codebase-intel"}


@app.post("/api/analyze", response_model=CodebaseGraph)
def analyze_repo(payload: AnalyzeRequest) -> CodebaseGraph:
    global _cached_graph
    try:
        resolved = _resolve_repo_path(payload.path)
        _cached_graph = parse_repository(resolved)
        return _cached_graph
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/graph", response_model=CodebaseGraph)
def get_graph(path: str = Query(default=".")) -> CodebaseGraph:
    try:
        return _get_or_parse(path)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/node/{node_id:path}", response_model=NodeDetailResponse)
def get_node_detail(node_id: str, path: str = Query(default=".")) -> NodeDetailResponse:
    try:
        graph = _get_or_parse(path)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    node_map = {n.id: n for n in graph.nodes}
    if node_id not in node_map:
        raise HTTPException(status_code=404, detail=f"Node not found: {node_id}")

    callers = [
        {"id": e.source, "name": node_map[e.source].name, "edge_type": e.edge_type}
        for e in graph.edges
        if e.target == node_id and e.source in node_map
    ]
    callees = [
        {"id": e.target, "name": node_map[e.target].name, "edge_type": e.edge_type}
        for e in graph.edges
        if e.source == node_id and e.target in node_map
    ]

    return NodeDetailResponse(node=node_map[node_id], callers=callers, callees=callees)