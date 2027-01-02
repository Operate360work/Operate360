import { Injectable, inject } from '@angular/core';
import { ApiService } from './api.service';
import { AuthService } from './auth.service';
import { DataModel, ModelField } from './data-models.service';
import { FormSchema, JsonObject, JsonValue, FieldOption } from '../models/dynamic-form-schema.model';
import { formFields, publishedVersion } from './engine-binding.service';
import { DynamicFormExternalData, DynamicFormScope } from './dynamic-form-engine.service';

// Registered source syntax: model:<model UUID>:<value field key>:<label field key>:<target form key>=<source key>,...
// Use a text/UUID/integer value field (select controls store strings), normally the master primary key.
@Injectable({providedIn:'root'})
export class LiveFormDataService {
  private api=inject(ApiService);
  private auth=inject(AuthService);
  async load(schema:FormSchema,models:DataModel[]):Promise<DynamicFormExternalData> {
    const session=this.auth.session();
    const fields=[...formFields(schema.nodes),...Object.values(schema.groupTemplates).flatMap(t=>formFields(t.nodes))];
    const configs=new Map<string,{model:DataModel;value:ModelField;label:ModelField;mapping:[string,string][]}>();
    for(const field of fields) {
      if(field.type!=='select' && field.type!=='radio' && field.type!=='multiSelect') continue;
      const source=field.config.source;
      if(source.kind!=='registered'||!source.sourceId.startsWith('model:')) continue;
      if(configs.has(source.sourceId)) continue;
      const parts=source.sourceId.split(':');
      if(parts.length<4||parts.length>5) throw new Error('Invalid model source. Use model:UUID:value_key:label_key[:target=source].');
      const [,id,valueKey,labelKey,rawMapping]=parts;
      const model=models.find(m=>m.id===id),version=publishedVersion(model);
      if(!model||!version) throw new Error('Dropdown source model is unavailable.');
      const available=version.schema.fields.filter(f=>!f.system&&!f.deprecated);
      const value=available.find(f=>f.key===valueKey),label=available.find(f=>f.key===labelKey);
      if(!value||!label||!['text','uuid','integer'].includes(value.type)||!(value.unique||value.primaryKey)) throw new Error('Dropdown value must be a unique text/UUID/integer model field; label must exist.');
      const mapping:[string,string][]=(rawMapping?rawMapping.split(','):[]).map(pair=>{
        const [target,from,...extra]=pair.split('=');
        if(!target||!from||extra.length||!available.some(f=>f.key===from)) throw new Error('Invalid dropdown autofill mapping.');
        return [target,from];
      });
      configs.set(source.sourceId,{model,value,label,mapping});
    }
    const loaded=new Map<string,JsonObject[]>();
    for(const {model} of configs.values()) {
      if(loaded.has(model.id)) continue;
      const all:JsonObject[]=[];
      const v=publishedVersion(model)!;
      for(let offset=0;offset<=10000;offset+=200){
        const batch=await this.api.get<JsonObject[]>(`/partner/data-models/${model.id}/records/?limit=${offset===10000?1:200}&offset=${offset}`,15000);
        if(this.auth.session()!==session) throw new Error('Client context changed. Reopen the form.');
        if(offset===10000 && batch.length) throw new Error('Master dropdown exceeds 10,000 rows.');
        for(const raw of batch){
          const row:JsonObject={}; const json=raw['data'];
          for(const field of v.schema.fields) row[field.key]=(field.storage==='jsonb' && json && typeof json==='object' && !Array.isArray(json) ? json[field.key] : raw[field.key])??null;
          all.push(row);
        }
        if(batch.length<200) break;
      }
      loaded.set(model.id,all);
    }
    const options=new Map<string,FieldOption[]>();
    for(const [id,c] of configs) options.set(id,loaded.get(c.model.id)!.filter(r=>r[c.value.key]!==null).map(r=>({value:String(r[c.value.key]),label:String(r[c.label.key]??r[c.value.key])})).sort((a,b)=>a.label.localeCompare(b.label)));
    const seen=new WeakMap<object,Map<string,JsonValue>>();
    return {
      resolveOptions:source=>options.get(source.sourceId),
      applyAutofill:(scope:DynamicFormScope)=>{
        let previous=seen.get(scope); if(!previous){previous=new Map();seen.set(scope,previous);}
        for(const node of scope.nodes.values()) {
          if(node.kind!=='field'||(node.definition.type!=='select'&&node.definition.type!=='radio')) continue;
          const source=node.definition.config.source;
          if(source.kind!=='registered') continue;
          const c=configs.get(source.sourceId); if(!c||!c.mapping.length) continue;
          const selected=node.control.value as JsonValue;
          if(previous.has(node.definition.id)&&previous.get(node.definition.id)===selected) continue;
          const initial=!previous.has(node.definition.id); previous.set(node.definition.id,selected);
          const row=loaded.get(c.model.id)!.find(r=>r[c.value.key]!==null&&String(r[c.value.key])===selected);
          for(const [target,from] of c.mapping) {
            const field=[...scope.nodes.values()].find(n=>n.kind==='field'&&n.definition.key===target);
            if(!field||field.kind!=='field'||field===node||field.definition.type==='calculated') continue;
            // Keep historical values on an existing order; refill only on new selection.
            if(initial && field.control.value!==null && field.control.value!==undefined && field.control.value!=='') continue;
            const v=row?.[from]??null; const type=field.definition.type;
            let value:JsonValue=v;
            if(['number','percentage','slider','rating'].includes(type)) value=v===null?null:Number(v);
            else if(['text','textarea','email','phone','url'].includes(type)) value=v===null?'':String(v);
            else if(type==='currency') value=v===null?null:String(v);
            if(typeof value==='number'&&!Number.isFinite(value)) throw new Error('Invalid numeric autofill value.');
            field.control.setValue(value,{emitEvent:false});
          }
        }
      }
    };
  }
}
