import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from './auth.service';
import { EngineBindingService } from './engine-binding.service';
import { DynamicFormEngineService } from './dynamic-form-engine.service';
import { newView, ViewPreviewRepository } from './view-preview-repository.service';
import { ApiService } from './api.service';
import { DataModel, ModelField, ModelSchema } from './data-models.service';

const fixtureField:ModelField={id:'name-id',key:'name',label:'Name',type:'text',storage:'jsonb',primaryKey:false,required:true,unique:false,indexed:false,system:false,deprecated:false};
const modelSchema:ModelSchema={name:'Work Items',key:'work_items',description:'',strategy:'hybrid',fields:[fixtureField],relationships:[]};
const DEMO_MODEL_ID='test-model';
const DEMO_MODEL:DataModel={...modelSchema,id:DEMO_MODEL_ID,archived:false,updatedAt:'2026-01-01',versions:[{version:1,publishedAt:'2026-01-01',schema:modelSchema}]};

describe('Operate360 model / form / view integration', () => {
  const makeSession=(id:string)=>({authenticated:true,scope:'partner',partnerId:'partner-test',user:{id:'user-test'},organization:{id,status:'Active'}});
  const session = signal(makeSession('client-a'));
  let requests:string[];
  let bindings: EngineBindingService;
  let formEngine: DynamicFormEngineService;
  let repository: ViewPreviewRepository;
  beforeEach(() => {
    session.set(makeSession('client-a'));requests=[];
    TestBed.configureTestingModule({providers:[ViewPreviewRepository,
      {provide:AuthService,useValue:{session}},
      {provide:ApiService,useValue:{get:async (url:string)=>{requests.push(url);return url.includes('/records/')?[{id:'r1',data:{name:'Ada'}}]:[];}}}
    ]});
    bindings = TestBed.inject(EngineBindingService);
    formEngine = TestBed.inject(DynamicFormEngineService);
    repository = TestBed.inject(ViewPreviewRepository);
  });
  it('generates a valid bound form and rejects an unmapped manual field', () => {
    const {schema,binding} = bindings.generate(formEngine.createEmptySchema('Work Items','work_items'),DEMO_MODEL.versions[0],DEMO_MODEL_ID);
    expect(formEngine.validateSchema(schema)).toEqual([]);
    expect(bindings.validate(schema,binding,[DEMO_MODEL])).toEqual([]);
    const extra = formEngine.createField('text','Temporary note'); schema.nodes.push(extra);
    expect(bindings.validate(schema,binding,[DEMO_MODEL]).length).toBeGreaterThan(0);
    binding.fields[extra.id] = null;
    expect(bindings.validate(schema,binding,[DEMO_MODEL])).toEqual([]);
  });
  it('loads and flattens database rows, then hides them when the session changes', async () => {
    const schema=newView(DEMO_MODEL,DEMO_MODEL.versions[0]);
    await repository.load();
    expect(requests[0]).toBe('/partner/views/');
    await repository.loadRows(schema,[fixtureField]);
    expect(requests[1]).toContain('/partner/data-models/test-model/records/');
    expect(repository.rows(DEMO_MODEL_ID)).toEqual([{id:'r1',name:'Ada'}]);
    session.set(makeSession('client-b'));
    expect(repository.rows(DEMO_MODEL_ID)).toEqual([]);
  });
  it('returns the configured custom validation message and clears it when valid', () => {
    const field = formEngine.createField('number','Age');
    expect(formEngine.validateFieldValue(field,16,{min:18},undefined,{}, {min:'Must be at least 18.'})?.['min']).toBe('Must be at least 18.');
    expect(formEngine.validateFieldValue(field,19,{min:18},undefined,{}, {min:'Must be at least 18.'})).toBeNull();
  });
});
