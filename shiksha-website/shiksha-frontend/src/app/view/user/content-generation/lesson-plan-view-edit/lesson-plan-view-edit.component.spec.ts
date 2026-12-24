import { MatSnackBarModule } from '@angular/material/snack-bar';
import { NgIdleModule } from '@ng-idle/core';
import { DatePipe } from '@angular/common';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';
import { ActivatedRoute, convertToParamMap, Router } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { ToastrModule } from 'ngx-toastr';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { ComponentFixture, TestBed, discardPeriodicTasks, fakeAsync, tick } from '@angular/core/testing';
import { defer, of, Subject, throwError } from 'rxjs';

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

  it('polls a running plan then stops and sets content when completed', fakeAsync(() => {
    const plan = { isGenerated: true, isCompleted: false, sections: [] };
    const svc = TestBed.inject(ContentGenerationService);
    const spy = spyOn(svc, 'getLessonPlanById').and.returnValues(
      of({ data: { ...plan, status: 'running' } }),
      of({ data: { ...plan, status: 'completed' } })
    );
    const setContent = spyOn(component, 'setContent');
    component.isLesson = true;
    component.populateViewAndDraft();
    tick(0);
    expect(component.generationState).toBe('running');
    expect(setContent).not.toHaveBeenCalled();
    tick(5000);
    expect(component.generationState).toBeNull();
    expect(setContent).toHaveBeenCalledTimes(1);
    tick(10000);
    expect(spy).toHaveBeenCalledTimes(2);
    discardPeriodicTasks();
  }));

  it('marks a non-completed finished plan as failed', fakeAsync(() => {
    const svc = TestBed.inject(ContentGenerationService);
    spyOn(svc, 'getLessonPlanById').and.returnValue(
      of({ data: { isGenerated: true, isCompleted: false, status: 'failed', error: 'boom' } }) as any
    );
    spyOn(component, 'setContent');
    component.isLesson = true;
    component.populateViewAndDraft();
    tick(0);
    expect(component.generationState).toBe('failed');
    discardPeriodicTasks();
  }));

  it('should not double the poll when populateViewAndDraft is called again', fakeAsync(() => {
    const svc = TestBed.inject(ContentGenerationService);
    let calls = 0;
    spyOn(svc, 'getLessonPlanById').and.returnValue(
      defer(() => { calls++; return of({ data: { isGenerated: true, isCompleted: false, status: 'running' } }); }) as any
    );
    spyOn(component, 'setContent');
    component.isLesson = true;
    component.populateViewAndDraft();
    component.populateViewAndDraft();
    tick(0);
    expect(calls).toBe(1);
    tick(5000);
    expect(calls).toBe(2);
    component.ngOnDestroy();
    tick(10000);
    expect(calls).toBe(2);
  }));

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
        expect(navigate).toHaveBeenCalledOnceWith(['/content-generation', 'lesson-plan', 'lesson-123'], { queryParams: { tab: 'documents' }, replaceUrl: true });
      });

      it('uses the route id as the saved plan id when saving a draft as completed', () => {
        component.mode = 'draft';
        component.planId = 'draft-lesson-9';
        component.onSave();
        expect(navigate).toHaveBeenCalledOnceWith(['/content-generation', 'lesson-plan', 'draft-lesson-9'], { queryParams: { tab: 'documents' }, replaceUrl: true });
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

      it('sends only one pair of API requests for repeated Save calls while saving', () => {
        const pendingSave = new Subject<any>();
        saveLessonPlan.and.returnValue(pendingSave);
        component.onSave();
        component.onSave();
        component.onSave();
        expect(saveLessonPlan).toHaveBeenCalledTimes(1);
        expect(createFeedback).toHaveBeenCalledTimes(1);
        pendingSave.next({ message: 'Lesson plan saved' });
        pendingSave.complete();
        expect(navigate).toHaveBeenCalledTimes(1);
      });

      it('disables the Save button while requests are pending and ignores clicks/Enter on it', () => {
        const pendingSave = new Subject<any>();
        saveLessonPlan.and.returnValue(pendingSave);
        fixture.detectChanges();
        const button: HTMLButtonElement = fixture.nativeElement.querySelector('[data-testid="save-content-btn"]');
        expect(button.disabled).toBeFalse();

        button.click();
        fixture.detectChanges();
        expect(component.isSaving).toBeTrue();
        expect(button.disabled).toBeTrue();

        // a disabled button swallows further clicks and Enter-key activations
        button.click();
        expect(saveLessonPlan).toHaveBeenCalledTimes(1);

        pendingSave.next({ message: 'Lesson plan saved' });
        pendingSave.complete();
        fixture.detectChanges();
        expect(component.isSaving).toBeFalse();
      });

      it('allows saving again after an API error', () => {
        saveLessonPlan.and.returnValue(throwError(() => ({ status: 500 })));
        component.onSave();
        expect(component.isSaving).toBeFalse();
        expect(navigate).not.toHaveBeenCalled();

        saveLessonPlan.and.returnValue(of({ message: 'Lesson plan saved' }));
        component.onSave();
        expect(saveLessonPlan).toHaveBeenCalledTimes(2);
        expect(navigate).toHaveBeenCalledTimes(1);
      });

      it('guards the scheduling save path too, and keeps its callback', () => {
        const pendingSave = new Subject<any>();
        saveLessonPlan.and.returnValue(pendingSave);
        const onSaved = jasmine.createSpy('onSaved');
        component.save(true, onSaved);
        component.save(true, onSaved);
        expect(saveLessonPlan).toHaveBeenCalledTimes(1);
        pendingSave.next({});
        pendingSave.complete();
        expect(onSaved).toHaveBeenCalledTimes(1);
        expect(navigate).not.toHaveBeenCalled();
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
        expect(navigate).toHaveBeenCalledOnceWith(['/content-generation', 'resource-plan', 'resource-456'], { queryParams: { tab: 'documents' }, replaceUrl: true });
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

      it('sends only one pair of API requests for repeated Save calls while saving', () => {
        const pendingSave = new Subject<any>();
        saveResourcePlan.and.returnValue(pendingSave);
        component.onSave();
        component.onSave();
        expect(saveResourcePlan).toHaveBeenCalledTimes(1);
        expect(createResourceFeedback).toHaveBeenCalledTimes(1);
      });

      it('allows saving again after an API error', () => {
        saveResourcePlan.and.returnValue(throwError(() => ({ status: 500 })));
        component.onSave();
        expect(component.isSaving).toBeFalse();
        saveResourcePlan.and.returnValue(of({ message: 'Resource plan saved' }));
        component.onSave();
        expect(navigate).toHaveBeenCalledTimes(1);
      });
    });
  });
});

describe('LessonPlanViewEditComponent opened on a saved plan', () => {
  const lessonPlan = {
    lessonId: 'lesson-123',
    lesson: { subject: 'Science', chapter: { board: 'CBSE' } },
    sections: [{ id: 'section_1', title: 'Engage', content: 'x', outputFormat: 'plain_text' }],
    feedback: { feedback: 'Very good to use in the classroom' },
  };

  function create(queryParams: Record<string, string>) {
    TestBed.configureTestingModule({
      providers: [
        DatePipe,
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              paramMap: convertToParamMap({ planType: 'lesson-plan', id: 'lesson-123' }),
              queryParamMap: convertToParamMap(queryParams),
            },
            data: of({ mode: 'view' }),
          },
        },
      ],
      imports: [MatSnackBarModule, NgIdleModule.forRoot(), TranslateModule.forRoot(), RouterTestingModule, ToastrModule.forRoot(), HttpClientTestingModule],
      declarations: [LessonPlanViewEditComponent],
      schemas: [NO_ERRORS_SCHEMA, CUSTOM_ELEMENTS_SCHEMA]});
    const getById = spyOn(TestBed.inject(ContentGenerationService), 'getLessonPlanById')
      .and.returnValue(of({ data: lessonPlan }));
    const fixture = TestBed.createComponent(LessonPlanViewEditComponent);
    fixture.detectChanges();
    tick(0); // populateViewAndDraft loads the plan on timer(0)
    return { component: fixture.componentInstance, getById };
  }

  it('selects the Documents tab when redirected after save (?tab=documents)', fakeAsync(() => {
    const { component, getById } = create({ tab: 'documents' });
    expect(getById).toHaveBeenCalledOnceWith('lesson-123');
    expect(component.mode).toBe('view');
    expect(component.activeTab()).toBe('Documents');
    discardPeriodicTasks();
  }));

  it('keeps the default tab for direct navigation to a saved plan', fakeAsync(() => {
    const { component } = create({});
    expect(component.activeTab()).toBe('Lesson Plan');
    discardPeriodicTasks();
  }));
});
