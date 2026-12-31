import { Component, computed, inject, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';
@Component({ selector: 'app-engine-header', standalone: true, imports: [RouterLink], host: { class: 'block shrink-0' }, template: `
<header class="border-b border-slate-200 bg-white px-4 py-3 sm:px-6"><div class="mx-auto flex max-w-[1800px] flex-wrap items-center gap-3">
@if(localBack()){<button type="button" (click)="backRequested.emit()" class="shrink-0 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50">← {{backLabel()}}</button>}@else{<a [routerLink]="backLink() || dashboard()" class="inline-flex shrink-0 items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"><svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 12H5m7-7-7 7 7 7"/></svg>{{backLabel()}}</a>}
<div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white"><svg class="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="6" r="2"/><path d="M6 7v10M18 8c0 6-12 3-12 9"/></svg></div>
<div class="min-w-0 flex-1"><h1 class="truncate text-lg font-bold text-slate-900">{{title()}}</h1><p class="truncate text-xs text-slate-500">{{subtitle()}} · {{auth.currentOrganization()?.name || 'No active client'}}</p></div><div class="flex flex-wrap items-center gap-2"><ng-content/></div></div></header>` })
export class EngineHeader {
    readonly auth = inject(AuthService);
    readonly title = input.required<string>();
    readonly subtitle = input('');
    readonly backLink = input<string | null>(null);
    readonly backLabel = input('Partner dashboard');
    readonly localBack = input(false);
    readonly backRequested = output<void>();
    readonly dashboard = computed(() => this.auth.session()?.partnerRole === 'partner-user' ? '/partner/user-dashboard' : '/partner/dashboard');
}
