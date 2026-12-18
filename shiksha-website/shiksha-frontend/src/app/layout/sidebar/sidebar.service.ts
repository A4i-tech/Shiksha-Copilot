import { Injectable, inject, signal } from '@angular/core';
import { UtilityService } from 'src/app/core/services/utility.service';

/** The drawer's id. The menu button points at it with aria-controls, and focus returns to that button. */
export const MAIN_NAV_ID = 'main-navigation';

@Injectable({
  providedIn: 'root',
})
export class SidebarService {
  util = inject(UtilityService)
  profileImg = signal(this.util.loggedInUserData?.profileImage || '');
  sidebarOpen = signal(false);
  headerOptionShow = signal(false);
  readonly navId = MAIN_NAV_ID;
}
