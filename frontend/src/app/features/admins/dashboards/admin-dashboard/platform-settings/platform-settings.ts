import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AdminPreviewService } from '../../../../../core/services/admin-preview.service';
import type { PlatformConfig } from '../../../../../core/services/admin-preview.service';
@Component({selector:'app-platform-settings',imports:[FormsModule],templateUrl:'./platform-settings.html'})
export class PlatformSettings{
  readonly admin=inject(AdminPreviewService);
  readonly tab=signal<'engines'|'general'>('engines');
  readonly feedback=signal('');
  readonly error=signal('');
  draft:PlatformConfig={...this.admin.config()};
  toggle(code:string,available:boolean){this.error.set('');this.feedback.set('');try{this.admin.setEngineAvailability(code,available);this.feedback.set('Engine availability updated in preview.');}catch(e){this.error.set(e instanceof Error?e.message:'Unable to update engine.');}}
  save(){this.error.set('');this.feedback.set('');try{this.admin.saveConfig(this.draft);this.feedback.set('Platform settings saved in preview.');}catch(e){this.error.set(e instanceof Error?e.message:'Unable to save settings.');}}
  reset(){this.draft={...this.admin.config()};this.error.set('');this.feedback.set('');}
}
