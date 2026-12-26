import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { Router } from '@angular/router';
import { SideNavigationBar } from '../../../../shared/reusable-components/side-navigation-bar/side-navigation-bar';
import type { NavigationItem, SidebarProfile } from '../../../../shared/reusable-components/side-navigation-bar/side-navigation-bar';
import { AuthService } from '../../../../core/services/auth.service';
import { ApiService } from '../../../../core/services/api.service';
import { PlatformUserService } from '../../../../core/services/platform-user.service';
import { PartnerService } from '../../../../core/services/partner.service';
import { AdminPreviewService } from '../../../../core/services/admin-preview.service';
import { PartnerManagement } from './partner-management/partner-management';
import { PlatformUserManagement } from './platform-user-management/platform-user-management';
import { RoleManagement } from './role-management/role-management';
import { SubscriptionManagement } from './subscription-management/subscription-management';
import { PlatformSettings } from './platform-settings/platform-settings';
import { AuditLogs } from './audit-logs/audit-logs';

@Component({
  selector:'app-admin-dashboard',
  imports:[SideNavigationBar,DatePipe,PartnerManagement,PlatformUserManagement,RoleManagement,SubscriptionManagement,PlatformSettings,AuditLogs],
  templateUrl:'./admin-dashboard.html'
})
export class AdminDashboard implements OnInit{
  private readonly auth=inject(AuthService);
  private readonly api=inject(ApiService);
  private readonly router=inject(Router);
  readonly partnerService=inject(PartnerService);
  readonly platformUsers=inject(PlatformUserService);
  readonly admin=inject(AdminPreviewService);
  readonly sidebarCollapsed=signal(false);
  readonly mobileSidebarOpen=signal(false);
  readonly activeMenu=signal('dashboard');
  readonly ready=signal(false);
  readonly loading=signal(true);
  readonly dashboardError=signal('');
  readonly sidebarProfile=signal<SidebarProfile>({name:'Administrator',role:'Platform Administrator',initials:'AD'});

  readonly menuItems:NavigationItem[]=[
    {id:'dashboard',label:'Dashboard',icon:'dashboard',route:'/admin/dashboard'},
    {id:'partners',label:'Partner Management',icon:'building',route:'/admin/dashboard'},
    {id:'platform-users',label:'Platform Users',icon:'users',route:'/admin/dashboard'},
    {id:'roles',label:'Roles & Permissions',icon:'settings',route:'/admin/dashboard'},
    {id:'subscriptions',label:'Subscriptions',icon:'credit-card',route:'/admin/dashboard'},
    {id:'platform-settings',label:'Platform Settings',icon:'settings',route:'/admin/dashboard'},
    {id:'audit-logs',label:'Audit Logs',icon:'clipboard',route:'/admin/dashboard'}
  ];

  readonly title=computed(()=>this.menuItems.find(m=>m.id===this.activeMenu())?.label??'Dashboard');
  readonly partners=computed(()=>this.partnerService.allPartners().filter(p=>p.status!=='Archived'));
  readonly stats=computed(()=>[
    {label:'Registered partners',value:this.partners().length,color:'text-blue-600',menu:'partners'},
    {label:'Active partners',value:this.partners().filter(p=>p.status==='Active').length,color:'text-green-600',menu:'partners'},
    {label:'Pending partners',value:this.partners().filter(p=>p.status==='Pending').length,color:'text-amber-600',menu:'partners'},
    {label:'Suspended partners',value:this.partners().filter(p=>p.status==='Suspended').length,color:'text-red-600',menu:'partners'},
    {label:'Platform users',value:this.platformUsers.users().length,color:'text-indigo-600',menu:'platform-users'},
    {label:'Available engines',value:this.admin.availableEngines(),color:'text-blue-600',menu:'platform-settings'}
  ]);
  readonly internalCount=computed(()=>this.partners().filter(p=>p.type==='Internal').length);
  readonly externalCount=computed(()=>this.partners().filter(p=>p.type==='External').length);
  readonly recent=computed(()=>this.admin.audit().slice(0,5));

  async ngOnInit():Promise<void>{
    try{
      const session=await this.auth.getSession();
      if(!session.authenticated||!session.user){await this.router.navigate(['/admin/login']);return;}
      const name=session.user.fullName;
      this.sidebarProfile.set({name,role:'Platform Administrator',initials:name.split(/\s+/).filter(Boolean).slice(0,2).map(s=>s.charAt(0)).join('').toUpperCase()});
      this.admin.setActor(name);
      this.ready.set(true);
      const results=await Promise.allSettled([this.partnerService.load(),this.platformUsers.load()]);
      if(results.some(r=>r.status==='rejected'))this.dashboardError.set('Unable to load some management records. Retry from the dashboard.');
    }catch(e){this.dashboardError.set(this.api.getErrorMessage(e,'Unable to load administrator session.'));}
    finally{this.loading.set(false);}
  }
  toggleSidebar(){this.sidebarCollapsed.update(v=>!v);}
  toggleMobileSidebar(){this.mobileSidebarOpen.update(v=>!v);}
  closeMobileSidebar(){this.mobileSidebarOpen.set(false);}
  onMenuSelected(item:NavigationItem){this.navigate(item.id);}
  navigate(id:string){if(this.menuItems.some(m=>m.id===id)){this.activeMenu.set(id);this.closeMobileSidebar();}}
  async logout():Promise<void>{
    try{await this.auth.logout();this.ready.set(false);this.partnerService.resetPreview();this.platformUsers.reset();this.admin.resetPreview();await this.router.navigate(['/admin/login']);}
    catch(e){this.dashboardError.set(this.api.getErrorMessage(e,'Unable to log out.'));}
  }
}
