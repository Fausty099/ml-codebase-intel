import { useEffect, useMemo, useRef, useState } from 'react'
import ForceGraph2D from 'react-force-graph-2d'
import {
  Activity,
  BarChart3,
  Code2,
  Cpu,
  FileCode,
  GitBranch,
  Layers,
  Pause,
  Play,
  RefreshCw,
  Search,
  Terminal,
} from 'lucide-react'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'

const NODE_COLORS = {
  module: '#60a5fa',
  class: '#c084fc',
  function: '#43bfa0',
  method: '#f59e0b',
}

const EDGE_COLORS = {
  DEFINES: 'rgba(148, 163, 184, 0.22)',
  IMPORTS: 'rgba(96, 165, 250, 0.45)',
  CALLS: 'rgba(67, 191, 160, 0.65)',
  INHERITS: 'rgba(192, 132, 252, 0.65)',
}

// Deterministic phase offset so every dot breathes at its own gentle rhythm
const hashPhase = (str = '') => {
  let h = 0
  for (let i = 0; i < str.length; i++) {
    h = (h * 31 + str.charCodeAt(i)) % 360
  }
  return h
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

  // Ambient live telemetry state
  const [liveMode, setLiveMode] = useState(true)
  const [pulseNodeId, setPulseNodeId] = useState(null)
  const [telemetryFeed, setTelemetryFeed] = useState([])
  const [chartTab, setChartTab] = useState('stream') // 'stream' | 'bars'

  const [layoutMode, setLayoutMode] = useState('force') // 'force' | 'td' | 'radialout'

  const resetLayout = () => {
    filteredGraph.nodes.forEach((n) => {
      n.fx = undefined
      n.fy = undefined
    })
    setLayoutMode('force')
    fgRef.current?.d3ReheatSimulation()
    setTimeout(() => fgRef.current?.zoomToFit(450, 65), 350)
  }

  const graphWrapRef = useRef(null)
  const fgRef = useRef(null)
  const tickRef = useRef(0)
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

      // Seed the rolling telemetry stream with initial real nodes
      const initialNodes = (data.nodes || []).slice(0, 12)
      setTelemetryFeed(
        initialNodes.map((n, idx) => ({
          tick: `T-${initialNodes.length - idx}`,
          name: n.name,
          complexity: n.complexity,
          centrality: Math.round(n.centrality * 100),
        }))
      )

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

  // Live trace pulse: gently hops through real AST nodes and feeds the moving chart
  useEffect(() => {
    if (!liveMode || !graph?.nodes?.length) return

    const interval = setInterval(() => {
      const pool = graph.nodes.filter((n) => n.node_type !== 'module')
      const sourceList = pool.length > 0 ? pool : graph.nodes
      const picked = sourceList[tickRef.current % sourceList.length]
      tickRef.current += 1

      setPulseNodeId(picked.id)
      const now = new Date()
      const stamp = `${String(now.getMinutes()).padStart(2, '0')}:${String(
        now.getSeconds()
      ).padStart(2, '0')}`

      setTelemetryFeed((prev) => [
        ...prev.slice(-17),
        {
          tick: stamp,
          name: picked.name,
          complexity: picked.complexity,
          centrality: Math.round(picked.centrality * 100),
        },
      ])
    }, 1800)

    return () => clearInterval(interval)
  }, [liveMode, graph])

  const filteredGraph = useMemo(() => {
    if (!graph) return { nodes: [], links: [] }
    const q = search.trim().toLowerCase()

    const visibleNodes = graph.nodes
      .filter((n) => nodeFilters[n.node_type])
      .filter(
        (n) => !q || n.name.toLowerCase().includes(q) || n.file_path.toLowerCase().includes(q)
      )
      .map((n) => ({ ...n }))

    const visibleIds = new Set(visibleNodes.map((n) => n.id))
    const visibleLinks = graph.edges
      .filter(
        (e) => edgeFilters[e.edge_type] && visibleIds.has(e.source) && visibleIds.has(e.target)
      )
      .map((e) => ({ source: e.source, target: e.target, edge_type: e.edge_type }))

    return { nodes: visibleNodes, links: visibleLinks }
  }, [graph, nodeFilters, edgeFilters, search])

  const hotspotBarData = useMemo(() => {
    if (!graph?.hotspots) return []
    return graph.hotspots.slice(0, 6).map((h) => ({
      id: h.id,
      name: h.name.length > 14 ? `${h.name.slice(0, 12)}..` : h.name,
      fullName: h.name,
      complexity: h.complexity,
      centrality: Math.round(h.centrality * 100),
      node_type: h.node_type,
    }))
  }, [graph])

  const maxComplexity = useMemo(() => {
    if (!graph?.hotspots?.length) return 1
    return Math.max(...graph.hotspots.map((h) => h.complexity), 1)
  }, [graph])

  // Spread nodes smoothly and keep a subtle organic floating drift
  useEffect(() => {
    if (!fgRef.current) return
    fgRef.current.d3Force('charge')?.strength(-280)
    fgRef.current.d3Force('link')?.distance(80)
    fgRef.current.d3ReheatSimulation()

    const timer = setTimeout(() => {
      fgRef.current?.zoomToFit(500, 65)
    }, 550)
    return () => clearTimeout(timer)
  }, [filteredGraph])

  const focusNode = (id) => {
    selectNode(id)
    const target = filteredGraph.nodes.find((n) => n.id === id)
    if (target && fgRef.current && typeof target.x === 'number') {
      fgRef.current.centerAt(target.x, target.y, 600)
      fgRef.current.zoom(3.0, 600)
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
          <button
            onClick={() => setLiveMode((v) => !v)}
            className={`px-2.5 py-1 rounded border text-[11px] flex items-center gap-1.5 cursor-pointer transition-colors ${
              liveMode
                ? 'border-[#43bfa0]/50 bg-[#43bfa0]/10 text-[#43bfa0]'
                : 'border-zinc-700 bg-zinc-900 text-zinc-400'
            }`}
          >
            {liveMode ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
            {liveMode ? 'LIVE PULSE' : 'PAUSED'}
          </button>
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
        <main ref={graphWrapRef} className="flex-1 relative ambient-grid overflow-hidden">
          {error && (
            <div className="absolute top-3 left-3 z-10 bg-red-950/90 border border-red-800 text-red-200 px-3 py-2 rounded text-xs font-mono">
              Error: {error}
            </div>
          )}

          <div className="absolute top-3 right-3 z-10 flex items-center gap-1 bg-[#0e1014]/90 border border-zinc-800 rounded p-1 text-[10px] font-mono">
            {[
              { id: 'force', label: 'FORCE' },
              { id: 'td', label: 'TREE' },
              { id: 'radialout', label: 'RADIAL' },
            ].map((mode) => (
              <button
                key={mode.id}
                onClick={() => setLayoutMode(mode.id)}
                className={`px-2 py-0.5 rounded cursor-pointer transition-colors ${
                  layoutMode === mode.id
                    ? 'bg-[#43bfa0]/20 text-[#43bfa0]'
                    : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                {mode.label}
              </button>
            ))}
            <button
              onClick={resetLayout}
              className="px-2 py-0.5 rounded text-zinc-400 hover:text-white border-l border-zinc-800 ml-0.5 pl-2 cursor-pointer"
              title="Unpin all dragged nodes"
            >
              RESET
            </button>
          </div>


          <ForceGraph2D
            ref={fgRef}
            width={dims.width}
            height={dims.height}
            graphData={filteredGraph}
            backgroundColor="rgba(0,0,0,0)"
            d3AlphaDecay={0.015}
            d3VelocityDecay={0.25}
            nodeLabel={(n) =>
              `${n.node_type.toUpperCase()}: ${n.name} (complexity: ${n.complexity})`
            }
            linkColor={(l) => EDGE_COLORS[l.edge_type] || 'rgba(148,163,184,0.3)'}
            linkDirectionalArrowLength={4}
            linkDirectionalArrowRelPos={1}
            linkWidth={(l) => (l.edge_type === 'CALLS' ? 1.5 : 0.9)}
            linkDirectionalParticles={(l) =>
              !liveMode
                ? 0
                : l.edge_type === 'CALLS'
                  ? 3
                  : l.edge_type === 'IMPORTS'
                    ? 2
                    : 1
            }
            linkDirectionalParticleSpeed={(l) =>
              l.edge_type === 'CALLS' ? 0.0055 : l.edge_type === 'IMPORTS' ? 0.0035 : 0.0018
            }
            linkDirectionalParticleWidth={(l) => (l.edge_type === 'DEFINES' ? 1.6 : 2.5)}
            linkDirectionalParticleColor={(l) =>
              l.edge_type === 'CALLS'
                ? '#43bfa0'
                : l.edge_type === 'IMPORTS'
                  ? '#60a5fa'
                  : 'rgba(148, 163, 184, 0.5)'
            }
            onNodeClick={(node) => selectNode(node.id)}
            dagMode={layoutMode === 'force' ? null : layoutMode}
            dagLevelDistance={65}
            onDagError={() => false}
            onNodeDragEnd={(node) => {
              node.fx = node.x
              node.fy = node.y
            }}
            onNodeRightClick={(node) => {
              node.fx = undefined
              node.fy = undefined
              fgRef.current?.d3ReheatSimulation()
            }}
            nodeCanvasObject={(node, ctx, globalScale) => {
              const now = Date.now()
              const phase = hashPhase(node.id)
              const isSelected = node.id === selectedId
              const isPulsing = liveMode && node.id === pulseNodeId
              const baseRadius = Math.max(4.5, Math.min(12, 4.5 + node.centrality * 10))
              const color = NODE_COLORS[node.node_type] || '#94a3b8'

              // Subtle continuous ambient float per dot
              const driftX = liveMode ? Math.sin(now / 1200 + phase) * 1.1 : 0
              const driftY = liveMode ? Math.cos(now / 1400 + phase) * 1.1 : 0
              const nx = node.x + driftX
              const ny = node.y + driftY

              // Gentle breathing aura on every node (stronger on hotspots)
              if (liveMode) {
                const breathe = 1.5 + Math.sin(now / 650 + phase) * 1.5
                ctx.beginPath()
                ctx.arc(nx, ny, baseRadius + breathe, 0, 2 * Math.PI)
                ctx.fillStyle = isPulsing
                  ? 'rgba(245, 158, 11, 0.30)'
                  : node.complexity >= 5
                    ? 'rgba(67, 191, 160, 0.18)'
                    : 'rgba(148, 163, 184, 0.08)'
                ctx.fill()
              }

              // Expanding telemetry ping ring on the live-traced node
              if (isPulsing) {
                const ping = ((now % 1800) / 1800) * 12
                const alpha = Math.max(0, 0.65 - (ping / 12) * 0.65)
                ctx.beginPath()
                ctx.arc(nx, ny, baseRadius + ping, 0, 2 * Math.PI)
                ctx.strokeStyle = `rgba(67, 191, 160, ${alpha})`
                ctx.lineWidth = 1.2 / globalScale
                ctx.stroke()
              }

              // Selected node halo
              if (isSelected) {
                const pulse = 3 + Math.sin(now / 300) * 2.5
                ctx.beginPath()
                ctx.arc(nx, ny, baseRadius + pulse, 0, 2 * Math.PI)
                ctx.fillStyle = 'rgba(67, 191, 160, 0.28)'
                ctx.fill()
              }

              // Core dot
              ctx.beginPath()
              ctx.arc(nx, ny, baseRadius, 0, 2 * Math.PI)
              ctx.fillStyle = color
              ctx.fill()

              if (isSelected) {
                ctx.lineWidth = 1.5 / globalScale
                ctx.strokeStyle = '#ffffff'
                ctx.stroke()
              }

              // Node label
              const fontSize = Math.max(8, 10 / globalScale)
              ctx.font = `${fontSize}px ui-monospace, SFMono-Regular, monospace`
              ctx.textAlign = 'center'
              ctx.textBaseline = 'top'
              ctx.fillStyle = isSelected || isPulsing ? '#ffffff' : 'rgba(229, 231, 235, 0.84)'
              ctx.fillText(node.name, nx, ny + baseRadius + 3)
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
                        className="w-full text-left px-2 py-1 rounded bg-[#0b0c0e] hover:bg-zinc-800/80 border border-zinc-800/60 text-xs font-mono flex items-center justify-between cursor-pointer transition-colors"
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

      {/* BOTTOM PANEL: SPLIT HOTSPOTS TABLE + LIVE MOVING METRIC CHARTS */}
      <section className="h-52 shrink-0 border-t border-zinc-800/80 bg-[#0d0f13] flex">
        {/* LEFT HALF: HOTSPOTS TABLE */}
        <div className="w-[56%] flex flex-col border-r border-zinc-800/80 min-w-0">
          <div className="px-4 py-1.5 border-b border-zinc-800/80 flex items-center justify-between text-[11px]">
            <span className="font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
              <Terminal className="w-3.5 h-3.5 text-[#43bfa0]" /> Complexity & Centrality Hotspots
            </span>
            <span className="text-zinc-500 font-mono flex items-center gap-1.5">
              <span className="relative flex h-2 w-2">
                {liveMode && (
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#43bfa0] opacity-75" />
                )}
                <span className="relative inline-flex rounded-full h-2 w-2 bg-[#43bfa0]" />
              </span>
              LIVE AST TELEMETRY
            </span>
          </div>

          <div className="flex-1 overflow-y-auto">
            <table className="w-full text-left text-xs font-mono">
              <thead className="text-[10px] uppercase text-zinc-500 bg-[#0b0c0e] sticky top-0">
                <tr>
                  <th className="px-4 py-1.5">Entity</th>
                  <th className="px-3 py-1.5">Type</th>
                  <th className="px-3 py-1.5">File</th>
                  <th className="px-3 py-1.5 text-right">Centrality</th>
                  <th className="px-4 py-1.5 text-right">Complexity</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/50">
                {graph?.hotspots.map((h) => {
                  const isActiveTrace = liveMode && pulseNodeId === h.id
                  const widthPct = Math.max(8, Math.round((h.complexity / maxComplexity) * 100))
                  return (
                    <tr
                      key={h.id}
                      onClick={() => focusNode(h.id)}
                      className={`cursor-pointer transition-colors hover:bg-zinc-800/40 ${
                        selectedId === h.id
                          ? 'bg-[#43bfa0]/15'
                          : isActiveTrace
                            ? 'bg-amber-500/10'
                            : ''
                      }`}
                    >
                      <td className="px-4 py-1.5 text-zinc-100 font-semibold truncate max-w-[160px]">
                        {h.name}
                      </td>
                      <td className="px-3 py-1.5">
                        <span style={{ color: NODE_COLORS[h.node_type] }}>{h.node_type}</span>
                      </td>
                      <td className="px-3 py-1.5 text-zinc-400 truncate max-w-[140px]">
                        {h.file_path}
                      </td>
                      <td className="px-3 py-1.5 text-right text-zinc-300">{h.centrality}</td>
                      <td className="px-4 py-1.5 text-right">
                        <div className="flex items-center justify-end gap-2">
                          <div className="w-14 h-1.5 bg-zinc-800 rounded overflow-hidden">
                            <div
                              className="h-full bg-[#43bfa0] transition-all duration-500"
                              style={{ width: `${widthPct}%` }}
                            />
                          </div>
                          <span className="font-semibold text-[#43bfa0] w-6 text-right">
                            {h.complexity}
                          </span>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* RIGHT HALF: MOVING METRIC CHARTS */}
        <div className="w-[44%] flex flex-col min-w-0 bg-[#0b0c0e]/70">
          <div className="px-3 py-1.5 border-b border-zinc-800/80 flex items-center justify-between text-[11px]">
            <span className="font-semibold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
              {chartTab === 'stream' ? (
                <Activity className="w-3.5 h-3.5 text-[#43bfa0]" />
              ) : (
                <BarChart3 className="w-3.5 h-3.5 text-[#43bfa0]" />
              )}
              {chartTab === 'stream' ? 'Live Traversal Signal' : 'Hotspot Complexity Profile'}
            </span>
            <div className="flex items-center gap-1">
              <button
                onClick={() => setChartTab('stream')}
                className={`px-2 py-0.5 rounded text-[10px] font-mono cursor-pointer transition-colors ${
                  chartTab === 'stream'
                    ? 'bg-[#43bfa0]/20 text-[#43bfa0]'
                    : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                LIVE STREAM
              </button>
              <button
                onClick={() => setChartTab('bars')}
                className={`px-2 py-0.5 rounded text-[10px] font-mono cursor-pointer transition-colors ${
                  chartTab === 'bars'
                    ? 'bg-[#43bfa0]/20 text-[#43bfa0]'
                    : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                HOTSPOTS
              </button>
            </div>
          </div>

          <div className="flex-1 min-h-0 min-w-0 p-2">
            {chartTab === 'stream' ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={telemetryFeed} margin={{ top: 6, right: 10, left: -24, bottom: 0 }}>
                  <defs>
                    <linearGradient id="jadeGlow" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#43bfa0" stopOpacity={0.45} />
                      <stop offset="95%" stopColor="#43bfa0" stopOpacity={0.0} />
                    </linearGradient>
                    <linearGradient id="blueGlow" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#60a5fa" stopOpacity={0.3} />
                      <stop offset="95%" stopColor="#60a5fa" stopOpacity={0.0} />
                    </linearGradient>
                  </defs>
                  <XAxis
                    dataKey="tick"
                    tick={{ fill: '#71717a', fontSize: 9 }}
                    axisLine={{ stroke: '#27272a' }}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fill: '#71717a', fontSize: 9 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0e1014',
                      border: '1px solid #27272a',
                      borderRadius: '6px',
                      fontSize: '11px',
                      fontFamily: 'monospace',
                    }}
                    labelFormatter={(_, payload) => payload?.[0]?.payload?.name || ''}
                  />
                  <Area
                    type="monotone"
                    dataKey="complexity"
                    name="Complexity"
                    stroke="#43bfa0"
                    strokeWidth={2}
                    fill="url(#jadeGlow)"
                    isAnimationActive={true}
                    animationDuration={450}
                  />
                  <Area
                    type="monotone"
                    dataKey="centrality"
                    name="Centrality %"
                    stroke="#60a5fa"
                    strokeWidth={1.5}
                    fill="url(#blueGlow)"
                    isAnimationActive={true}
                    animationDuration={450}
                  />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={hotspotBarData} margin={{ top: 6, right: 10, left: -24, bottom: 0 }}>
                  <XAxis
                    dataKey="name"
                    tick={{ fill: '#a1a1aa', fontSize: 9 }}
                    axisLine={{ stroke: '#27272a' }}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fill: '#71717a', fontSize: 9 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: 'rgba(255,255,255,0.04)' }}
                    contentStyle={{
                      backgroundColor: '#0e1014',
                      border: '1px solid #27272a',
                      borderRadius: '6px',
                      fontSize: '11px',
                      fontFamily: 'monospace',
                    }}
                    labelFormatter={(_, payload) => payload?.[0]?.payload?.fullName || ''}
                  />
                  <Bar
                    dataKey="complexity"
                    name="Complexity"
                    radius={[4, 4, 0, 0]}
                    onClick={(entry) => entry?.id && focusNode(entry.id)}
                    className="cursor-pointer"
                  >
                    {hotspotBarData.map((entry) => (
                      <Cell
                        key={entry.id}
                        fill={
                          entry.id === selectedId
                            ? '#ffffff'
                            : NODE_COLORS[entry.node_type] || '#43bfa0'
                        }
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </section>
    </div>
  )
}