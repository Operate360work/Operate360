import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from './auth.service';
import { EngineBindingService } from './engine-binding.service';
import { DynamicFormEngineService } from './dynamic-form-engine.service';
import { DEMO_MODEL, DEMO_MODEL_ID, ViewPreviewRepository } from './view-preview-repository.service';

describe('Operate360 model / form / view integration', () => {
  const client = signal('client-a');
  let bindings: EngineBindingService;
  let formEngine: DynamicFormEngineService;
  let repository: ViewPreviewRepository;
  beforeEach(() => {
    client.set('client-a');
    TestBed.configureTestingModule({providers: [{provide: AuthService, useValue: {session: () => ({authenticated:true,scope:'partner',partnerId:'partner-test',user:{id:'user-test'},organization:{id:client(),status:'Active'}})}}]});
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
  it('shares two dummy records across view types, without sharing clients', () => {
    repository.ensureDemo(); repository.ensureDemo();
    expect(repository.views().length).toBe(3);
    expect(repository.rows(DEMO_MODEL_ID).length).toBe(2);
    const row = repository.rows(DEMO_MODEL_ID)[0];
    repository.upsert(DEMO_MODEL_ID,{...row,status:'Done'});
    expect(repository.rows(DEMO_MODEL_ID)[0].status).toBe('Done');
    client.set('client-b');
    expect(repository.rows(DEMO_MODEL_ID).length).toBe(0);
    repository.ensureDemo();
    expect(repository.rows(DEMO_MODEL_ID).length).toBe(2);
    client.set('client-a');
    expect(repository.rows(DEMO_MODEL_ID)[0].status).toBe('Done');
  });
  it('returns the configured custom validation message and clears it when valid', () => {
    const field = formEngine.createField('number','Age');
    expect(formEngine.validateFieldValue(field,16,{min:18},undefined,{}, {min:'Must be at least 18.'})?.['min']).toBe('Must be at least 18.');
    expect(formEngine.validateFieldValue(field,19,{min:18},undefined,{}, {min:'Must be at least 18.'})).toBeNull();
  });
});
