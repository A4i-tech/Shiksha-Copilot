import { MatSnackBarModule } from '@angular/material/snack-bar';
import { NgIdleModule } from '@ng-idle/core';
import { DatePipe } from '@angular/common';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';
import { RouterTestingModule } from '@angular/router/testing';
import { ToastrModule } from 'ngx-toastr';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { UserManagementService } from './user-management.service';

describe('UserManagementService', () => {
  let service: UserManagementService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      schemas: [NO_ERRORS_SCHEMA, CUSTOM_ELEMENTS_SCHEMA],
      providers: [DatePipe],
      imports: [MatSnackBarModule, NgIdleModule.forRoot(), TranslateModule.forRoot(), RouterTestingModule, ToastrModule.forRoot(), HttpClientTestingModule],});
    service = TestBed.inject(UserManagementService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('requests active schools without a cap when includeDeleted is false and limit is 0', () => {
    const http = TestBed.inject(HttpTestingController);
    let result: any;
    service.getSchoolList(false, undefined, 0).subscribe((res) => (result = res));
    const req = http.expectOne((request) => request.url === `${service.baseUrl}/school/list`);
    expect(req.request.method).toBe('GET');
    expect(req.request.params.get('limit')).toBe('0');
    expect(req.request.params.get('includeDeleted')).toBe('0');
    req.flush({ data: { results: [{ _id: 's1', name: 'School 1' }] } });
    expect(result.data.results.length).toBe(1);
    http.verify();
  });

  it('keeps the 999 limit and includes deleted schools by default', () => {
    const http = TestBed.inject(HttpTestingController);
    service.getSchoolList(true, { state: 'KA' }).subscribe();
    const req = http.expectOne((request) => request.url === `${service.baseUrl}/school/list`);
    expect(req.request.params.get('limit')).toBe('999');
    expect(req.request.params.get('includeDeleted')).toBe('1');
    expect(req.request.params.get('filter[state]')).toBe('KA');
    req.flush({ data: { results: [] } });
    http.verify();
  });
});
