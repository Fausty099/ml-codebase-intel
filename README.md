# ml-codebase-intel

Static AST codebase intelligence engine and interactive dependency profiler for Python machine learning and data engineering repositories.

`ml-codebase-intel` parses any local Python codebase into a directed dependency graph, computes cyclomatic complexity and centrality hotspots with NetworkX, and renders the structure in a dark-mode React dashboard with live traversal telemetry and source-code inspection.

![ml-codebase-intel dashboard](docs/dashboard.png)

## Capabilities

- **Python AST Graph Extraction:** Walks local repositories and extracts `module`, `class`, `function`, and `method` nodes alongside `DEFINES`, `IMPORTS`, `CALLS`, and `INHERITS` edges.
- **Graph Analytics & Hotspot Ranking:** Uses NetworkX degree centrality, in/out-degree counts, and AST-based cyclomatic complexity to surface tightly coupled or high-risk functions.
- **Interactive Canvas & Custom Layouts:** Supports force-directed, top-down tree, and radial graph layouts, live edge-flow particles, search/type filtering, and manual drag-to-pin node positioning..
- **Entity Inspector:** Click any node or hotspot row to view its exact Python source code, line range, complexity metrics, and clickable upstream callers.
- **Live Telemetry Console:** Tracks real-time AST traversal signals and hotspot complexity distributions using Recharts.

## Project Structure

```text
ml-codebase-intel/
├── src/
│   ├── models.py          # Pydantic schemas for nodes, edges, hotspots, and graphs
│   ├── parser.py          # Python AST walker, cyclomatic complexity, and NetworkX analytics
│   └── api.py             # FastAPI service exposing graph, analysis, and node inspection routes
├── tests/
│   └── test_parser.py     # Pytest suite covering AST parsing and API endpoints
├── frontend/
│   ├── src/
│   │   ├── App.jsx        # 4-panel dashboard, ForceGraph2D canvas, and Recharts monitors
│   │   └── index.css      # Tailwind v4 dark obsidian styling and ambient grid animation
│   └── vite.config.js     # Vite dev server and /api proxy to FastAPI
└── pyproject.toml