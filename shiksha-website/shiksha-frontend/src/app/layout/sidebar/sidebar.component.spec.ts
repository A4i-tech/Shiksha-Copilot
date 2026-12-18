import { DatePipe } from '@angular/common';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed, fakeAsync, flush } from '@angular/core/testing';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { Router } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { NgIdleModule } from '@ng-idle/core';
import { TranslateModule } from '@ngx-translate/core';
import { ToastrModule } from 'ngx-toastr';

import { SidebarComponent } from './sidebar.component';
import { MAIN_NAV_ID, SidebarService } from './sidebar.service';

// Synthetic key events do not activate buttons, so Enter/Space on the close button is covered with the
// real browser keyboard in tests/regression/test_dashboard.py::test_drawer_keyboard_focus_on_mobile.
describe('SidebarComponent drawer', () => {
  let fixture: ComponentFixture<SidebarComponent>;
  let sidebarService: SidebarService;
  let menuButton: HTMLButtonElement;

  const closeButton = (): HTMLButtonElement => fixture.nativeElement.querySelector('[data-testid="sidebar-close-btn"]');
  const drawer = (): HTMLElement => fixture.nativeElement.querySelector('nav');

  function render() {
    fixture.detectChanges();
    flush(); // effects and the deferred focus move
    fixture.detectChanges();
  }

  function create(isMobile: boolean) {
    spyOn(window, 'matchMedia').and.returnValue({
      matches: isMobile,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    } as unknown as MediaQueryList);
    fixture = TestBed.createComponent(SidebarComponent);
    document.body.appendChild(fixture.nativeElement);
  }

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [DatePipe],
      imports: [MatSnackBarModule, NgIdleModule.forRoot(), TranslateModule.forRoot(), RouterTestingModule, ToastrModule.forRoot(), HttpClientTestingModule],
      declarations: [SidebarComponent],
      schemas: [NO_ERRORS_SCHEMA],
    });
    spyOn(localStorage, 'getItem').and.returnValue(JSON.stringify({ permissions: [{ permission: 'home.view' }] }));
    sidebarService = TestBed.inject(SidebarService);
    // Stands in for the header's menu button, which points at the drawer the same way.
    menuButton = document.createElement('button');
    menuButton.setAttribute('aria-controls', MAIN_NAV_ID);
    document.body.appendChild(menuButton);
  });

  afterEach(() => {
    fixture.nativeElement.remove();
    menuButton.remove();
  });

  it('renders the close control as a real button with a translated name and a decorative icon', fakeAsync(() => {
    create(true);
    render();

    expect(closeButton().tagName).toBe('BUTTON');
    expect(closeButton().type).toBe('button');
    expect(closeButton().getAttribute('aria-label')).toBe('Close navigation menu');
    expect(closeButton().querySelector('img')!.getAttribute('alt')).toBe('');
    expect(drawer().id).toBe(MAIN_NAV_ID);
  }));

  it('moves focus to the close button when the drawer opens', fakeAsync(() => {
    create(true);
    render();

    sidebarService.sidebarOpen.set(true);
    render();

    expect(document.activeElement).toBe(closeButton());
  }));

  it('returns focus to the menu button when the close button is activated', fakeAsync(() => {
    create(true);
    sidebarService.sidebarOpen.set(true);
    render();

    closeButton().click(); // pointer activation; keyboard activation is in the Playwright test
    render();

    expect(sidebarService.sidebarOpen()).toBeFalse();
    expect(document.activeElement).toBe(menuButton);
  }));

  it('closes the drawer and returns focus to the menu button when a rendered menu link is followed', fakeAsync(() => {
    const navigate = spyOn(TestBed.inject(Router), 'navigateByUrl').and.resolveTo(true);
    create(true);
    sidebarService.sidebarOpen.set(true);
    render();
    const link: HTMLAnchorElement = drawer().querySelector('a')!;
    expect(link.textContent).toContain('Home');

    link.focus();
    link.click();
    render();

    expect(navigate).toHaveBeenCalled();
    expect(sidebarService.sidebarOpen()).toBeFalse();
    expect(sidebarService.headerOptionShow()).toBeFalse();
    expect(document.activeElement).toBe(menuButton);
  }));

  it('leaves focus alone when the drawer closes while focus is outside it', fakeAsync(() => {
    create(true);
    const elsewhere = document.createElement('input');
    document.body.appendChild(elsewhere);
    sidebarService.sidebarOpen.set(true);
    render();
    elsewhere.focus();

    sidebarService.sidebarOpen.set(false);
    render();

    expect(document.activeElement).toBe(elsewhere);
    elsewhere.remove();
  }));

  it('does not move focus into a drawer that was closed again before the focus move ran', fakeAsync(() => {
    create(true);
    render();
    menuButton.focus();

    sidebarService.sidebarOpen.set(true);
    fixture.detectChanges();
    sidebarService.sidebarOpen.set(false);
    render();

    expect(document.activeElement).not.toBe(closeButton());
  }));

  it('makes the closed drawer inert on small screens, and the open drawer focusable', fakeAsync(() => {
    create(true);
    render();
    expect(drawer().hasAttribute('inert')).toBeTrue();

    sidebarService.sidebarOpen.set(true);
    render();
    expect(drawer().hasAttribute('inert')).toBeFalse();
  }));

  it('never makes the always-visible desktop sidebar inert', fakeAsync(() => {
    create(false);
    render();

    expect(drawer().hasAttribute('inert')).toBeFalse();
  }));
});
