import { buildOutline, isFormBinding, parseQuickFields, preferredFieldKey, QUICK_PRESETS } from './builder-authoring';
import type { FormSchema } from '../../../../core/models/dynamic-form-schema.model';

describe('Form builder authoring helpers', () => {
  it('parses basic fields, case-insensitive types, required and selection choices', () => {
    const result = parseQuickFields('Name\nEmail | EMAIL | required\nStatus | select | optional | Active, Inactive\nTags | multiSelect | required | A, B');
    expect(result.errors).toEqual([]);
    expect(result.fields.map(f => [f.label, f.type, f.required])).toEqual([
      ['Name', 'text', false], ['Email', 'email', true], ['Status', 'select', false], ['Tags', 'multiSelect', true]
    ]);
    expect(result.fields[2].options).toEqual(['Active', 'Inactive']);
  });

  it('reports invalid lines and rejects oversized field batches', () => {
    const result = parseQuickFields('Name\nBad | unknown\nStatus | select\nTag | radio | required | A, a\nAmount | number | maybe');
    expect(result.fields.length).toBe(1);
    expect(result.errors.length).toBe(4);
    expect(parseQuickFields(Array(51).fill('Name').join('\n')).errors.length).toBe(1);
  });

  it('generates readable preferred data keys and all presets parse', () => {
    expect(preferredFieldKey('Customer Name / GSTIN')).toBe('customer_name_gstin');
    expect(preferredFieldKey('Número')).toBe('numero');
    expect(preferredFieldKey('!!!')).toBe('field');
    for (const preset of QUICK_PRESETS) expect(parseQuickFields(preset.fields).errors).toEqual([]);
  });

  it('finds nested layout and shared template fields only once with a usable navigation path', () => {
    const schema: FormSchema = {
      schemaVersion:1, metadata:{name:'Order',code:'order'},
      settings:{columns:1,submitLabel:'Save',hiddenValuePolicy:'exclude'},
      rules:[],
      nodes:[
        {kind:'layout',type:'section',label:'Header',id:'section1',children:[
          {kind:'field',type:'text',id:'supplier',key:'supplier',label:'Supplier',config:{}}
        ]},
        {kind:'group',id:'g1',key:'items',label:'Items',templateId:'t1',generation:{kind:'manual',minInstances:0,maxInstances:10,initialInstances:1,allowAdd:true,allowRemove:true}},
        {kind:'group',id:'g2',key:'extra_items',label:'Extra',templateId:'t1',generation:{kind:'manual',minInstances:0,maxInstances:10,initialInstances:1,allowAdd:true,allowRemove:true}}
      ],
      groupTemplates:{t1:{id:'t1',name:'Item',rules:[],nodes:[
        {kind:'field',type:'number',id:'qty',key:'qty',label:'Quantity',config:{}}
      ]}}
    };
    const entries = buildOutline(schema);
    expect(entries.length).toBe(5);
    expect(entries.find(e=>e.id==='supplier')?.path).toEqual([{kind:'root'},{kind:'layout',nodeId:'section1'}]);
    expect(entries.find(e=>e.id==='qty')?.path).toEqual([{kind:'root'},{kind:'template',templateId:'t1'}]);
    expect(entries.filter(e=>e.id==='qty').length).toBe(1);
  });

  it('rejects malformed imported bindings while allowing valid partial draft bindings', () => {
    const valid = {modelId:'model', modelVersion:1, fields:{f:'x',temp:null},
      details:{g:{modelId:'child',modelVersion:2,relationshipId:'rel',fields:{q:null}}}};
    expect(isFormBinding(valid)).toBe(true);
    expect(isFormBinding({...valid, modelVersion:0})).toBe(false);
    expect(isFormBinding({...valid, fields:{f:2}})).toBe(false);
    expect(isFormBinding({...valid, details:[]})).toBe(false);
    expect(isFormBinding({...valid, details:{g:{fields:{}}}})).toBe(false);
  });
});
