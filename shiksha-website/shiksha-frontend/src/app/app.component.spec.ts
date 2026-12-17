import { MatDialogModule } from '@angular/material/dialog';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { NgIdleModule } from '@ng-idle/core';
import { DatePipe } from '@angular/common';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';
import { ToastrModule } from 'ngx-toastr';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { NavigationError, Router } from '@angular/router';
import { AppComponent } from './app.component';
import { UtilityService } from './core/services/utility.service';

describe('AppComponent', () => {
  beforeEach(() => TestBed.configureTestingModule({
    providers: [DatePipe],
      imports: [MatDialogModule, MatSnackBarModule, NgIdleModule.forRoot(), TranslateModule.forRoot(), ToastrModule.forRoot(), HttpClientTestingModule, RouterTestingModule],
    declarations: [AppComponent],
      schemas: [NO_ERRORS_SCHEMA, CUSTOM_ELEMENTS_SCHEMA]}));

  it('should create the app', () => {
    const fixture = TestBed.createComponent(AppComponent);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  it(`should have as title 'shiksha-frontend'`, () => {
    const fixture = TestBed.createComponent(AppComponent);
    const app = fixture.componentInstance;
    expect(app.title).toEqual('shiksha-frontend');
  });

  describe('chunk load failure', () => {
    const chunkError = (url: string) => new NavigationError(1, url, new Error('Loading chunk 587 failed.'));

    it('shows a message instead of reloading again when the same page already failed once', () => {
      const app = TestBed.createComponent(AppComponent).componentInstance as any;
      const showError = spyOn(TestBed.inject(UtilityService), 'showError');
      const navigate = spyOn(TestBed.inject(Router), 'navigateByUrl').and.resolveTo(true);
      sessionStorage.setItem('chunk-reload-url', '/question-papers');
      app.recoverFromChunkError(chunkError('/question-papers'));
      expect(showError).toHaveBeenCalledTimes(1);
      expect(navigate).toHaveBeenCalledWith('/');
      sessionStorage.removeItem('chunk-reload-url');
    });

    it('stops without navigating when the landing page fails twice', () => {
      const app = TestBed.createComponent(AppComponent).componentInstance as any;
      const showError = spyOn(TestBed.inject(UtilityService), 'showError');
      const navigate = spyOn(TestBed.inject(Router), 'navigateByUrl').and.resolveTo(true);
      sessionStorage.setItem('chunk-reload-url', '/');
      app.recoverFromChunkError(chunkError('/'));
      expect(showError).toHaveBeenCalledTimes(1);
      expect(navigate).not.toHaveBeenCalled();
      sessionStorage.removeItem('chunk-reload-url');
    });

    it('shows a message without reloading when the browser is offline', () => {
      const app = TestBed.createComponent(AppComponent).componentInstance as any;
      const showError = spyOn(TestBed.inject(UtilityService), 'showError');
      spyOnProperty(Navigator.prototype, 'onLine', 'get').and.returnValue(false);
      app.recoverFromChunkError(chunkError('/question-papers'));
      expect(showError).toHaveBeenCalledTimes(1);
      expect(sessionStorage.getItem('chunk-reload-url')).toBeNull();
    });

    it('ignores navigation errors that are not chunk failures', () => {
      const app = TestBed.createComponent(AppComponent).componentInstance as any;
      const showError = spyOn(TestBed.inject(UtilityService), 'showError');
      app.recoverFromChunkError(new NavigationError(1, '/home', new Error('boom')));
      expect(showError).not.toHaveBeenCalled();
      expect(sessionStorage.getItem('chunk-reload-url')).toBeNull();
    });
  });
});
