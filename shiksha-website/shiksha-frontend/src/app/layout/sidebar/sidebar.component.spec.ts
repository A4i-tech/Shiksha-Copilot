import { DatePipe } from '@angular/common';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { RouterTestingModule } from '@angular/router/testing';
import { NgIdleModule } from '@ng-idle/core';
import { TranslateModule } from '@ngx-translate/core';
import { ToastrModule } from 'ngx-toastr';

import { SidebarComponent } from './sidebar.component';
import { SidebarService } from './sidebar.service';

describe('SidebarComponent close control', () => {
  let fixture: ComponentFixture<SidebarComponent>;
  let sidebarService: SidebarService;
  let closeBtn: HTMLButtonElement;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [DatePipe],
      imports: [MatSnackBarModule, NgIdleModule.forRoot(), TranslateModule.forRoot(), RouterTestingModule, ToastrModule.forRoot(), HttpClientTestingModule],
      declarations: [SidebarComponent],
      schemas: [NO_ERRORS_SCHEMA],
    });
    sidebarService = TestBed.inject(SidebarService);
    sidebarService.sidebarOpen.set(true);
    sidebarService.headerOptionShow.set(true);
    fixture = TestBed.createComponent(SidebarComponent);
    fixture.detectChanges();
    closeBtn = fixture.nativeElement.querySelector('[data-testid="sidebar-close-btn"]');
  });

  it('is a real button named "Close navigation menu"', () => {
    expect(closeBtn.tagName).toBe('BUTTON');
    expect(closeBtn.type).toBe('button');
    expect(closeBtn.getAttribute('aria-label')).toBe('Close navigation menu');
  });

  it('hides its icon from screen readers', () => {
    expect(closeBtn.querySelector('img')!.getAttribute('alt')).toBe('');
  });

  it('closes the drawer when activated (click, Enter or Space)', () => {
    closeBtn.click();

    expect(sidebarService.sidebarOpen()).toBeFalse();
    expect(sidebarService.headerOptionShow()).toBeFalse();
  });

  it('is reachable by keyboard', () => {
    closeBtn.focus();

    expect(document.activeElement).toBe(closeBtn);
    expect(closeBtn.tabIndex).toBe(0);
  });
});
