import { inject } from '@angular/core';
import {
  ActivatedRouteSnapshot,
  CanActivateFn,
  Router,
} from '@angular/router';
import { UtilityService } from '../services/utility.service';

export const PermissionGuard: CanActivateFn = (
  route: ActivatedRouteSnapshot,
) => {
  const utility = inject(UtilityService);
  const router = inject(Router);
  // A bare `false` on the first navigation leaves a blank page; landing picks the first allowed route.
  return utility.hasPermission(route.data['permissions']) || router.parseUrl('/');
};
