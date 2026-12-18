import { useEffect, useMemo, useRef, useState } from 'react'
import ForceGraph2D from 'react-force-graph-2d'
import {
  Activity,
  Code2,
  Cpu,
  FileCode,
  GitBranch,
  Layers,
  RefreshCw,
  Search,
  Terminal,
} from 'lucide-react'

const NODE_COLORS = {
  module: '#60a5fa',   // Blue
  class: '#c084fc',    // Purple
  function: '#43bfa0', // Jade Green
  method: '#f59e0b',   // Amber
}

const EDGE_COLORS = {
  DEFINES: 'rgba(148, 163, 184, 0.25)',
  IMPORTS: 'rgba(96, 165, 250, 0.45)',
  CALLS: 'rgba(67, 191, 160, 0.65)',
  INHERITS: 'rgba(192, 132, 252, 0.65)',
}

export default function App() {
  const [repoPath, setRepoPath] = useState('.')
  const [graph, setGraph] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const [search, setSearch] = useState('')
  const [nodeFilters, setNodeFilters] = useState({
    module: true,
    class: true,
    function: true,
    method: true,
  })
  const [edgeFilters, setEdgeFilters] = useState({
    DEFINES: true,
    IMPORTS: true,
    CALLS: true,
    INHERITS: true,
  })

  const [selectedId, setSelectedId] = useState(null)
  const [nodeDetail, setNodeDetail] = useState(null)

  const graphWrapRef = useRef(null)
  const fgRef = useRef(null)
  const [dims, setDims] = useState({ width: 800, height: 500 })

  useEffect(() => {
    if (!graphWrapRef.current) return
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setDims({
          width: Math.max(300, Math.floor(entry.contentRect.width)),
          height: Math.max(250, Math.floor(entry.contentRect.height)),
        })
      }
    })
    observer.observe(graphWrapRef.current)
    return () => observer.disconnect()
  }, [])

  const loadGraph = async (targetPath = repoPath, isPost = false) => {
    setLoading(true)
    setError(null)
    try {
      const res = isPost
        ? await fetch('/api/analyze', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ path: targetPath }),
          })
        : await fetch(`/api/graph?path=${encodeURIComponent(targetPath)}`)

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}))
        throw new Error(errData.detail || `HTTP ${res.status}`)
      }
      const data = await res.json()
      setGraph(data)
      if (data.hotspots?.length > 0) {
        selectNode(data.hotspots[0].id, targetPath)
      }
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadGraph('.')
  }, [])

  const selectNode = async (id, pathOverride = repoPath) => {
    setSelectedId(id)
    try {
      const res = await fetch(
        `/api/node/${encodeURIComponent(id)}?path=${encodeURIComponent(pathOverride)}`
      )
      if (res.ok) {
        setNodeDetail(await res.json())
      }
    } catch {
      // ignore transient fetch errors
    }
  }

  const filteredGraph = useMemo(() => {
    if (!graph) return { nodes: [], links: [] }
    const q = search.trim().toLowerCase()

    const visibleNodes = graph.nodes
      .filter((n) => nodeFilters[n.node_type])
      .filter((n) => !q || n.name.toLowerCase().includes(q) || n.file_path.toLowerCase().includes(q))
      .map((n) => ({ ...n }))

    const visibleIds = new Set(visibleNodes.map((n) => n.id))
    const visibleLinks = graph.edges
      .filter((e) => edgeFilters[e.edge_type] && visibleIds.has(e.source) && visibleIds.has(e.target))
      .map((e) => ({ source: e.source, target: e.target, edge_type: e.edge_type }))

    return { nodes: visibleNodes, links: visibleLinks }
  }, [graph, nodeFilters, edgeFilters, search])

  const focusNode = (id) => {
    selectNode(id)
    const target = filteredGraph.nodes.find((n) => n.id === id)
    if (target && fgRef.current && typeof target.x === 'number') {
      fgRef.current.centerAt(target.x, target.y, 600)
      fgRef.current.zoom(3.2, 600)
    }
  }

  return (
    <div className="h-screen w-screen flex flex-col bg-[#0b0c0e] text-zinc-200 select-none">
      {/* TOP BAR */}
      <header className="h-12 shrink-0 border-b border-zinc-800/80 bg-[#0e1014] px-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <Cpu className="w-4 h-4 text-[#43bfa0]" />
          <span className="font-semibold tracking-tight text-sm text-zinc-100">
            ml-codebase-intel
          </span>
          {graph && (
            <span className="text-xs px-2 py-0.5 rounded bg-zinc-800/80 text-[#43bfa0] font-mono">
              {graph.repo_name}
            </span>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault()
            loadGraph(repoPath, true)
          }}
          className="flex items-center gap-2 flex-1 max-w-md"
        >
          <input
            type="text"
            value={repoPath}
            onChange={(e) => setRepoPath(e.target.value)}
            placeholder="Local Python repo path (e.g. . or C:\path\to\repo)"
            className="w-full bg-[#0b0c0e] border border-zinc-800 rounded px-2.5 py-1 text-xs font-mono text-zinc-200 focus:outline-none focus:border-[#43bfa0]"
          />
          <button
            type="submit"
            disabled={loading}
            className="px-3 py-1 rounded bg-[#43bfa0] hover:bg-[#38a88b] text-[#0b0c0e] font-semibold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Analyze
          </button>
        </form>

        <div className="flex items-center gap-4 text-xs font-mono text-zinc-400">
          <span>
            FILES <strong className="text-zinc-100">{graph?.total_files ?? 0}</strong>
          </span>
          <span>
            NODES <strong className="text-zinc-100">{graph?.total_nodes ?? 0}</strong>
          </span>
          <span>
            EDGES <strong className="text-[#43bfa0]">{graph?.total_edges ?? 0}</strong>
          </span>
        </div>
      </header>

      {/* MAIN 3-COLUMN WORKSPACE */}
      <div className="flex-1 flex min-h-0">
        {/* LEFT PANEL: FILTERS */}
        <aside className="w-56 shrink-0 border-r border-zinc-800/80 bg-[#0d0f13] p-3 flex flex-col gap-5 overflow-y-auto">
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500 mb-2">
              Search Entities
            </div>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter nodes..."
                className="w-full bg-[#0b0c0e] border border-zinc-800 rounded pl-8 pr-2 py-1.5 text-xs text-zinc-200 focus:outline-none focus:border-[#43bfa0]"
              />
            </div>
          </div>

          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500 mb-2 flex items-center gap-1.5">
              <Layers className="w-3 h-3" /> Node Types
            </div>
            <div className="space-y-1.5">
              {Object.entries(NODE_COLORS).map(([type, color]) => (
                <label
                  key={type}
                  className="flex items-center justify-between text-xs cursor-pointer hover:text-white"
                >
                  <span className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={nodeFilters[type]}
                      onChange={() =>
                        setNodeFilters((prev) => ({ ...prev, [type]: !prev[type] }))
                      }
                      className="accent-[#43bfa0]"
                    />
                    <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: color }} />
                    <span className="capitalize">{type}</span>
                  </span>
                  <span className="text-[10px] font-mono text-zinc-500">
                    {graph?.nodes.filter((n) => n.node_type === type).length ?? 0}
                  </span>
                </label>
              ))}
            </div>
          </div>

          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500 mb-2 flex items-center gap-1.5">
              <GitBranch className="w-3 h-3" /> Edge Types
            </div>
            <div className="space-y-1.5">
              {Object.keys(EDGE_COLORS).map((type) => (
                <label
                  key={type}
                  className="flex items-center justify-between text-xs cursor-pointer hover:text-white"
                >
                  <span className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={edgeFilters[type]}
                      onChange={() =>
                        setEdgeFilters((prev) => ({ ...prev, [type]: !prev[type] }))
                      }
                      className="accent-[#43bfa0]"
                    />
                    <span className="font-mono text-[11px]">{type}</span>
                  </span>
                  <span className="text-[10px] font-mono text-zinc-500">
                    {graph?.edges.filter((e) => e.edge_type === type).length ?? 0}
                  </span>
                </label>
              ))}
            </div>
          </div>
        </aside>

        {/* CENTER PANEL: FORCE-DIRECTED GRAPH */}
        <main ref={graphWrapRef} className="flex-1 relative bg-[#0b0c0e] overflow-hidden">
          {error && (
            <div className="absolute top-3 left-3 z-10 bg-red-950/90 border border-red-800 text-red-200 px-3 py-2 rounded text-xs font-mono">
              Error: {error}
            </div>
          )}

          <ForceGraph2D
            ref={fgRef}
            width={dims.width}
            height={dims.height}
            graphData={filteredGraph}
            backgroundColor="#0b0c0e"
            nodeLabel={(n) => `${n.node_type.toUpperCase()}: ${n.name} (complexity: ${n.complexity})`}
            linkColor={(l) => EDGE_COLORS[l.edge_type] || 'rgba(148,163,184,0.3)'}
            linkDirectionalArrowLength={3.5}
            linkDirectionalArrowRelPos={1}
            linkWidth={(l) => (l.edge_type === 'CALLS' ? 1.4 : 0.8)}
            onNodeClick={(node) => selectNode(node.id)}
            nodeCanvasObject={(node, ctx, globalScale) => {
              const isSelected = node.id === selectedId
              const radius = Math.max(4, Math.min(12, 4 + node.centrality * 10))
              const color = NODE_COLORS[node.node_type] || '#94a3b8'

              if (isSelected) {
                ctx.beginPath()
                ctx.arc(node.x, node.y, radius + 4, 0, 2 * Math.PI)
                ctx.fillStyle = 'rgba(67, 191, 160, 0.28)'
                ctx.fill()
              }

              ctx.beginPath()
              ctx.arc(node.x, node.y, radius, 0, 2 * Math.PI)
              ctx.fillStyle = color
              ctx.fill()

              if (isSelected) {
                ctx.lineWidth = 1.5 / globalScale
                ctx.strokeStyle = '#ffffff'
                ctx.stroke()
              }

              const fontSize = Math.max(9, 11 / globalScale)
              ctx.font = `${fontSize}px ui-monospace, SFMono-Regular, monospace`
              ctx.textAlign = 'center'
              ctx.textBaseline = 'top'
              ctx.fillStyle = isSelected ? '#ffffff' : 'rgba(229, 231, 235, 0.78)'
              ctx.fillText(node.name, node.x, node.y + radius + 2)
            }}
          />
        </main>

        {/* RIGHT PANEL: ENTITY INSPECTOR */}
        <aside className="w-96 shrink-0 border-l border-zinc-800/80 bg-[#0d0f13] flex flex-col min-h-0">
          <div className="px-4 py-2.5 border-b border-zinc-800/80 flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
              <Code2 className="w-3.5 h-3.5 text-[#43bfa0]" /> Entity Detail
            </span>
            {nodeDetail && (
              <span
                className="text-[10px] font-mono uppercase px-2 py-0.5 rounded font-semibold text-[#0b0c0e]"
                style={{ backgroundColor: NODE_COLORS[nodeDetail.node.node_type] }}
              >
                {nodeDetail.node.node_type}
              </span>
            )}
          </div>

          {!nodeDetail ? (
            <div className="p-6 text-xs text-zinc-500">
              Click any node on the graph to inspect its source code, complexity, and callers.
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto p-4 space-y-4 select-text">
              <div>
                <h2 className="text-base font-semibold text-white font-mono break-all">
                  {nodeDetail.node.name}
                </h2>
                <p className="text-xs font-mono text-zinc-400 mt-0.5 flex items-center gap-1.5">
                  <FileCode className="w-3.5 h-3.5 text-zinc-500" />
                  {nodeDetail.node.file_path}:{nodeDetail.node.line_start}-{nodeDetail.node.line_end}
                </p>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="bg-[#0b0c0e] border border-zinc-800/80 rounded p-2">
                  <div className="text-[10px] text-zinc-500 uppercase">Complexity</div>
                  <div className="text-sm font-mono font-semibold text-[#43bfa0]">
                    {nodeDetail.node.complexity}
                  </div>
                </div>
                <div className="bg-[#0b0c0e] border border-zinc-800/80 rounded p-2">
                  <div className="text-[10px] text-zinc-500 uppercase">Centrality</div>
                  <div className="text-sm font-mono font-semibold text-zinc-100">
                    {nodeDetail.node.centrality}
                  </div>
                </div>
                <div className="bg-[#0b0c0e] border border-zinc-800/80 rounded p-2">
                  <div className="text-[10px] text-zinc-500 uppercase">Lines</div>
                  <div className="text-sm font-mono font-semibold text-zinc-100">
                    {nodeDetail.node.loc}
                  </div>
                </div>
              </div>

              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500 mb-1.5">
                  Upstream Callers ({nodeDetail.callers.length})
                </div>
                {nodeDetail.callers.length === 0 ? (
                  <p className="text-xs text-zinc-600 font-mono">None</p>
                ) : (
                  <div className="space-y-1">
                    {nodeDetail.callers.map((c, idx) => (
                      <button
                        key={`${c.id}-${idx}`}
                        onClick={() => focusNode(c.id)}
                        className="w-full text-left px-2 py-1 rounded bg-[#0b0c0e] hover:bg-zinc-800/80 border border-zinc-800/60 text-xs font-mono flex items-center justify-between cursor-pointer"
                      >
                        <span className="text-zinc-200 truncate">{c.name}</span>
                        <span className="text-[10px] text-[#43bfa0]">{c.edge_type}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500 mb-1.5">
                  Source Code
                </div>
                <pre className="bg-[#08090b] border border-zinc-800/80 rounded p-3 text-[11px] font-mono text-zinc-300 overflow-x-auto leading-relaxed">
                  {nodeDetail.node.source_code || '# No source available'}
                </pre>
              </div>
            </div>
          )}
        </aside>
      </div>

      {/* BOTTOM PANEL: HOTSPOTS & COMPLEXITY CONSOLE */}
      <section className="h-44 shrink-0 border-t border-zinc-800/80 bg-[#0d0f13] flex flex-col">
        <div className="px-4 py-1.5 border-b border-zinc-800/80 flex items-center justify-between text-[11px]">
          <span className="font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
            <Terminal className="w-3.5 h-3.5 text-[#43bfa0]" /> Complexity & Centrality Hotspots
          </span>
          <span className="text-zinc-500 font-mono flex items-center gap-1.5">
            <Activity className="w-3.5 h-3.5 text-[#43bfa0]" /> LIVE AST TELEMETRY
          </span>
        </div>

        <div className="flex-1 overflow-y-auto">
          <table className="w-full text-left text-xs font-mono">
            <thead className="text-[10px] uppercase text-zinc-500 bg-[#0b0c0e] sticky top-0">
              <tr>
                <th className="px-4 py-1.5">Entity</th>
                <th className="px-4 py-1.5">Type</th>
                <th className="px-4 py-1.5">File</th>
                <th className="px-4 py-1.5 text-right">In-Degree</th>
                <th className="px-4 py-1.5 text-right">Centrality</th>
                <th className="px-4 py-1.5 text-right">Complexity</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/50">
              {graph?.hotspots.map((h) => (
                <tr
                  key={h.id}
                  onClick={() => focusNode(h.id)}
                  className={`cursor-pointer hover:bg-zinc-800/40 ${
                    selectedId === h.id ? 'bg-[#43bfa0]/10' : ''
                  }`}
                >
                  <td className="px-4 py-1.5 text-zinc-100 font-semibold">{h.name}</td>
                  <td className="px-4 py-1.5">
                    <span style={{ color: NODE_COLORS[h.node_type] }}>{h.node_type}</span>
                  </td>
                  <td className="px-4 py-1.5 text-zinc-400">{h.file_path}</td>
                  <td className="px-4 py-1.5 text-right text-zinc-300">{h.in_degree}</td>
                  <td className="px-4 py-1.5 text-right text-zinc-300">{h.centrality}</td>
                  <td className="px-4 py-1.5 text-right font-semibold text-[#43bfa0]">
                    {h.complexity}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}