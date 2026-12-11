import { Injectable, inject, signal } from '@angular/core';
import { UtilityService } from 'src/app/core/services/utility.service';

@Injectable({
  providedIn: 'root',
})
export class SidebarService {
  util = inject(UtilityService)
  profileImg = signal(this.util.loggedInUserData?.profileImage || '');
  sidebarOpen = signal(false);
  headerOptionShow = signal(false);
  /** The control that opened the mobile drawer; focus goes back to it when the drawer closes. */
  opener: HTMLElement | null = null;

  openFrom(opener: HTMLElement): void {
    this.opener = opener;
    this.sidebarOpen.set(true);
  }
}
