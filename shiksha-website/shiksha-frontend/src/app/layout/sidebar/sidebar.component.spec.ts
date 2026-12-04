import { DatePipe } from '@angular/common';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed, fakeAsync, flush } from '@angular/core/testing';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { RouterTestingModule } from '@angular/router/testing';
import { NgIdleModule } from '@ng-idle/core';
import { TranslateModule } from '@ngx-translate/core';
import { ToastrModule } from 'ngx-toastr';

import { SidebarComponent } from './sidebar.component';
import { SidebarService } from './sidebar.service';

// Real keyboard activation (Enter/Space on the button) cannot be produced from a unit test: synthetic key
// events do not activate buttons. It is covered with the browser keyboard in
// tests/regression/test_lesson_plan_validation.py::test_drawer_keyboard_focus_on_mobile.
describe('SidebarComponent drawer', () => {
  let fixture: ComponentFixture<SidebarComponent>;
  let sidebarService: SidebarService;
  let opener: HTMLButtonElement;

  const closeButton = (): HTMLButtonElement => fixture.nativeElement.querySelector('[data-testid="sidebar-close-btn"]');
  const drawer = (): HTMLElement => fixture.nativeElement.querySelector('nav');

  function render() {
    fixture.detectChanges();
    flush(); // effects and the deferred focus move
    fixture.detectChanges();
  }

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [DatePipe],
      imports: [MatSnackBarModule, NgIdleModule.forRoot(), TranslateModule.forRoot(), RouterTestingModule, ToastrModule.forRoot(), HttpClientTestingModule],
      declarations: [SidebarComponent],
      schemas: [NO_ERRORS_SCHEMA],
    });
    sidebarService = TestBed.inject(SidebarService);
    opener = document.createElement('button');
    opener.textContent = 'Open navigation menu';
    document.body.appendChild(opener);
    fixture = TestBed.createComponent(SidebarComponent);
    document.body.appendChild(fixture.nativeElement);
  });

  afterEach(() => {
    fixture.nativeElement.remove();
    opener.remove();
  });

  it('renders the close control as a real button named "Close navigation menu" with a decorative icon', fakeAsync(() => {
    render();

    expect(closeButton().tagName).toBe('BUTTON');
    expect(closeButton().type).toBe('button');
    expect(closeButton().getAttribute('aria-label')).toBe('Close navigation menu');
    expect(closeButton().querySelector('img')!.getAttribute('alt')).toBe('');
    expect(drawer().id).toBe('main-navigation');
  }));

  it('moves focus to the close button when the drawer opens', fakeAsync(() => {
    render();
    opener.focus();

    sidebarService.openFrom(opener);
    render();

    expect(document.activeElement).toBe(closeButton());
  }));

  it('returns focus to the menu button when the close button is activated', fakeAsync(() => {
    render();
    sidebarService.openFrom(opener);
    render();

    closeButton().click(); // pointer activation; keyboard activation is in the Playwright test
    render();

    expect(sidebarService.sidebarOpen()).toBeFalse();
    expect(sidebarService.headerOptionShow()).toBeFalse();
    expect(document.activeElement).toBe(opener);
  }));

  it('returns focus to the menu button when a drawer link closes the drawer', fakeAsync(() => {
    sidebarService.openFrom(opener);
    render();
    const link = document.createElement('a');
    link.href = '#';
    drawer().appendChild(link);
    link.focus();

    sidebarService.sidebarOpen.set(false);
    render();

    expect(document.activeElement).toBe(opener);
  }));

  it('leaves focus alone when the drawer closes while focus is outside it', fakeAsync(() => {
    const elsewhere = document.createElement('input');
    document.body.appendChild(elsewhere);
    sidebarService.openFrom(opener);
    render();
    elsewhere.focus();

    sidebarService.sidebarOpen.set(false);
    render();

    expect(document.activeElement).toBe(elsewhere);
    elsewhere.remove();
  }));
});
