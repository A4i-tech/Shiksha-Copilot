import { MatSnackBarModule } from '@angular/material/snack-bar';
import { NgIdleModule } from '@ng-idle/core';
import { DatePipe } from '@angular/common';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';
import { Router } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { ToastrModule } from 'ngx-toastr';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { ComponentFixture, TestBed, discardPeriodicTasks, fakeAsync, tick } from '@angular/core/testing';
import { defer, of, throwError } from 'rxjs';

import { ContentGenerationService } from '../content-generation.service';
import { LessonPlanViewEditComponent } from './lesson-plan-view-edit.component';
import { UtilityService } from 'src/app/core/services/utility.service';
import { IdleService } from 'src/app/shared/services/idle.service';

describe('LessonPlanViewEditComponent', () => {
  let component: LessonPlanViewEditComponent;
  let fixture: ComponentFixture<LessonPlanViewEditComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [DatePipe],
      imports: [MatSnackBarModule, NgIdleModule.forRoot(), TranslateModule.forRoot(), RouterTestingModule, ToastrModule.forRoot(), HttpClientTestingModule],
      declarations: [LessonPlanViewEditComponent],
      schemas: [NO_ERRORS_SCHEMA, CUSTOM_ELEMENTS_SCHEMA]});
    fixture = TestBed.createComponent(LessonPlanViewEditComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('formats edited learning outcomes for persistence', () => {
    component.sections = [{ title: 'Learning Outcomes', content: '- First outcome\n- Second outcome' }];
    expect(component.getFormattedLearningOutcomes()).toEqual(['First outcome', 'Second outcome']);
  });

import { ComponentFixture, TestBed, discardPeriodicTasks, fakeAsync, tick } from '@angular/core/testing';
import { defer, of, throwError } from 'rxjs';
});
