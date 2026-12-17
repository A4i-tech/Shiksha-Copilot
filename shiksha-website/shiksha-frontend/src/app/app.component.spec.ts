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
import { Router } from '@angular/router';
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
    const chunkError = () => new Error('Loading chunk 587 failed.');
    const healthResponse = (build: string | null) => Promise.resolve(new Response(JSON.stringify({ build })));

    it('reloads the failed route once for a new build', async () => {
      spyOn(window, 'fetch').and.returnValue(healthResponse('build-a'));
      const app = TestBed.createComponent(AppComponent).componentInstance as any;
      const reload = spyOn(app, 'reloadPage');
      sessionStorage.removeItem('chunk-reload-build');
      await app.recoverFromChunkError(chunkError(), '/question-papers');
      expect(reload).toHaveBeenCalledWith('/question-papers');
      expect(sessionStorage.getItem('chunk-reload-build')).toBe('build-a');
      sessionStorage.removeItem('chunk-reload-build');
    });

    it('shows a message and returns home when the same build already reloaded once', async () => {
      spyOn(window, 'fetch').and.returnValue(healthResponse('build-a'));
      const app = TestBed.createComponent(AppComponent).componentInstance as any;
      const showError = spyOn(TestBed.inject(UtilityService), 'showError');
      const navigate = spyOn(TestBed.inject(Router), 'navigateByUrl').and.resolveTo(true);
      sessionStorage.setItem('chunk-reload-build', 'build-a');
      await app.recoverFromChunkError(chunkError(), '/question-papers');
      expect(showError).toHaveBeenCalledTimes(1);
      expect(navigate).toHaveBeenCalledWith('/');
      sessionStorage.removeItem('chunk-reload-build');
    });

    it('shows a message without reloading when the health check fails', async () => {
      spyOn(window, 'fetch').and.rejectWith(new Error('offline'));
      const app = TestBed.createComponent(AppComponent).componentInstance as any;
      const showError = spyOn(TestBed.inject(UtilityService), 'showError');
      await app.recoverFromChunkError(chunkError(), '/question-papers');
      expect(showError).toHaveBeenCalledTimes(1);
    });

    it('ignores errors that are not chunk failures', async () => {
      spyOn(window, 'fetch').and.returnValue(healthResponse('build-a'));
      const app = TestBed.createComponent(AppComponent).componentInstance as any;
      const showError = spyOn(TestBed.inject(UtilityService), 'showError');
      await app.recoverFromChunkError(new Error('boom'));
      expect(showError).not.toHaveBeenCalled();
    });
  });
});
