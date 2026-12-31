import { Component, computed, input, output, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { FUNCTIONS, literal, type Expression, type FieldInfo, type FunctionName } from '../../../core/models/automation-schema.model';
@Component({ selector: 'app-expression-builder', standalone: true, imports: [NgTemplateOutlet], templateUrl: './expression-builder.html', host: { class: 'block min-w-0' } })
export class ExpressionBuilder {
    readonly value = input.required<Expression>();
    readonly fields = input<FieldInfo[]>([]);
    readonly sources = input<Record<string, FieldInfo[]>>({});
    readonly disabled = input(false);
    readonly changed = output<Expression>();
    readonly error = signal('');
    readonly functions = FUNCTIONS;
    readonly choices = computed(() => [{ id: 'current', label: 'Current record', fields: this.fields() }, { id: 'previous', label: 'Previous record', fields: this.fields() }, ...Object.entries(this.sources()).map(([id, fields]) => ({ id, label: id, fields }))]);
    fieldsFor(source: string) { return this.choices().find(c => c.id === source)?.fields ?? []; }
    display(e: Expression): string { return e.kind === 'literal' ? JSON.stringify(e.value) : e.kind === 'field' ? `${e.source}.${this.fieldsFor(e.source).find(f => f.id === e.fieldId)?.label ?? 'Missing field'}` : `${e.fn}(${e.args.map(a => this.display(a)).join(', ')})`; }
    private edit(path: number[], fn: (e: Expression) => Expression) { if (this.disabled())
        return; const rec = (e: Expression, i: number): Expression => i === path.length ? fn(e) : e.kind === 'call' ? { ...e, args: e.args.map((a, k) => k === path[i] ? rec(a, i + 1) : a) } : e; this.changed.emit(rec(this.value(), 0)); this.error.set(''); }
    private defaults(fn: FunctionName): Expression[] { const one = ['ABS', 'NOT', 'EMPTY', 'TRIM', 'UPPER', 'LOWER', 'LENGTH', 'SUM', 'COUNT', 'AVG', 'MIN', 'MAX', 'COALESCE', 'CONCAT']; return Array.from({ length: fn === 'IF' ? 3 : one.includes(fn) ? 1 : 2 }, () => literal(null)); }
    kind(path: number[], kind: string) { this.edit(path, () => kind === 'field' ? { kind: 'field', source: 'current', fieldId: this.fields()[0]?.id ?? '' } : kind === 'call' && path.length < 10 ? { kind: 'call', fn: 'EQ', args: this.defaults('EQ') } : literal(null)); }
    setLiteral(path: number[], raw: string) { try {
        const v = JSON.parse(raw);
        this.edit(path, () => literal(v));
    }
    catch {
        this.error.set('Enter a valid JSON value. Text requires quotes.');
    } }
    setSource(path: number[], source: string) { this.edit(path, () => ({ kind: 'field', source, fieldId: this.fieldsFor(source)[0]?.id ?? '' })); }
    setField(path: number[], fieldId: string) { this.edit(path, e => e.kind === 'field' ? { ...e, fieldId } : e); }
    setFunction(path: number[], raw: string) { const fn = FUNCTIONS.find(f => f === raw); if (fn)
        this.edit(path, () => ({ kind: 'call', fn, args: this.defaults(fn) })); }
    variable(fn: string) { return ['AND', 'OR', 'COALESCE', 'CONCAT'].includes(fn); }
    add(path: number[]) { this.edit(path, e => e.kind === 'call' && e.args.length < 20 ? { ...e, args: [...e.args, literal(null)] } : e); }
    remove(path: number[], i: number) { this.edit(path, e => e.kind === 'call' && e.args.length > (['AND', 'OR'].includes(e.fn) ? 2 : 1) ? { ...e, args: e.args.filter((_, k) => k !== i) } : e); }
}
