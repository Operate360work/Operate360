import { Injectable, computed, inject, signal } from '@angular/core';
import { AuthService } from './auth.service';
import { EngineAccessService } from './engine-access.service';
import { ApiService } from './api.service';
import type { AutomationRecord, RuleDefinition, WorkflowDefinition } from '../models/automation-schema.model';
export type AutomationKind = 'rule' | 'workflow';
export type Definition = RuleDefinition | WorkflowDefinition;
type Session = ReturnType<AuthService['session']>;
type Rows = AutomationRecord<Definition>[];
type Cache = { session: Session; rows: Rows; loadedAt: number };

@Injectable({ providedIn: 'root' })
export class AutomationRepositoryService {
    private readonly auth = inject(AuthService);
    private readonly access = inject(EngineAccessService);
    private readonly api = inject(ApiService);
    private readonly state = signal<Partial<Record<AutomationKind, Cache>>>({});
    private readonly pending = new Map<AutomationKind, {session: Session; promise: Promise<void>}>();
    private readonly writes = new Set<AutomationKind>();
    private readonly revisions: Record<AutomationKind, number> = { rule: 0, workflow: 0 };
    private engine(kind: AutomationKind) { return kind === 'rule' ? 'rule_engine' : 'workflow_designer'; }
    private base(kind: AutomationKind) { return kind === 'rule' ? '/partner/rules/' : '/partner/workflows/'; }
    private check(kind: AutomationKind, permission = 'view', session = this.auth.session()): Session {
        if (!session?.authenticated || this.auth.session() !== session || session.scope !== 'partner' || session.organization?.status !== 'Active' || !this.access.hasPermission(this.engine(kind), 'view') || !this.access.hasPermission(this.engine(kind), permission))
            throw new Error('Active client and engine ' + permission + ' permission required.');
        return session;
    }
    private rows<T extends Definition>(kind: AutomationKind): AutomationRecord<T>[] {
        const cached = this.state()[kind];
        return cached && cached.session === this.auth.session() && this.access.hasPermission(this.engine(kind), 'view') ? cached.rows as AutomationRecord<T>[] : [];
    }
    readonly rules = computed(() => this.rows<RuleDefinition>('rule'));
    readonly workflows = computed(() => this.rows<WorkflowDefinition>('workflow'));
    private replace(kind: AutomationKind, session: Session, rows: Rows, loadedAt = this.state()[kind]?.loadedAt ?? 0) {
        this.state.update(state => ({...state, [kind]: {session, rows, loadedAt}}));
    }
    private error(error: unknown) {
        return error instanceof Error && !('status' in error) ? error : new Error(this.api.getErrorMessage(error, 'Automation operation failed.'));
    }
    async load(kind: AutomationKind, force = false): Promise<void> {
        const session = this.check(kind);
        const pending = this.pending.get(kind);
        if (pending?.session === session) return pending.promise;
        if (this.writes.has(kind)) return;
        const cached = this.state()[kind];
        if (!force && cached?.session === session && Date.now() - cached.loadedAt < 60000) return;
        const rev = this.revisions[kind];
        const promise = this.api.get<Rows>(this.base(kind), 15000).then(rows => {
            this.check(kind, 'view', session);
            if (rev === this.revisions[kind]) this.replace(kind, session, rows, Date.now());
        }).catch(e => { throw this.error(e); }).finally(() => {
            if (this.pending.get(kind)?.promise === promise) this.pending.delete(kind);
        });
        this.pending.set(kind, {session, promise});
        return promise;
    }
    private async mutate<T>(kind: AutomationKind, permission: string, fn: (session: Session) => Promise<T>): Promise<T> {
        const session = this.check(kind, permission);
        if (this.writes.has(kind)) throw new Error('Another operation is in progress.');
        if (this.state()[kind]?.session !== session) throw new Error('Load the library before editing.');
        this.writes.add(kind); this.revisions[kind]++;
        try { return await fn(session); }
        catch (e) { throw this.error(e); }
        finally { this.writes.delete(kind); }
    }
    private accept<T extends Definition>(kind: AutomationKind, session: Session, result: AutomationRecord<T>) {
        this.check(kind, 'view', session);
        this.replace(kind, session, [result, ...this.rows(kind).filter(r => r.draft.id !== result.draft.id)]);
        return result;
    }
    async save<T extends Definition>(kind: AutomationKind, draft: T, publish = false): Promise<AutomationRecord<T>> {
        const old = this.rows<T>(kind).find(r => r.draft.id === draft.id);
        return this.mutate(kind, old ? 'edit' : 'create', async session => {
            if (publish) this.check(kind, 'publish', session);
            if (old?.archived) throw new Error('Restore archived definition before editing.');
            const schema = structuredClone(draft);
            const result = old ? await this.api.patch<AutomationRecord<T>>(`${this.base(kind)}${draft.id}/`, {schema, publish, updatedAt: old.updatedAt}) : await this.api.post<AutomationRecord<T>>(this.base(kind), {schema, publish});
            return this.accept(kind, session, result);
        });
    }
    async archive(kind: AutomationKind, id: string, archived: boolean) {
        const action = archived ? 'archive' : 'restore';
        return this.mutate(kind, action, async session => this.accept(kind, session, await this.api.post<AutomationRecord<Definition>>(`${this.base(kind)}${id}/${action}/`, {})));
    }
    async remove(kind: AutomationKind, id: string) {
        return this.mutate(kind, 'delete', async session => {
            await this.api.delete(`${this.base(kind)}${id}/`);
            this.check(kind, 'view', session);
            this.replace(kind, session, this.rows(kind).filter(r => r.draft.id !== id));
        });
    }
}
