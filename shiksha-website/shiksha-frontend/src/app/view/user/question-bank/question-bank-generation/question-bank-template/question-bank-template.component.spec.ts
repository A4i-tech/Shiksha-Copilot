import { MatSnackBarModule } from '@angular/material/snack-bar';
import { NgIdleModule } from '@ng-idle/core';
import { DatePipe } from '@angular/common';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';
import { RouterTestingModule } from '@angular/router/testing';
import { ToastrModule } from 'ngx-toastr';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { QuestionBankTemplateComponent } from './question-bank-template.component';

describe('QuestionBankTemplateComponent', () => {
  let component: QuestionBankTemplateComponent;
  let fixture: ComponentFixture<QuestionBankTemplateComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [DatePipe],
      imports: [MatSnackBarModule, NgIdleModule.forRoot(), TranslateModule.forRoot(), RouterTestingModule, ToastrModule.forRoot(), HttpClientTestingModule],
      declarations: [QuestionBankTemplateComponent],
      schemas: [NO_ERRORS_SCHEMA, CUSTOM_ELEMENTS_SCHEMA]});
    fixture = TestBed.createComponent(QuestionBankTemplateComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('counts only the first answerCount picks of each row toward marks', () => {
    component.totalMarks = 10;
    component.templateData = [
      { type: 'MCQ', marksPerQuestion: 1, numberOfQuestions: 2, answerCount: 1 },
      { type: 'SHORT', marksPerQuestion: 2, numberOfQuestions: 3, answerCount: 2 },
    ];
    component.selectedQuestions = [
      { _id: 'a', type: 'MCQ', marks: 1 },
      { _id: 'b', type: 'MCQ', marks: 1 },
      { _id: 'c', type: 'SHORT', marks: 2 },
      { _id: 'd', type: 'SHORT', marks: 2 },
      { _id: 'e', type: 'SHORT', marks: 2 },
    ];
    expect(component.countedFlags()).toEqual([true, false, true, true, false]);
    expect(component.currentTotalMarks).toBe(1 + 2 + 2);
    expect(component.alternateCount).toBe(2);
    component.selectedQuestions.splice(0, 1);
    expect(component.countedFlags()).toEqual([true, true, true, false]);
    expect(component.currentTotalMarks).toBe(1 + 2 + 2);
    component.totalMarks = 5;
    expect(component.wouldExceedTotal({ _id: 'f', type: 'MCQ', marks: 1 })).toBe(false);
  });

  it('counts every pick of an answer-all row, up to the total marks', () => {
    component.totalMarks = 3;
    component.templateData = [{ type: 'MCQ', marksPerQuestion: 1, numberOfQuestions: 2, answerCount: 2 }];
    component.selectedQuestions = [
      { _id: 'a', type: 'MCQ', marks: 1 },
      { _id: 'b', type: 'MCQ', marks: 1 },
      { _id: 'c', type: 'MCQ', marks: 1 },
    ];
    expect(component.alternateCount).toBe(0);
    expect(component.currentTotalMarks).toBe(3);
    expect(component.wouldExceedTotal({ _id: 'd', type: 'MCQ', marks: 1 })).toBe(true);
  });
});
