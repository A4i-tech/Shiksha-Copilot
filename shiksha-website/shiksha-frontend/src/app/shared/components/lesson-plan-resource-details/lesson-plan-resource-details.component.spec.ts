import { DatePipe } from '@angular/common';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { NgIdleModule } from '@ng-idle/core';
import { TranslateModule } from '@ngx-translate/core';
import { ToastrModule } from 'ngx-toastr';

import { LessonPlanResourceDetailsComponent } from './lesson-plan-resource-details.component';

describe('LessonPlanResourceDetailsComponent (curator chapters)', () => {
  const chapter = (board: string, standard: number, subjectName: string) => ({
    board,
    medium: 'english',
    standard,
    subject: [{ subjectName }],
  });

  function curatorClasses(chapters: any[]): any[] {
    TestBed.configureTestingModule({
      imports: [
        RouterTestingModule,
        HttpClientTestingModule,
        ToastrModule.forRoot(),
        TranslateModule.forRoot(),
        NgIdleModule.forRoot(),
        LessonPlanResourceDetailsComponent,
      ],
      providers: [DatePipe],
    });
    const component = TestBed.createComponent(LessonPlanResourceDetailsComponent).componentInstance;
    return component['curatorClasses'](chapters);
  }

  it('lists one entry for each board, medium, class and subject, whatever the number of chapters', () => {
    const entries = curatorClasses([
      chapter('CBSE', 8, 'Science'),
      chapter('CBSE', 8, 'Science'),
      chapter('CBSE', 9, 'Science'),
      chapter('ICSE', 8, 'Science'),
      chapter('CBSE', 8, 'Maths'),
    ]);

    expect(entries.map((entry) => `${entry.board}|${entry.class}|${entry.subject}`)).toEqual([
      'CBSE|8|Science',
      'CBSE|9|Science',
      'ICSE|8|Science',
      'CBSE|8|Maths',
    ]);
  });
});

describe('LessonPlanResourceDetailsComponent (curator mode)', () => {
  let component: LessonPlanResourceDetailsComponent;
  let navigateSpy: jasmine.Spy;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [
        RouterTestingModule,
        HttpClientTestingModule,
        ToastrModule.forRoot(),
        TranslateModule.forRoot(),
        NgIdleModule.forRoot(),
        LessonPlanResourceDetailsComponent,
      ],
      providers: [DatePipe, { provide: ActivatedRoute, useValue: { snapshot: { data: { curatorMode: true } } } }],
    });
    navigateSpy = spyOn(TestBed.inject(Router), 'navigate');
    component = TestBed.createComponent(LessonPlanResourceDetailsComponent).componentInstance;
    component['lessonType'] = '/curation/lesson-plan';
    component.initializeForm();
    component.onTopicSelected({ _id: 'c1', subTopics: ['A', 'B'] });
  });

  it('lists the subtopics of the chosen chapter as options', () => {
    expect(component.subtopicsDropdownOptions).toEqual([
      { label: 'A', value: 'A' },
      { label: 'B', value: 'B' },
    ]);
  });

  it('opens the new plan form of the chosen subtopic', () => {
    component.onsubTopicSelected({ value: 'A' });

    expect(navigateSpy).toHaveBeenCalledWith(['/curation/chapters', 'c1', 'lesson-plans', 'new'], { queryParams: { subTopic: 'A' } });
  });
});

describe('LessonPlanResourceDetailsComponent (validation feedback)', () => {
  let fixture: ComponentFixture<LessonPlanResourceDetailsComponent>;
  let component: LessonPlanResourceDetailsComponent;
  let scrollSpy: jasmine.Spy;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [
        RouterTestingModule,
        HttpClientTestingModule,
        ToastrModule.forRoot(),
        TranslateModule.forRoot(),
        NgIdleModule.forRoot(),
        LessonPlanResourceDetailsComponent,
      ],
      providers: [DatePipe],
    });
    spyOn(localStorage, 'getItem').and.returnValue(JSON.stringify({ profiles: { teacher: { classes: [] } }, permissions: [{ permission: 'lesson-plan.generate' }] }));
    spyOnProperty(TestBed.inject(Router), 'url').and.returnValue('/content-generation/lesson-plan');
    scrollSpy = spyOn(HTMLElement.prototype, 'scrollIntoView');
    fixture = TestBed.createComponent(LessonPlanResourceDetailsComponent);
    component = fixture.componentInstance;
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
  });

  afterEach(() => fixture.nativeElement.remove());

  function fillForm() {
    ['board', 'medium', 'class', 'subject', 'template', 'topics', 'subtopics'].forEach((name) =>
      component.lessonForm.get(name)!.setValue('x')
    );
  }

  it('keeps the submit button enabled when learning outcomes are empty', () => {
    component.learningOutcomes = [];
    fixture.detectChanges();

    const button: HTMLButtonElement = fixture.nativeElement.querySelector('button[type="submit"]');
    expect(button.disabled).toBeFalse();
  });

  it('on an empty submit, shows errors and moves focus to the first invalid field', () => {
    component.on_form_submit();

    const firstInput = fixture.nativeElement.querySelector('ng-select input') as HTMLInputElement;
    expect(document.activeElement).toBe(firstInput);
    expect(scrollSpy).toHaveBeenCalledWith({ block: 'center' });
    expect(firstInput.getAttribute('aria-invalid')).toBe('true');
    const errorId = firstInput.getAttribute('aria-describedby')!;
    expect(fixture.nativeElement.querySelector('#' + errorId).textContent).toContain('is required');
  });

  it('says what is missing when the chosen sub-topic has no learning outcomes', () => {
    const generate = spyOn(component, 'generatePlan');
    fillForm();
    component.onsubTopicSelected({ value: 's1', learningOutcomes: [] });

    component.on_form_submit();

    const error: HTMLElement = fixture.nativeElement.querySelector('[data-testid="learning-outcomes-error"]');
    expect(error.getAttribute('role')).toBe('alert');
    expect(error.textContent).toContain('This sub-topic has no learning outcomes');
    expect(document.activeElement).toBe(error);
    expect(generate).not.toHaveBeenCalled();
  });

  it('still generates when the form is complete', () => {
    const generate = spyOn(component, 'generatePlan');
    fillForm();
    component.onsubTopicSelected({ value: 's1', learningOutcomes: ['Explain photosynthesis'] });

    component.on_form_submit();

    expect(generate).toHaveBeenCalled();
    expect(scrollSpy).not.toHaveBeenCalled();
  });
});
