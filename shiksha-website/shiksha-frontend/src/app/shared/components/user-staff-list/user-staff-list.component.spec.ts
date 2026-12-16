import { MatSnackBarModule } from '@angular/material/snack-bar';
import { NgIdleModule } from '@ng-idle/core';
import { DatePipe } from '@angular/common';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';
import { RouterTestingModule } from '@angular/router/testing';
import { ToastrModule } from 'ngx-toastr';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { of, throwError } from 'rxjs';
import { StaffUserCommonService } from '../../services/staff-user-common.service';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { UserManagementService } from 'src/app/view/admin/user-management/user-management.service';
import { UtilityService } from 'src/app/core/services/utility.service';

import { UserStaffListComponent } from './user-staff-list.component';

describe('UserStaffListComponent', () => {
  let component: UserStaffListComponent;
  let fixture: ComponentFixture<UserStaffListComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      schemas: [NO_ERRORS_SCHEMA, CUSTOM_ELEMENTS_SCHEMA],
      providers: [DatePipe],
      imports: [MatSnackBarModule, NgIdleModule.forRoot(), TranslateModule.forRoot(), RouterTestingModule, ToastrModule.forRoot(), HttpClientTestingModule, UserStaffListComponent]
    });
    fixture = TestBed.createComponent(UserStaffListComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('select-all toggles the ids of the current page', () => {
    component.usersList = [{ _id: 'a' }, { _id: 'b' }];
    component.toggleSelectAll(true);
    expect([...component.selectedIds]).toEqual(['a', 'b']);
    expect(component.allPageSelected).toBe(true);
    component.toggleSelectAll(false);
    expect(component.selectedIds.size).toBe(0);
  });

  it('keeps the selection when only the page changes', () => {
    component.selectedIds.add('a');
    component.onPageChange(2);
    expect([...component.selectedIds]).toEqual(['a']);
  });

  it('clears the selection when the list reloads', () => {
    component.selectedIds.add('a');
    component.getUsersList();
    expect(component.selectedIds.size).toBe(0);
  });

  it('bulk role change sends the selected ids and the chosen role', () => {
    const service = TestBed.inject(StaffUserCommonService);
    const spy = spyOn(service, 'bulkChangeRole').and.returnValue(of({ message: 'ok', data: { updated: 2, failed: [] } }));
    component.selectedIds = new Set(['a', 'b']);
    component.roleControl.setValue('role1');
    component.confirmRoleChange();
    expect(spy).toHaveBeenCalledWith(['a', 'b'], 'role1');
  });

  it('bulk delete sends the selected ids', () => {
    const spy = spyOn(TestBed.inject(StaffUserCommonService), 'bulkDelete').and.returnValue(of({ message: 'ok', data: { updated: 2, failed: [] } }));
    component.selectedIds = new Set(['a', 'b']);
    component.bulkDialog = 'delete';
    component.confirmBulk();
    expect(spy).toHaveBeenCalledWith(['a', 'b']);
    expect(component.bulkDialog).toBeNull();
  });

  it('bulk edit sends only the fields that were chosen', () => {
    const spy = spyOn(TestBed.inject(StaffUserCommonService), 'bulkEdit').and.returnValue(of({ message: 'ok', data: { updated: 1, failed: [] } }));
    component.selectedIds = new Set(['a']);
    component.bulkDialog = 'edit';
    component.editStatusControl.setValue(false);
    component.confirmBulk();
    expect(spy).toHaveBeenCalledWith(['a'], { isActive: false });
  });

  it('loads active schools when the edit dialog opens with role.assign', () => {
    spyOn(TestBed.inject(UtilityService), 'hasPermission').and.callFake((permissions: string[]) => permissions.includes('role.assign'));
    const spy = spyOn(TestBed.inject(UserManagementService), 'getSchoolList').and.returnValue(of({ data: { results: [{ _id: 's1', name: 'School 1' }] } }) as any);
    component.openBulkDialog('edit');
    expect(spy).toHaveBeenCalledWith(false, undefined, 0);
    expect(component.bulkSchoolOptions).toEqual([{ _id: 's1', name: 'School 1' }]);
    expect(component.bulkSchoolsLoading).toBe(false);
  });

  it('clears stale school options and shows the error when loading schools fails', () => {
    const utility = TestBed.inject(UtilityService);
    spyOn(utility, 'hasPermission').and.callFake((permissions: string[]) => permissions.includes('role.assign'));
    spyOn(utility, 'handleError');
    spyOn(TestBed.inject(UserManagementService), 'getSchoolList').and.returnValue(throwError(() => ({ status: 500 })));
    component.bulkSchoolOptions = [{ _id: 'old', name: 'Old school' }];
    component.openBulkDialog('edit');
    expect(component.bulkSchoolOptions).toEqual([]);
    expect(component.bulkSchoolsLoading).toBe(false);
    expect(utility.handleError).toHaveBeenCalled();
  });

  it('does not load schools when opening the edit dialog without role.assign', () => {
    spyOn(TestBed.inject(UtilityService), 'hasPermission').and.returnValue(false);
    const spy = spyOn(TestBed.inject(UserManagementService), 'getSchoolList').and.returnValue(of({ data: { results: [] } }) as any);
    component.bulkSchoolOptions = [{ _id: 'old', name: 'Old school' }];
    component.openBulkDialog('edit');
    expect(spy).not.toHaveBeenCalled();
    expect(component.bulkSchoolOptions).toEqual([]);
  });

  function renderWithPermissions(granted: string[]) {
    spyOn(component, 'getType').and.returnValue({ type: 'user', table_headers: [], router: '' } as any);
    spyOn(TestBed.inject(UtilityService), 'hasPermission').and.callFake((permissions: string[]) => permissions.some((permission) => granted.includes(permission)));
    fixture.detectChanges();
  }

  it('hides Edit Selected and selection checkboxes for a user.edit-only role', () => {
    renderWithPermissions(['user.edit']);
    expect(fixture.nativeElement.querySelector('[data-testid="bulk-edit-btn"]')).toBeNull();
    expect(fixture.nativeElement.querySelector('[data-testid="select-all-users"]')).toBeNull();
  });

  it('shows Edit Selected for user.edit with role.assign', () => {
    renderWithPermissions(['user.edit', 'role.assign']);
    expect(fixture.nativeElement.querySelector('[data-testid="bulk-edit-btn"]')).toBeTruthy();
  });

  it('shows Edit Selected for user.edit with user.delete', () => {
    renderWithPermissions(['user.edit', 'user.delete']);
    expect(fixture.nativeElement.querySelector('[data-testid="bulk-edit-btn"]')).toBeTruthy();
  });
});
