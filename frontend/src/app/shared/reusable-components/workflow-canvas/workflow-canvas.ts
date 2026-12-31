import { Component, computed, input, output, signal, viewChild, ElementRef } from '@angular/core';
import { outcomes, NODE_LABELS, type WorkflowDefinition, type WorkflowNode, type WorkflowEdge, type Outcome, type NodeKind } from '../../../core/models/automation-schema.model';
@Component({ selector: 'app-workflow-canvas', standalone: true, templateUrl: './workflow-canvas.html', host: { class: 'block h-full min-h-0 min-w-0' } })
export class WorkflowCanvas {
    readonly graph = input.required<WorkflowDefinition>();
    readonly selected = input('');
    readonly disabled = input(false);
    readonly visited = input<string[]>([]);
    readonly selectedChange = output<string>();
    readonly moved = output<{
        id: string;
        x: number;
        y: number;
    }>();
    readonly added = output<{
        kind: NodeKind;
        x: number;
        y: number;
    }>();
    readonly connected = output<{
        from: string;
        to: string;
        outcome: Outcome;
    }>();
    readonly disconnected = output<string>();
    readonly viewport = viewChild<ElementRef<HTMLElement>>('viewport');
    readonly zoom = signal(1);
    readonly pan = signal({ x: 0, y: 0 });
    readonly connecting = signal<{
        from: string;
        outcome: Outcome;
    } | null>(null);
    readonly dragging = signal<{
        id: string;
        x: number;
        y: number;
    } | null>(null);
    readonly labels = NODE_LABELS;
    readonly nodes = computed(() => this.graph().nodes.map(n => this.dragging()?.id === n.id ? { ...n, x: this.dragging()!.x, y: this.dragging()!.y } : n));
    private drag: {
        id: string;
        cx: number;
        cy: number;
        x: number;
        y: number;
        pointer: number;
    } | null = null;
    private panStart: {
        cx: number;
        cy: number;
        x: number;
        y: number;
        pointer: number;
    } | null = null;
    setZoom(z: number) { this.zoom.set(Math.max(.35, Math.min(1.8, z))); }
    fit() { const xs = this.nodes().map(n => n.x + 200), ys = this.nodes().map(n => n.y + 110); const el = this.viewport()?.nativeElement; this.pan.set({ x: 0, y: 0 }); this.setZoom(Math.min(1, ((el?.clientWidth ?? 650) - 24) / Math.max(1, ...xs), ((el?.clientHeight ?? 600) - 24) / Math.max(1, ...ys))); }
    outputs(n: WorkflowNode) { return outcomes(n.kind); }
    color(n: WorkflowNode) { return n.kind === 'trigger' || n.kind === 'end' ? 'border-l-emerald-500' : n.kind === 'approval' || n.kind === 'task' || n.kind === 'input' ? 'border-l-violet-500' : n.kind === 'condition' ? 'border-l-amber-500' : 'border-l-blue-500'; }
    portX(n: WorkflowNode, o: Outcome) { const outs = outcomes(n.kind); return n.x + 200 * (outs.indexOf(o) + 1) / (outs.length + 1); }
    path(e: WorkflowEdge) { const a = this.nodes().find(n => n.id === e.from), b = this.nodes().find(n => n.id === e.to); if (!a || !b)
        return ''; const x = this.portX(a, e.outcome), y = a.y + 92, tx = b.x + 100, ty = b.y, mid = (y + ty) / 2; return `M${x} ${y} C${x} ${mid},${tx} ${mid},${tx} ${ty}`; }
    edgeLabel(e: WorkflowEdge) { const a = this.nodes().find(n => n.id === e.from), b = this.nodes().find(n => n.id === e.to); return a && b ? { x: (this.portX(a, e.outcome) + b.x + 100) / 2, y: (a.y + 92 + b.y) / 2 - 7 } : { x: 0, y: 0 }; }
    startNode(e: PointerEvent, n: WorkflowNode) { if (e.button !== 0)
        return; e.stopPropagation(); this.selectedChange.emit(n.id); if (this.disabled())
        return; this.drag = { id: n.id, cx: e.clientX, cy: e.clientY, x: n.x, y: n.y, pointer: e.pointerId }; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); }
    moveNode(e: PointerEvent) { if (this.drag?.pointer !== e.pointerId)
        return; const d = this.drag; this.dragging.set({ id: d.id, x: Math.max(0, Math.min(5000, d.x + (e.clientX - d.cx) / this.zoom())), y: Math.max(0, Math.min(5000, d.y + (e.clientY - d.cy) / this.zoom())) }); }
    endNode(e: PointerEvent) { if (this.drag?.pointer !== e.pointerId)
        return; const d = this.dragging(); this.drag = null; this.dragging.set(null); if (d && e.type !== 'pointercancel')
        this.moved.emit(d); }
    startPan(e: PointerEvent) { if (e.button !== 0 || e.target !== e.currentTarget)
        return; const p = this.pan(); this.panStart = { cx: e.clientX, cy: e.clientY, x: p.x, y: p.y, pointer: e.pointerId }; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); }
    movePan(e: PointerEvent) { const p = this.panStart; if (p?.pointer === e.pointerId)
        this.pan.set({ x: p.x + e.clientX - p.cx, y: p.y + e.clientY - p.cy }); }
    endPan(e: PointerEvent) { if (this.panStart?.pointer === e.pointerId)
        this.panStart = null; }
    startConnect(n: WorkflowNode, o: Outcome) { if (this.disabled())
        return; this.connecting.set({ from: n.id, outcome: o }); }
    targetConnect(n: WorkflowNode) { const c = this.connecting(); if (!c || this.disabled())
        return; this.connected.emit({ ...c, to: n.id }); this.connecting.set(null); }
    drop(e: DragEvent, viewport: HTMLElement) { e.preventDefault(); if (this.disabled())
        return; const kind = e.dataTransfer?.getData('application/operate360-node') as NodeKind; if (!kind || !Object.hasOwn(NODE_LABELS, kind))
        return; const r = viewport.getBoundingClientRect(), p = this.pan(), z = this.zoom(); this.added.emit({ kind, x: Math.max(0, Math.min(5000, (e.clientX - r.left - p.x) / z - 100)), y: Math.max(0, Math.min(5000, (e.clientY - r.top - p.y) / z - 40)) }); }
}
