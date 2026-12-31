import { JsonObject } from './dynamic-form-schema.model';
export type ViewType = 'table' | 'kanban' | 'calendar';
export type ViewAction = 'create' | 'edit' | 'details';
export interface ViewColumn {
  fieldId: string; label: string; width: number; align: 'left'|'center'|'right'; format: 'plain'|'currency'|'date'|'badge'; searchable: boolean; sortable: boolean; filterable: boolean;
}
export interface ViewSchema {
  schemaVersion: 1; id: string; name: string; description: string; modelId: string; modelVersion: number; type: ViewType;
  columns: ViewColumn[];
  settings: { search:boolean; sort:boolean; filter:boolean; pagination:boolean; pageSize:number; density:'compact'|'comfortable'; stripe:boolean; csv:boolean; delete:boolean; };
  actions: Record<ViewAction, string>;
  kanban: {groupFieldId:string; titleFieldId:string; cardFieldIds:string[]; groups:string[]; movable:boolean};
  calendar: {dateFieldId:string; titleFieldId:string; colorFieldId:string};
  conditional: {fieldId:string; equals:string; color:'amber'|'green'|'red'|'blue'};
}
export interface ViewDefinition { draft: ViewSchema; published: ViewSchema|null; version:number; archived:boolean; updatedAt:string; }
export type PreviewRecord = JsonObject & {_record_id?:string};

export interface ViewVersionRecord { version:number; schema:ViewSchema; publishedAt:string; publishedBy:string; }
