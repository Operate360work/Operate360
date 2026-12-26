import { Component, computed, inject, signal } from '@angular/core';
import { DatePipe, JsonPipe } from '@angular/common';
import { AdminPreviewService } from '../../../../../core/services/admin-preview.service';
import type { AuditEntry } from '../../../../../core/services/admin-preview.service';
@Component({selector:'app-audit-logs',imports:[DatePipe,JsonPipe],templateUrl:'./audit-logs.html'})
export class AuditLogs{
  readonly admin=inject(AdminPreviewService);
  readonly search=signal('');
  readonly module=signal('All');
  readonly selected=signal<AuditEntry|null>(null);
  readonly modules=computed(()=>[...new Set(this.admin.audit().map(e=>e.module))].sort());
  readonly filtered=computed(()=>this.admin.audit().filter(e=>(this.module()==='All'||e.module===this.module())&&[e.actor,e.module,e.action,e.resource].join(' ').toLowerCase().includes(this.search().trim().toLowerCase())));
  exportCsv(){
    const cell=(value:string)=>'"'+(/^[=+\-@\t\r\n]/.test(value)?"'"+value:value).replace(/"/g,'""')+'"';
    const rows=[['Timestamp','Actor','Module','Action','Resource'],...this.filtered().map(e=>[e.at,e.actor,e.module,e.action,e.resource])];
    const url=URL.createObjectURL(new Blob([rows.map(r=>r.map(cell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
    const anchor=document.createElement('a');anchor.href=url;anchor.download='admin-preview-audit.csv';anchor.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
}
