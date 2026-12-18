from typing import Literal

from pydantic import BaseModel, Field

NodeType = Literal["module", "class", "function", "method"]
EdgeType = Literal["DEFINES", "IMPORTS", "CALLS", "INHERITS"]


class CodeNode(BaseModel):
    id: str
    name: str
    node_type: NodeType
    file_path: str
    line_start: int
    line_end: int
    loc: int
    complexity: int = 1
    docstring: str | None = None
    source_code: str = ""
    in_degree: int = 0
    out_degree: int = 0
    centrality: float = 0.0


class CodeEdge(BaseModel):
    source: str
    target: str
    edge_type: EdgeType


class HotspotSummary(BaseModel):
    id: str
    name: str
    node_type: NodeType
    file_path: str
    complexity: int
    in_degree: int
    centrality: float


class CodebaseGraph(BaseModel):
    repo_name: str
    root_path: str
    total_files: int
    total_nodes: int
    total_edges: int
    nodes: list[CodeNode] = Field(default_factory=list)
    edges: list[CodeEdge] = Field(default_factory=list)
    hotspots: list[HotspotSummary] = Field(default_factory=list)