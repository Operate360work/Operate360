import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from '../services/auth.service';
import { EngineAccessService } from '../services/engine-access.service';

// TODO(BACKEND-INTEGRATION): replace this local-preview gate with engineAccessGuard
// for view_builder after the backend registers that engine and its action permissions.
// Do not synthesize or send new engine grants to the existing access API.
export const viewPreviewGuard:CanActivateFn=async()=>{
  const auth=inject(AuthService), access=inject(EngineAccessService), router=inject(Router);
  try {const s=await auth.getSession();const grants=await access.mine();if(auth.session()===s&&s.authenticated&&s.scope==='partner'&&s.organization?.status==='Active'&&grants['form_builder']?.includes('view')&&grants['data_model_designer']?.includes('view'))return true;}catch{/* fail closed */}
  return router.createUrlTree(['/partner/engines/form-builder']);
};
