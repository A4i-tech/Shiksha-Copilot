import { Component, ElementRef, ViewChild, effect } from '@angular/core';
import { Router } from '@angular/router';
import { UtilityService } from 'src/app/core/services/utility.service';
import { MenuItem } from 'src/app/shared/interfaces/menu.interface';
import { menuItem } from 'src/app/shared/utility/sidebar.util';
import { SidebarService } from './sidebar.service';

@Component({
  selector: 'app-sidebar',
  templateUrl: './sidebar.component.html',
  styleUrls: ['./sidebar.component.scss']  
})
export class SidebarComponent {
  isSidebarOpen: boolean = false;
  menuItems: MenuItem[] = menuItem;
  @ViewChild('drawer') drawer?: ElementRef<HTMLElement>;
  @ViewChild('closeButton') closeButton?: ElementRef<HTMLButtonElement>;

  /**
   * Class constructor
   * @param router Router
   * @param utilitService UtilityService
   * @param sidebarService SidebarService
   */
  constructor(
    private router: Router,
    public utilitService: UtilityService,
    public sidebarService: SidebarService
  ) {
    effect(() => {
      const open = this.sidebarService.sidebarOpen();
      if (open === this.isSidebarOpen) return;
      this.isSidebarOpen = open;
      // Wait for the drawer's show/hide classes to render before moving focus.
      setTimeout(() => (open ? this.closeButton?.nativeElement.focus() : this.restoreFocus()));
    });
  }

  /** Focus left inside a closing drawer would sit on a hidden element, so it goes back to the menu button. */
  private restoreFocus(): void {
    const active = document.activeElement;
    const lost = !active || active === document.body || !!this.drawer?.nativeElement.contains(active);
    if (lost) this.sidebarService.opener?.focus();
  }

  closeSidebar(event: MouseEvent) {
    event?.stopPropagation();
    this.sidebarService.sidebarOpen.set(false);
    this.sidebarService.headerOptionShow.set(false);
  }

  /**
   * Function to which match the current route with the substring provided
   * @param substring
   * @returns
   */
  isActive(substring: any): boolean {
    const currentRoute = this.router.url;
    return currentRoute.includes(substring);
  }
}
