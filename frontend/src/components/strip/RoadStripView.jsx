import React, { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, AlertTriangle, ZoomIn, ZoomOut, RotateCcw, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { StatusBadge } from '@/components/rfi/StatusBadge';
import { formatChainage } from '@/lib/chainage';

const STATUS_COLORS = {
  APPROVED: { fill: '#10b981', stroke: '#047857', label: 'Approved' },
  UNDER_INSPECTION: { fill: '#f59e0b', stroke: '#b45309', label: 'Under Inspection / Open' },
  REJECTED: { fill: '#ef4444', stroke: '#b91c1c', label: 'Rejected' },
  REVOKED: { fill: '#881337', stroke: '#4c0519', label: 'Revoked (Lab Fail)' },
  NOT_STARTED: { fill: '#e2e8f0', stroke: '#cbd5e1', label: 'Not Started' },
};

export function RoadStripView({ stripData }) {
  const svgRef = useRef(null);
  const [selectedSegment, setSelectedSegment] = useState(null);
  const [viewWindow, setViewWindow] = useState(null);

  if (!stripData) return null;

  const totalLen = stripData.totalPhysicalLengthM || 20000;
  const winStart = viewWindow ? viewWindow.start : 0;
  const winEnd = viewWindow ? viewWindow.end : totalLen;
  const winSpan = Math.max(100, winEnd - winStart);

  // Render top-to-bottom road cross-section (BC on top down to Embankment at bottom)
  const layersDesc = [...stripData.layers].sort((a, b) => b.sequenceOrder - a.sequenceOrder);

  const svgWidth = 1120;
  const leftLabelW = 140;
  const rightStatsW = 90;
  const chartW = svgWidth - leftLabelW - rightStatsW;
  const rowH = 38;
  const rowGap = 10;
  const topPad = 48;
  const bottomPad = 36;
  const svgHeight = topPad + layersDesc.length * (rowH + rowGap) + bottomPad;

  const toX = (physM) => leftLabelW + ((physM - winStart) / winSpan) * chartW;

  // Build nice tick interval based on visible span
  const tickStep = winSpan <= 2000 ? 200 : winSpan <= 5000 ? 500 : winSpan <= 12000 ? 1000 : 2000;
  const firstTick = Math.ceil(winStart / tickStep) * tickStep;
  const ticks = [];
  for (let t = firstTick; t <= winEnd; t += tickStep) {
    ticks.push(t);
  }

  const handleZoomIn = () => {
    const mid = (winStart + winEnd) / 2;
    const nextHalf = Math.max(500, winSpan / 4);
    setViewWindow({
      start: Math.max(0, Math.round(mid - nextHalf)),
      end: Math.min(totalLen, Math.round(mid + nextHalf)),
    });
  };

  const handleZoomOut = () => {
    if (!viewWindow) return;
    const mid = (winStart + winEnd) / 2;
    const nextHalf = Math.min(totalLen / 2, winSpan);
    const s = Math.max(0, Math.round(mid - nextHalf));
    const e = Math.min(totalLen, Math.round(mid + nextHalf));
    if (e - s >= totalLen - 50) setViewWindow(null);
    else setViewWindow({ start: s, end: e });
  };

  const handleExportPng = () => {
    const svgEl = svgRef.current;
    if (!svgEl) return;
    const serializer = new XMLSerializer();
    const svgString = serializer.serializeToString(svgEl);
    const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    const img = new Image();
    img.onload = () => {
      const scale = 2;
      const canvas = document.createElement('canvas');
      canvas.width = svgWidth * scale;
      canvas.height = svgHeight * scale;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.scale(scale, scale);
      ctx.drawImage(img, 0, 0);
      URL.revokeObjectURL(url);
      const pngUrl = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = pngUrl;
      a.download = `strip-view-${stripData.packageCode}.png`;
      a.click();
    };
    img.src = url;
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          {Object.entries(STATUS_COLORS).map(([key, cfg]) => (
            <span key={key} className="inline-flex items-center gap-1.5 font-medium text-slate-700">
              <span
                className="inline-block h-3.5 w-3.5 rounded-sm border"
                style={{ backgroundColor: cfg.fill, borderColor: cfg.stroke }}
              />
              {cfg.label}
            </span>
          ))}
          <span className="inline-flex items-center gap-1.5 font-medium text-red-700">
            <AlertTriangle className="h-3.5 w-3.5" /> At Risk Overlay
          </span>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={handleZoomIn}>
            <ZoomIn className="h-3.5 w-3.5" /> Zoom In
          </Button>
          <Button variant="outline" size="sm" onClick={handleZoomOut} disabled={!viewWindow}>
            <ZoomOut className="h-3.5 w-3.5" /> Zoom Out
          </Button>
          {viewWindow && (
            <Button variant="outline" size="sm" onClick={() => setViewWindow(null)}>
              <RotateCcw className="h-3.5 w-3.5" /> Reset
            </Button>
          )}
          <Button variant="default" size="sm" onClick={handleExportPng}>
            <Download className="h-3.5 w-3.5" /> Export PNG
          </Button>
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border bg-white p-3 shadow-sm">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          className="w-full min-w-[840px] select-none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <pattern
              id="atRiskHatch"
              width="8"
              height="8"
              patternTransform="rotate(45 0 0)"
              patternUnits="userSpaceOnUse"
            >
              <line x1="0" y1="0" x2="0" y2="8" stroke="#dc2626" strokeWidth="2.5" strokeOpacity="0.65" />
            </pattern>
            <clipPath id="stripChartClip">
              <rect x={leftLabelW} y={topPad - 10} width={chartW} height={svgHeight - topPad} />
            </clipPath>
          </defs>

          {/* Header title inside SVG for clean PNG export */}
          <text x={14} y={22} fontSize="13" fontWeight="700" fill="#0f172a">
            {stripData.packageCode} — Layer-Wise Road Strip View (Click any stretch to inspect RFIs)
          </text>

          {/* Vertical grid lines & chainage axis */}
          {ticks.map((t) => {
            const x = toX(t);
            return (
              <g key={t}>
                <line
                  x1={x}
                  y1={topPad - 4}
                  x2={x}
                  y2={svgHeight - bottomPad + 6}
                  stroke="#e2e8f0"
                  strokeDasharray="3,3"
                />
                <text
                  x={x}
                  y={svgHeight - 12}
                  textAnchor="middle"
                  fontSize="10"
                  fill="#64748b"
                  fontFamily="monospace"
                >
                  {formatChainage(t)}
                </text>
              </g>
            );
          })}

          {/* Realignment equation vertical marker (Variant C) */}
          {stripData.realignmentMarkers?.map((mk) => {
            if (mk.physM < winStart || mk.physM > winEnd) return null;
            const x = toX(mk.physM);
            return (
              <g key={mk.sequenceOrder}>
                <line
                  x1={x}
                  y1={topPad - 16}
                  x2={x}
                  y2={svgHeight - bottomPad + 8}
                  stroke="#7c3aed"
                  strokeWidth="2"
                  strokeDasharray="5,3"
                />
                <rect x={x - 68} y={topPad - 26} width="136" height="16" rx="4" fill="#7c3aed" />
                <text x={x} y={topPad - 15} textAnchor="middle" fontSize="9.5" fontWeight="600" fill="#ffffff">
                  Eq: {mk.backChainage} → {mk.aheadChainage}
                </text>
              </g>
            );
          })}

          {/* Layer rows */}
          {layersDesc.map((layer, rowIdx) => {
            const y = topPad + rowIdx * (rowH + rowGap);
            return (
              <g key={layer.layerId}>
                <text x={14} y={y + 17} fontSize="12" fontWeight="600" fill="#1e293b">
                  {layer.sequenceOrder}. {layer.name}
                </text>
                <text x={14} y={y + 31} fontSize="10" fill="#64748b">
                  {layer.code}
                </text>

                <g clipPath="url(#stripChartClip)">
                  {layer.segments.map((seg, segIdx) => {
                    if (seg.physEndM <= winStart || seg.physStartM >= winEnd) return null;
                    const clampedStart = Math.max(seg.physStartM, winStart);
                    const clampedEnd = Math.min(seg.physEndM, winEnd);
                    const x = toX(clampedStart);
                    const w = Math.max(2, toX(clampedEnd) - x);
                    const color = STATUS_COLORS[seg.status] || STATUS_COLORS.NOT_STARTED;

                    return (
                      <g
                        key={`${layer.layerId}-${segIdx}`}
                        className="cursor-pointer transition-opacity hover:opacity-85"
                        onClick={() => setSelectedSegment({ layer, seg })}
                      >
                        <rect
                          x={x}
                          y={y}
                          width={w}
                          height={rowH}
                          fill={color.fill}
                          stroke="#ffffff"
                          strokeWidth="0.75"
                        />
                        {seg.atRisk && (
                          <rect
                            x={x}
                            y={y}
                            width={w}
                            height={rowH}
                            fill="url(#atRiskHatch)"
                            stroke="#dc2626"
                            strokeWidth="1.5"
                          />
                        )}
                        <title>
                          {`${layer.name} | ${seg.label} | ${color.label}${seg.atRisk ? ' (AT RISK)' : ''}`}
                        </title>
                      </g>
                    );
                  })}
                </g>

                <text
                  x={leftLabelW + chartW + 10}
                  y={y + 23}
                  fontSize="11"
                  fontWeight="600"
                  fill="#0f172a"
                >
                  {layer.kmDone.toFixed(2)} km
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Selected stretch detail panel */}
      {selectedSegment && (
        <div className="rounded-xl border border-blue-200 bg-white p-4 shadow-sm">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-slate-900">
                  {selectedSegment.layer.name} — {selectedSegment.seg.label}
                </span>
                <Badge variant="outline">{selectedSegment.seg.lengthM} m</Badge>
                {selectedSegment.seg.atRisk && (
                  <Badge variant="destructive">At Risk</Badge>
                )}
              </div>
              <p className="mt-1 text-xs text-slate-500">
                Status: {STATUS_COLORS[selectedSegment.seg.status]?.label || selectedSegment.seg.status}
              </p>
            </div>
            <button
              onClick={() => setSelectedSegment(null)}
              className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-3">
            {selectedSegment.seg.rfis.length === 0 ? (
              <p className="text-sm text-slate-500">
                No RFIs have been raised for this stretch yet.
              </p>
            ) : (
              <div className="divide-y rounded-lg border">
                {selectedSegment.seg.rfis.map((r) => (
                  <div key={r.id} className="flex items-center justify-between px-3 py-2.5 text-sm">
                    <div>
                      <Link
                        to={`/rfis/${r.id}`}
                        className="font-semibold text-blue-600 hover:underline"
                      >
                        {r.rfiNumber}
                      </Link>
                      <span className="ml-2 text-xs text-slate-500">({r.rangeLabel})</span>
                    </div>
                    <StatusBadge status={r.status} atRisk={r.atRisk} />
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
