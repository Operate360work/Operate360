import { Component, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { EngineAccessService } from '../../../../core/services/engine-access.service';
import { FormRepositoryService, FormRecord } from '../../../../core/services/form-repository.service';
@Component({selector:'app-form-builder-dashboard',imports:[RouterLink,DatePipe],templateUrl:'./form-builder-dashboard.html'})
export class FormBuilderDashboard {
 private access=inject(EngineAccessService); private repo=inject(FormRepositoryService);
 readonly forms=signal<FormRecord[]>([]); readonly permissions=signal<string[]>([]); readonly error=signal(''); readonly busy=signal(false);
 readonly search=signal(''); readonly status=signal('all'); readonly selected=signal<FormRecord|null>(null); readonly action=signal('');
 readonly published=computed(()=>this.forms().filter(f=>f.status==='published').length);
 readonly filtered=computed(()=>this.forms().filter(f=>(this.status()==='all'||f.status===this.status())&&`${f.schema.metadata.name} ${f.schema.metadata.code}`.toLowerCase().includes(this.search().toLowerCase())));
 async ngOnInit(){await this.load();}
 async load(){this.busy.set(true);this.error.set('');try{this.permissions.set((await this.access.mine())['form_builder']||[]);this.forms.set(await this.repo.list());}catch{this.error.set('Unable to load forms.');}finally{this.busy.set(false);}}
 open(f:FormRecord,action:string){this.selected.set(f);this.action.set(action);}
 async confirm(){const f=this.selected();if(!f||this.busy())return;this.busy.set(true);try{if(this.action()==='delete')await this.repo.remove(f.id);else if(this.action()==='publish')await this.repo.publish(f.id);this.selected.set(null);await this.load();}catch{this.error.set('Operation failed. Check your permissions.');}finally{this.busy.set(false);}}
}
