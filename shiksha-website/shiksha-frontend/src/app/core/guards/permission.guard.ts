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
  return utility.hasPermission(route.data['permissions']) || router.parseUrl('/');
};
