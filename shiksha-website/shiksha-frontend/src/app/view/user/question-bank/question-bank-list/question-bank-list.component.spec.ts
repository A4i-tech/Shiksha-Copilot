import { MatSnackBarModule } from '@angular/material/snack-bar';
import { NgIdleModule } from '@ng-idle/core';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { DatePipe } from '@angular/common';
import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';
import { RouterTestingModule } from '@angular/router/testing';
import { ToastrModule } from 'ngx-toastr';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';

import { QuestionBankListComponent } from './question-bank-list.component';

describe('QuestionBankListComponent', () => {
  let component: QuestionBankListComponent;
  let fixture: ComponentFixture<QuestionBankListComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [MatSnackBarModule, NgIdleModule.forRoot(), TranslateModule.forRoot(), RouterTestingModule, ToastrModule.forRoot(), HttpClientTestingModule],
      declarations: [QuestionBankListComponent],
      providers: [DatePipe],
      schemas: [NO_ERRORS_SCHEMA, CUSTOM_ELEMENTS_SCHEMA]
    });
    fixture = TestBed.createComponent(QuestionBankListComponent);
    component = fixture.componentInstance;
    spyOn(localStorage, 'getItem').and.returnValue(JSON.stringify({ profiles: { teacher: { classes: [] } }, permissions: [] }));
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('uses a search field so mobile keyboards show a Search key', () => {
    const input: HTMLInputElement = fixture.nativeElement.querySelector('[data-testid="question-paper-search-input"]');

    expect(input.type).toBe('search');
    expect(input.getAttribute('enterkeyhint')).toBe('search');
  });

  it('still searches question papers after typing stops', fakeAsync(() => {
    const load = spyOn(component, 'getAllQuestionPapers');
    const input: HTMLInputElement = fixture.nativeElement.querySelector('[data-testid="question-paper-search-input"]');

    input.value = 'algebra';
    input.dispatchEvent(new Event('input'));
    tick(1000);

    expect(component.searchText).toBe('algebra');
    expect(load).toHaveBeenCalledWith(jasmine.objectContaining({ search: 'algebra' }));
  }));
});
