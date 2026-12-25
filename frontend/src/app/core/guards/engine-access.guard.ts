import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { EngineAccessService } from '../services/engine-access.service';
export const engineAccessGuard: CanActivateFn = async route => {
 const service = inject(EngineAccessService), router = inject(Router);
 try { const access = await service.mine(); if (access[route.data['engine'] || 'form_builder']?.includes(route.data['permission'] || 'view')) return true; } catch {}
 return router.createUrlTree(['/partner/dashboard']);
};
