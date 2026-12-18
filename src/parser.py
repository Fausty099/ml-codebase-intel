import ast
from pathlib import Path
import networkx as nx
from src.models import CodebaseGraph, CodeEdge, CodeNode, HotspotSummary

IGNORED_DIRS = {
    ".git",
    ".venv",
    "venv",
    "__pycache__",
    "node_modules",
    ".pytest_cache",
    ".ruff_cache",
    "dist",
    "build",
    ".mypy_cache",
}


def compute_complexity(node: ast.AST) -> int:
    """Estimate cyclomatic complexity for a function, method, or class AST node."""
    complexity = 1
    for child in ast.walk(node):
        if isinstance(
            child,
            (
                ast.If,
                ast.For,
                ast.AsyncFor,
                ast.While,
                ast.ExceptHandler,
                ast.With,
                ast.AsyncWith,
                ast.IfExp,
                ast.Assert,
            ),
        ):
            complexity += 1
        elif isinstance(child, ast.BoolOp):
            complexity += len(child.values) - 1
        elif isinstance(child, ast.comprehension):
            complexity += 1 + len(child.ifs)
    return complexity


def _extract_source(lines: list[str], start: int, end: int) -> str:
    return "\n".join(lines[max(0, start - 1) : end])


def _get_call_name(call_node: ast.Call) -> str | None:
    if isinstance(call_node.func, ast.Name):
        return call_node.func.id
    if isinstance(call_node.func, ast.Attribute):
        return call_node.func.attr
    return None


def parse_repository(repo_path: str | Path) -> CodebaseGraph:
    root = Path(repo_path).resolve()
    if not root.exists() or not root.is_dir():
        raise ValueError(f"Repository path does not exist or is not a directory: {root}")

    py_files = [
        p
        for p in root.rglob("*.py")
        if not any(part in IGNORED_DIRS for part in p.relative_to(root).parts)
    ]

    nodes: dict[str, CodeNode] = {}
    edges: list[CodeEdge] = []
    name_to_ids: dict[str, list[str]] = {}
    pending_calls: list[tuple[str, str]] = []
    pending_imports: list[tuple[str, str]] = []
    pending_inherits: list[tuple[str, str]] = []

    def register_node(node: CodeNode) -> None:
        nodes[node.id] = node
        name_to_ids.setdefault(node.name, []).append(node.id)

    for py_file in py_files:
        rel_path = py_file.relative_to(root).as_posix()
        module_name = rel_path[:-3].replace("/", ".")
        if module_name.endswith(".__init__"):
            module_name = module_name[: -len(".__init__")]

        try:
            source = py_file.read_text(encoding="utf-8", errors="ignore")
            tree = ast.parse(source, filename=str(py_file))
        except SyntaxError:
            continue

        lines = source.splitlines()
        mod_id = f"module:{module_name}"
        register_node(
            CodeNode(
                id=mod_id,
                name=module_name,
                node_type="module",
                file_path=rel_path,
                line_start=1,
                line_end=max(1, len(lines)),
                loc=len(lines),
                complexity=1,
                docstring=ast.get_docstring(tree),
                source_code=_extract_source(lines, 1, min(len(lines), 80)),
            )
        )

        # Collect imports
        for stmt in ast.walk(tree):
            if isinstance(stmt, ast.Import):
                for alias in stmt.names:
                    pending_imports.append((mod_id, alias.name))
            elif isinstance(stmt, ast.ImportFrom) and stmt.module:
                pending_imports.append((mod_id, stmt.module))

        # Walk top-level classes and functions
        for stmt in tree.body:
            if isinstance(stmt, ast.ClassDef):
                cls_id = f"class:{module_name}.{stmt.name}"
                end_line = stmt.end_lineno or stmt.lineno
                register_node(
                    CodeNode(
                        id=cls_id,
                        name=stmt.name,
                        node_type="class",
                        file_path=rel_path,
                        line_start=stmt.lineno,
                        line_end=end_line,
                        loc=end_line - stmt.lineno + 1,
                        complexity=compute_complexity(stmt),
                        docstring=ast.get_docstring(stmt),
                        source_code=_extract_source(lines, stmt.lineno, end_line),
                    )
                )
                edges.append(CodeEdge(source=mod_id, target=cls_id, edge_type="DEFINES"))

                for base in stmt.bases:
                    if isinstance(base, ast.Name):
                        pending_inherits.append((cls_id, base.id))
                    elif isinstance(base, ast.Attribute):
                        pending_inherits.append((cls_id, base.attr))

                for item in stmt.body:
                    if isinstance(item, (ast.FunctionDef, ast.AsyncFunctionDef)):
                        meth_id = f"method:{module_name}.{stmt.name}.{item.name}"
                        m_end = item.end_lineno or item.lineno
                        register_node(
                            CodeNode(
                                id=meth_id,
                                name=item.name,
                                node_type="method",
                                file_path=rel_path,
                                line_start=item.lineno,
                                line_end=m_end,
                                loc=m_end - item.lineno + 1,
                                complexity=compute_complexity(item),
                                docstring=ast.get_docstring(item),
                                source_code=_extract_source(lines, item.lineno, m_end),
                            )
                        )
                        edges.append(CodeEdge(source=cls_id, target=meth_id, edge_type="DEFINES"))
                        for sub in ast.walk(item):
                            if isinstance(sub, ast.Call):
                                target_name = _get_call_name(sub)
                                if target_name:
                                    pending_calls.append((meth_id, target_name))

            elif isinstance(stmt, (ast.FunctionDef, ast.AsyncFunctionDef)):
                fn_id = f"function:{module_name}.{stmt.name}"
                f_end = stmt.end_lineno or stmt.lineno
                register_node(
                    CodeNode(
                        id=fn_id,
                        name=stmt.name,
                        node_type="function",
                        file_path=rel_path,
                        line_start=stmt.lineno,
                        line_end=f_end,
                        loc=f_end - stmt.lineno + 1,
                        complexity=compute_complexity(stmt),
                        docstring=ast.get_docstring(stmt),
                        source_code=_extract_source(lines, stmt.lineno, f_end),
                    )
                )
                edges.append(CodeEdge(source=mod_id, target=fn_id, edge_type="DEFINES"))
                for sub in ast.walk(stmt):
                    if isinstance(sub, ast.Call):
                        target_name = _get_call_name(sub)
                        if target_name:
                            pending_calls.append((fn_id, target_name))

    # Resolve internal IMPORTS, INHERITS, and CALLS edges
    seen_edges = {(e.source, e.target, e.edge_type) for e in edges}

    def add_edge(src: str, tgt: str, etype: str) -> None:
        if src == tgt or tgt not in nodes:
            return
        key = (src, tgt, etype)
        if key not in seen_edges:
            seen_edges.add(key)
            edges.append(CodeEdge(source=src, target=tgt, edge_type=etype))  # type: ignore[arg-type]

    for src_mod, imported_name in pending_imports:
        candidate = f"module:{imported_name}"
        if candidate in nodes:
            add_edge(src_mod, candidate, "IMPORTS")

    for src_cls, base_name in pending_inherits:
        for tgt_id in name_to_ids.get(base_name, []):
            if nodes[tgt_id].node_type == "class":
                add_edge(src_cls, tgt_id, "INHERITS")

    for src_fn, call_name in pending_calls:
        for tgt_id in name_to_ids.get(call_name, []):
            if nodes[tgt_id].node_type in {"function", "method", "class"}:
                add_edge(src_fn, tgt_id, "CALLS")

    # Compute graph analytics with NetworkX
    graph = nx.DiGraph()
    for node_id in nodes:
        graph.add_node(node_id)
    for edge in edges:
        graph.add_edge(edge.source, edge.target, edge_type=edge.edge_type)

    centrality_scores = nx.degree_centrality(graph) if len(graph) > 1 else {}
    for node_id, node in nodes.items():
        node.in_degree = graph.in_degree(node_id)
        node.out_degree = graph.out_degree(node_id)
        node.centrality = round(centrality_scores.get(node_id, 0.0), 4)

    hotspots = sorted(
        [
            HotspotSummary(
                id=n.id,
                name=n.name,
                node_type=n.node_type,
                file_path=n.file_path,
                complexity=n.complexity,
                in_degree=n.in_degree,
                centrality=n.centrality,
            )
            for n in nodes.values()
            if n.node_type in {"function", "method", "class"}
        ],
        key=lambda x: (x.centrality, x.complexity),
        reverse=True,
    )[:10]

    return CodebaseGraph(
        repo_name=root.name,
        root_path=str(root),
        total_files=len(py_files),
        total_nodes=len(nodes),
        total_edges=len(edges),
        nodes=list(nodes.values()),
        edges=edges,
        hotspots=hotspots,
    )