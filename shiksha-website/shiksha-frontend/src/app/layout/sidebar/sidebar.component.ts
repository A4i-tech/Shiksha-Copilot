import { Component, ElementRef, OnDestroy, ViewChild, effect } from '@angular/core';
import { Router } from '@angular/router';
import { UtilityService } from 'src/app/core/services/utility.service';
import { MenuItem } from 'src/app/shared/interfaces/menu.interface';
import { menuItem } from 'src/app/shared/utility/sidebar.util';
import { MAIN_NAV_ID, SidebarService } from './sidebar.service';

@Component({
  selector: 'app-sidebar',
  templateUrl: './sidebar.component.html',
  styleUrls: ['./sidebar.component.scss']  
})
export class SidebarComponent implements OnDestroy {
  isSidebarOpen: boolean = false;
  menuItems: MenuItem[] = menuItem;
  @ViewChild('drawer') drawer?: ElementRef<HTMLElement>;
  @ViewChild('closeButton') closeButton?: ElementRef<HTMLButtonElement>;

  // Same breakpoint as the drawer styles in sidebar.component.scss. Below it the closed drawer is
  // off-screen, so it is made inert at once: its links leave the Tab order and the accessibility
  // tree before the slide-out ends. At desktop widths the sidebar is always shown and never inert.
  private readonly mobileQuery = window.matchMedia('(width < 1023px)');
  isMobile = this.mobileQuery.matches;
  private readonly onBreakpoint = (event: MediaQueryListEvent) => (this.isMobile = event.matches);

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
      // Wait for the drawer's show/hide classes to render before moving focus, and skip the move
      // if the drawer was toggled again in the meantime.
      setTimeout(() => {
        if (this.isSidebarOpen !== open) return;
        if (open) this.closeButton?.nativeElement.focus();
        else this.restoreFocus();
      });
    });
    this.mobileQuery.addEventListener('change', this.onBreakpoint);
  }

  ngOnDestroy(): void {
    this.mobileQuery.removeEventListener('change', this.onBreakpoint);
  }

  // Focus left in a closing drawer (or dropped to <body> when it became inert) goes to the menu button.
  // The button is looked up when needed, so no element reference is kept between opens.
  private restoreFocus(): void {
    const active = document.activeElement;
    const lost = !active || active === document.body || !!this.drawer?.nativeElement.contains(active);
    if (lost) document.querySelector<HTMLElement>(`[aria-controls="${MAIN_NAV_ID}"]`)?.focus();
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
