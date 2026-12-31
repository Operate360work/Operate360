import { Injectable, computed, inject, signal } from '@angular/core';
import { AuthService } from './auth.service';
import { EngineAccessService } from './engine-access.service';
import type { AutomationRecord, RuleDefinition, WorkflowDefinition } from '../models/automation-schema.model';
export type AutomationKind = 'rule' | 'workflow';
export type Definition = RuleDefinition | WorkflowDefinition;
// Browser-only authoring store. Never substitutes for a server authorization or transaction.
@Injectable({ providedIn: 'root' })
export class AutomationRepositoryService {
    private auth = inject(AuthService);
    private access = inject(EngineAccessService);
    private revision = signal(0);
    private key(kind: AutomationKind, permission: string): string {
        const s = this.auth.session();
        const engine = kind === 'rule' ? 'rule_engine' : 'workflow_designer';
        if (!s?.authenticated || s.scope !== 'partner' || !s.user?.id || s.organization?.status !== 'Active' || !this.access.hasPermission(engine, permission))
            throw new Error('Active client and engine ' + permission + ' permission required.');
        return 'operate360.automation.preview.v1:' + JSON.stringify([s.partnerId ?? 'legacy', s.user.id, s.organization.id, kind]);
    }
    list<T extends Definition>(kind: AutomationKind): AutomationRecord<T>[] { this.revision(); const raw = localStorage.getItem(this.key(kind, 'view')); if (!raw)
        return []; const rows = JSON.parse(raw); if (!Array.isArray(rows) || rows.some(r => !r?.draft?.id || !Array.isArray(r.versions)))
        throw new Error('Invalid local automation storage.'); return rows; }
    private write<T extends Definition>(kind: AutomationKind, rows: AutomationRecord<T>[], permission: string): void { localStorage.setItem(this.key(kind, permission), JSON.stringify(rows)); this.revision.update(n => n + 1); }
    save<T extends Definition>(kind: AutomationKind, draft: T, publish = false): AutomationRecord<T> { const rows = this.list<T>(kind), old = rows.find(r => r.draft.id === draft.id); if (old?.archived)
        throw new Error('Restore archived definition before editing.'); const permission = old ? 'edit' : 'create'; this.key(kind, permission); if (publish)
        this.key(kind, 'publish'); const versions = structuredClone(old?.versions ?? []); if (publish)
        versions.push({ version: (versions.at(-1)?.version ?? 0) + 1, publishedAt: new Date().toISOString(), schema: structuredClone(draft) }); const result = { draft: structuredClone(draft), versions, archived: false, updatedAt: new Date().toISOString() }; this.write(kind, [result, ...rows.filter(r => r.draft.id !== draft.id)], permission); return result; }
    archive<T extends Definition>(kind: AutomationKind, id: string, archived: boolean): void { const rows = this.list<T>(kind); if (!rows.some(r => r.draft.id === id))
        throw new Error('Definition missing.'); this.write(kind, rows.map(r => r.draft.id === id ? { ...r, archived, updatedAt: new Date().toISOString() } : r), 'edit'); }
    remove<T extends Definition>(kind: AutomationKind, id: string): void { const rows = this.list<T>(kind); this.write(kind, rows.filter(r => r.draft.id !== id), 'delete'); }
    // Reactive access is intentionally actor/client scoped. Local snapshots are not shared with colleagues.
    readonly rules = computed(() => { try {
        return this.list<RuleDefinition>('rule');
    }
    catch {
        return [];
    } });
    readonly workflows = computed(() => { try {
        return this.list<WorkflowDefinition>('workflow');
    }
    catch {
        return [];
    } });
}
