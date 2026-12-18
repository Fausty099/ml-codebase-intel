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

# Simple in-memory cache of the most recently analyzed repository
_cached_graph: CodebaseGraph | None = None


class AnalyzeRequest(BaseModel):
    path: str = "."


class NodeDetailResponse(BaseModel):
    node: CodeNode
    callers: list[dict[str, str]]
    callees: list[dict[str, str]]


def _get_or_parse(repo_path: str = ".") -> CodebaseGraph:
    global _cached_graph
    resolved = str(Path(repo_path).resolve())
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
        _cached_graph = parse_repository(payload.path)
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
    graph = _get_or_parse(path)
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