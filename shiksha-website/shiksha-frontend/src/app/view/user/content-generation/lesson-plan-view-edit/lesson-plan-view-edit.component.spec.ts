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
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';

import { LessonPlanViewEditComponent } from './lesson-plan-view-edit.component';
import { ContentGenerationService } from '../content-generation.service';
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

  describe('save()', () => {
    const FEEDBACK = 'Very good to use in the classroom';
    let contentGen: ContentGenerationService;
    let utility: UtilityService;
    let navigate: jasmine.Spy;
    let showSuccess: jasmine.Spy;
    let handleError: jasmine.Spy;

    beforeEach(() => {
      contentGen = TestBed.inject(ContentGenerationService);
      utility = TestBed.inject(UtilityService);
      navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
      showSuccess = spyOn(utility, 'showSuccess');
      handleError = spyOn(utility, 'handleError');
      spyOn(TestBed.inject(IdleService), 'stopWatching');
      component.feedback = FEEDBACK;
      component.feedbackReason = 'optional comment';
      component.sections = [];
    });

    describe('lesson plan', () => {
      let saveLessonPlan: jasmine.Spy;
      let createFeedback: jasmine.Spy;

      beforeEach(() => {
        component.isLesson = true;
        component.mode = 'generate';
        component.planDetails = { _id: 'lesson-123', isGenerated: false };
        saveLessonPlan = spyOn(contentGen, 'saveLessonPlan').and.returnValue(of({ message: 'Lesson plan saved' }));
        createFeedback = spyOn(contentGen, 'createFeedback').and.returnValue(of({ message: 'Feedback created' }));
      });

      it('navigates to the saved lesson plan view after a completed save', () => {
        component.onSave();
        expect(navigate).toHaveBeenCalledOnceWith(['/content-generation', 'lesson-plan', 'lesson-123']);
      });

      it('uses the route id as the saved plan id when saving a draft as completed', () => {
        component.mode = 'draft';
        component.planId = 'draft-lesson-9';
        component.onSave();
        expect(navigate).toHaveBeenCalledOnceWith(['/content-generation', 'lesson-plan', 'draft-lesson-9']);
      });

      it('still calls the feedback API with the selected rating and unchanged payload', () => {
        component.onSave();
        expect(createFeedback).toHaveBeenCalledOnceWith({
          isCompleted: true,
          lessonId: 'lesson-123',
          feedbackPerSets: [],
          feedback: FEEDBACK,
          overallFeedbackReason: 'optional comment',
        });
        expect(saveLessonPlan).toHaveBeenCalledTimes(1);
      });

      it('blocks saving when no feedback is selected', () => {
        component.feedback = undefined;
        component.onSave();
        expect(saveLessonPlan).not.toHaveBeenCalled();
        expect(createFeedback).not.toHaveBeenCalled();
        expect(navigate).not.toHaveBeenCalled();
      });

      it('preserves the onSaved callback (scheduling) instead of redirecting', () => {
        const onSaved = jasmine.createSpy('onSaved');
        component.save(true, onSaved);
        expect(onSaved).toHaveBeenCalledTimes(1);
        expect(navigate).not.toHaveBeenCalled();
      });

      it('still sends generated drafts to /generation-status', () => {
        component.planDetails.isGenerated = true;
        component.save(false);
        expect(navigate).toHaveBeenCalledOnceWith(['/generation-status']);
      });

      it('keeps non-generated draft saves on /content-generation', () => {
        component.save(false);
        expect(navigate).toHaveBeenCalledOnceWith(['/content-generation']);
      });

      it('does not navigate when the save API fails', () => {
        saveLessonPlan.and.returnValue(throwError(() => ({ status: 500 })));
        component.onSave();
        expect(handleError).toHaveBeenCalledTimes(1);
        expect(navigate).not.toHaveBeenCalled();
        expect(showSuccess).not.toHaveBeenCalled();
      });

      it('does not navigate when the feedback API fails', () => {
        createFeedback.and.returnValue(throwError(() => ({ status: 500 })));
        component.onSave();
        expect(handleError).toHaveBeenCalledTimes(1);
        expect(navigate).not.toHaveBeenCalled();
      });

      it('shows each success message exactly once', () => {
        component.onSave();
        expect(showSuccess.calls.allArgs()).toEqual([['Lesson plan saved'], ['Feedback created']]);
      });
    });

    describe('resource plan', () => {
      let saveResourcePlan: jasmine.Spy;
      let createResourceFeedback: jasmine.Spy;

      beforeEach(() => {
        component.isLesson = false;
        component.mode = 'generate';
        component.planDetails = { _id: 'resource-456' };
        saveResourcePlan = spyOn(contentGen, 'saveResourcePlan').and.returnValue(of({ message: 'Resource plan saved' }));
        createResourceFeedback = spyOn(contentGen, 'createResourceFeedback').and.returnValue(of({ message: 'Feedback created' }));
      });

      it('navigates to the saved resource plan view after a completed save', () => {
        component.onSave();
        expect(navigate).toHaveBeenCalledOnceWith(['/content-generation', 'resource-plan', 'resource-456']);
      });

      it('still calls the resource feedback API with the selected rating', () => {
        component.onSave();
        expect(createResourceFeedback).toHaveBeenCalledOnceWith({
          isCompleted: true,
          resourceId: 'resource-456',
          feedbackPerSets: {},
          feedback: FEEDBACK,
          overallFeedbackReason: 'optional comment',
        });
      });

      it('preserves the onSaved callback instead of redirecting', () => {
        const onSaved = jasmine.createSpy('onSaved');
        component.save(true, onSaved);
        expect(onSaved).toHaveBeenCalledTimes(1);
        expect(navigate).not.toHaveBeenCalled();
      });

      it('keeps draft saves on /content-generation', () => {
        component.save(false);
        expect(navigate).toHaveBeenCalledOnceWith(['/content-generation']);
      });

      it('does not navigate when the API fails', () => {
        saveResourcePlan.and.returnValue(throwError(() => ({ status: 500 })));
        component.onSave();
        expect(handleError).toHaveBeenCalledTimes(1);
        expect(navigate).not.toHaveBeenCalled();
      });

      it('shows each success message exactly once', () => {
        component.onSave();
        expect(showSuccess.calls.allArgs()).toEqual([['Resource plan saved'], ['Feedback created']]);
      });
    });
  });
});
