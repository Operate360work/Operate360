import type { FieldType, FormNode, FormSchema } from '../../../../core/models/dynamic-form-schema.model';
import type { FormBinding } from '../../../../core/services/engine-binding.service';
import type { CanvasContainerRef } from '../../../../shared/reusable-components/form-canvas/form-canvas';

export interface QuickField {
  label: string;
  type: FieldType;
  required: boolean;
  options: string[];
}

// Calculated controls require an explicit formula; add them from the palette.
export const QUICK_FIELD_TYPES = [
  'text', 'textarea', 'email', 'phone', 'url', 'number', 'currency',
  'percentage', 'date', 'time', 'datetime', 'dateRange', 'select',
  'multiSelect', 'radio', 'checkbox', 'toggle', 'file', 'image',
  'signature', 'rating', 'slider', 'hidden'
] as const satisfies readonly FieldType[];

export const QUICK_PRESETS = [
  { name: 'Customer', fields: 'Customer Name | text | required\nContact Person | text\nEmail | email\nPhone | phone\nAddress | textarea\nGSTIN | text\nCustomer Type | select | required | Retail, Wholesale, Distributor' },
  { name: 'Supplier', fields: 'Supplier Name | text | required\nContact Person | text\nEmail | email\nPhone | phone\nGSTIN | text\nPayment Terms | select | optional | Advance, Net 15, Net 30, Net 60\nAddress | textarea' },
  { name: 'Product', fields: 'Product Name | text | required\nSKU | text | required\nCategory | text\nUnit | select | required | Piece, Box, Kg, Roll\nSelling Price | currency | required\nReorder Level | number\nActive | toggle' },
  { name: 'Purchase order header', fields: 'PO Number | text | required\nOrder Date | date | required\nSupplier | text | required\nExpected Delivery | date\nWarehouse | text\nRemarks | textarea' }
] as const;

export function parseQuickFields(input: string): { fields: QuickField[]; errors: string[] } {
  const lines = input.split(/\r?\n/).map((text, index) => ({ text: text.trim(), line: index + 1 })).filter(x => x.text);
  if (lines.length > 50) return { fields: [], errors: ['Add a maximum of 50 fields at a time.'] };
  const fields: QuickField[] = [], errors: string[] = [];
  for (const {text, line} of lines) {
    const parts = text.split('|').map(p => p.trim());
    const [label, requestedType = 'text', required = 'optional', choices = ''] = parts;
    const type = QUICK_FIELD_TYPES.find(t => t.toLowerCase() === (requestedType || 'text').toLowerCase());
    const flag = (required || 'optional').toLowerCase();
    const options = choices.split(',').map(s => s.trim()).filter(Boolean);
    const selection = type === 'select' || type === 'multiSelect' || type === 'radio';
    let error = '';
    if (parts.length > 4) error = 'Use Label | type | required/optional | choices.';
    else if (!label || label.length > 120) error = 'Enter a label of 1–120 characters.';
    else if (!type) error = 'Unknown field type (use the listed types).';
    else if (flag !== 'required' && flag !== 'optional') error = 'Use required or optional in the third column.';
    else if (selection && !options.length) error = 'Selection fields need at least one comma-separated choice.';
    else if (!selection && choices) error = 'Choices are only allowed for select, multiSelect or radio.';
    else if (options.length > 100 || options.some(o => o.length > 120)) error = 'Use up to 100 choices, each at most 120 characters.';
    else if (new Set(options.map(s => s.toLowerCase())).size !== options.length) error = 'Remove duplicate choices.';
    if (error) { errors.push('Line ' + line + ': ' + error); continue; }
    fields.push({ label, type: type!, required: flag === 'required', options });
  }
  return { fields, errors };
}

export function preferredFieldKey(label: string): string {
  return label.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 100) || 'field';
}

export interface OutlineEntry {
  id: string;
  label: string;
  key: string;
  type: string;
  path: CanvasContainerRef[];
  location: string;
}

export function buildOutline(schema: FormSchema): OutlineEntry[] {
  const result: OutlineEntry[] = [];
  const visitedTemplates = new Set<string>();
  const visit = (nodes: FormNode[], path: CanvasContainerRef[], labels: string[]) => {
    for (const node of nodes) {
      result.push({ id: node.id, label: node.label, key: node.kind === 'layout' ? '' : node.key,
        type: node.kind === 'group' ? 'Repeating group' : node.type, path, location: labels.join(' / ') });
      if (node.kind === 'layout' && (node.type === 'section' || node.type === 'columns')) {
        visit(node.children ?? [], [...path, {kind:'layout', nodeId:node.id}], [...labels, node.label]);
      } else if (node.kind === 'group' && !visitedTemplates.has(node.templateId)) {
        // A shared template appears once, at its first reachable group.
        visitedTemplates.add(node.templateId);
        const template = schema.groupTemplates[node.templateId];
        if (template) visit(template.nodes, [...path, {kind:'template', templateId:node.templateId}], [...labels, node.label]);
      }
    }
  };
  visit(schema.nodes, [{kind:'root'}], ['Form']);
  return result;
}

// Reject malformed imported mapping objects before any builder code uses them.
// Model IDs and model versions are still verified against the active client by the API.
export function isFormBinding(value: unknown): value is FormBinding {
  const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
  const mapping = (v: unknown) => object(v) && Object.values(v).every(x => x === null || typeof x === 'string');
  const base = (v: Record<string, unknown>) => typeof v['modelId'] === 'string' && !!v['modelId']
    && typeof v['modelVersion'] === 'number' && Number.isInteger(v['modelVersion']) && v['modelVersion'] > 0
    && mapping(v['fields']);
  if (!object(value) || !base(value)) return false;
  if (Object.keys(value).some(k => !['modelId','modelVersion','fields','details'].includes(k))) return false;
  const details = value['details'];
  return details === undefined || (object(details) && Object.values(details).every(d =>
    object(d) && base(d) && typeof d['relationshipId'] === 'string' &&
    Object.keys(d).every(k => ['modelId','modelVersion','relationshipId','fields'].includes(k))));
}
