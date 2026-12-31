import { assertJson } from './expression-engine.service';
import type { AutomationRecord } from '../models/automation-schema.model';
import type { Definition } from './automation-repository.service';
export function lifecycle<T extends Definition>(r: AutomationRecord<T>): string { return r.archived ? 'Archived' : !r.versions.length ? 'Draft' : JSON.stringify(r.draft) === JSON.stringify(r.versions.at(-1)?.schema) ? 'Published' : 'Published with changes'; }
export function downloadJson(name: string, data: unknown): void { const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })); const a = document.createElement('a'); a.href = url; a.download = name.replace(/[^a-zA-Z0-9_-]/g, '_') + '.json'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
export async function readJson(event: Event): Promise<unknown> { const input = event.target as HTMLInputElement; const file = input.files?.[0]; input.value = ''; if (!file)
    throw new Error('No file selected.'); if (file.size > 1024 * 1024)
    throw new Error('JSON import exceeds 1 MB.'); const result: unknown = JSON.parse(await file.text()); assertJson(result); return result; }
