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

    it('shows a message when the server build is unchanged', async () => {
      spyOn(window, 'fetch').and.returnValue(healthResponse('build-a'));
      const app = TestBed.createComponent(AppComponent).componentInstance as any;
      const showError = spyOn(TestBed.inject(UtilityService), 'showError');
      app.bootBuild = Promise.resolve('build-a');
      await app.recoverFromChunkError(chunkError(), '/question-papers');
      expect(showError).toHaveBeenCalledTimes(1);
    });

    it('shows a message without reloading when the health check fails', async () => {
      spyOn(window, 'fetch').and.rejectWith(new Error('offline'));
      const app = TestBed.createComponent(AppComponent).componentInstance as any;
      const showError = spyOn(TestBed.inject(UtilityService), 'showError');
      app.bootBuild = Promise.resolve('build-a');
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
