import { DatePipe } from '@angular/common';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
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

// Sub-topics as the learning-outcomes endpoints can return them. ContentGenerationService.getSubtopics
// reduces the outcomes to text, so these go through the real HTTP call, not straight into the component.
const EMPTY_OUTCOMES: { name: string; subtopic: Record<string, unknown> }[] = [
  { name: 'an empty list', subtopic: { learningOutcomes: [] } },
  { name: 'an empty string', subtopic: { learningOutcomes: '' } },
  { name: 'null', subtopic: { learningOutcomes: null } },
  { name: 'no learningOutcomes field', subtopic: {} },
  { name: 'object items only', subtopic: { learningOutcomes: [{ id: 1, level: 'basic' }] } },
];
const WITH_OUTCOMES = { _id: 's-ok', isAll: false, subTopics: ['Reflection'], learningOutcomes: ['Explain the laws of reflection'] };
const SECOND_WITH_OUTCOMES = { _id: 's-2', isAll: false, subTopics: ['Mirrors'], learningOutcomes: ['Draw a ray diagram'] };

function setUp(url: string, permission: string) {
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
  spyOn(localStorage, 'getItem').and.returnValue(
    JSON.stringify({ profiles: { teacher: { classes: [] } }, permissions: [{ permission }] })
  );
  spyOnProperty(TestBed.inject(Router), 'url').and.returnValue(url);
  const scrollSpy = spyOn(HTMLElement.prototype, 'scrollIntoView');
  const fixture = TestBed.createComponent(LessonPlanResourceDetailsComponent);
  document.body.appendChild(fixture.nativeElement);
  fixture.detectChanges();
  return { fixture, component: fixture.componentInstance, scrollSpy, http: TestBed.inject(HttpTestingController) };
}

describe('LessonPlanResourceDetailsComponent (validation feedback)', () => {
  let fixture: ComponentFixture<LessonPlanResourceDetailsComponent>;
  let component: LessonPlanResourceDetailsComponent;
  let scrollSpy: jasmine.Spy;
  let http: HttpTestingController;

  beforeEach(() => {
    ({ fixture, component, scrollSpy, http } = setUp('/content-generation/lesson-plan', 'lesson-plan.generate'));
  });

  afterEach(() => fixture.nativeElement.remove());

  // The control a field's <label for> points to, found the way assistive technology finds it.
  function field(labelText: string): HTMLInputElement {
    const labels = Array.from(fixture.nativeElement.querySelectorAll('label[for]')) as HTMLLabelElement[];
    const label = labels.find((l) => l.textContent!.replace('*', '').trim() === labelText);
    expect(label).withContext(`label "${labelText}"`).toBeDefined();
    return document.getElementById(label!.htmlFor) as HTMLInputElement;
  }

  const describedError = (input: HTMLElement) => document.getElementById(input.getAttribute('aria-describedby') ?? '');
  const submitButton = (): HTMLButtonElement => fixture.nativeElement.querySelector('button[type="submit"]');
  const outcomesError = (): HTMLElement | null => fixture.nativeElement.querySelector('[data-testid="learning-outcomes-error"]');

  function fill(...names: string[]) {
    names.forEach((name) => component.lessonForm.get(name)!.setValue('x'));
    fixture.detectChanges();
  }

  function submit() {
    submitButton().click();
    fixture.detectChanges();
  }

  function loadSubtopics(subtopics: Record<string, unknown>[]) {
    component.onTopicSelected({ _id: 'c1' });
    http.expectOne((req) => req.url.endsWith('/master-lesson/learning-outcomes')).flush({ data: subtopics });
    fixture.detectChanges();
  }

  function pickSubtopic(index: number) {
    const option = component.subtopicsDropdownOptions[index];
    component.onsubTopicSelected(option);
    component.lessonForm.get('subtopics')!.setValue(option.label);
    fixture.detectChanges();
  }

  it('with every field empty, focuses only the first invalid field and links each error to its field', () => {
    submit();

    expect(document.activeElement).toBe(field('Board'));
    expect(scrollSpy).toHaveBeenCalledOnceWith({ block: 'center' });
    for (const name of ['Board', 'Medium', 'Class', 'Subject', 'Chapter', 'Sub-Topic']) {
      const input = field(name);
      expect(input.getAttribute('aria-invalid')).withContext(name).toBe('true');
      expect(describedError(input)?.textContent).withContext(name).toContain('is required');
    }
  });

  it('skips valid fields and the hidden template field, focusing the first visible invalid one', () => {
    fill('board', 'medium', 'class', 'subject');
    expect(component.lessonForm.get('template')!.invalid).toBeTrue(); // invalid, but not rendered with fewer than two templates

    submit();

    expect(document.activeElement).toBe(field('Chapter'));
    expect(field('Board').hasAttribute('aria-invalid')).toBeFalse();
  });

  it('focuses the template field once it is rendered and still empty', () => {
    fill('board', 'medium', 'class', 'subject');
    component.lpTemplatedownOptions = [{ model: 'A', value: ['t1'] }, { model: 'B', value: ['t2'] }];
    fixture.detectChanges();

    submit();

    expect(document.activeElement).toBe(field('Select Template'));
  });

  it('focuses a form-level message when the only missing value has no field on screen', () => {
    fill('board', 'medium', 'class', 'subject', 'topics');
    loadSubtopics([WITH_OUTCOMES, SECOND_WITH_OUTCOMES]);
    pickSubtopic(0);
    const generate = spyOn(component, 'generatePlan');

    submit(); // the template is required but hidden: there is only one (or no) template

    const message: HTMLElement = fixture.nativeElement.querySelector('[data-testid="lesson-form-error"]');
    expect(message.getAttribute('role')).toBe('alert');
    expect(document.activeElement).toBe(message);
    expect(generate).not.toHaveBeenCalled();
  });

  it('describes the videos error on the radio that receives focus', () => {
    fill('board', 'medium', 'class', 'subject', 'template', 'topics');
    loadSubtopics([WITH_OUTCOMES, SECOND_WITH_OUTCOMES]);
    pickSubtopic(0);
    component.lessonForm.get('videos')!.setValue(null);

    submit();

    const firstRadio = fixture.nativeElement.querySelector('input[type="radio"]') as HTMLInputElement;
    expect(document.activeElement).toBe(firstRadio);
    expect(firstRadio.getAttribute('aria-invalid')).toBe('true');
    expect(describedError(firstRadio)?.textContent).toContain('Please select if videos to include');
  });

  for (const shape of EMPTY_OUTCOMES) {
    it(`handles a sub-topic whose learning outcomes are ${shape.name}, and recovers when another is chosen`, () => {
      spyOn(console, 'warn');
      const generate = spyOn(component, 'generatePlan');
      fill('board', 'medium', 'class', 'subject', 'template', 'topics');
      loadSubtopics([{ _id: 's-empty', isAll: false, subTopics: ['Refraction'], ...shape.subtopic }, WITH_OUTCOMES]);

      expect(() => pickSubtopic(0)).not.toThrow();
      expect(outcomesError()).not.toBeNull();
      expect(submitButton().disabled).toBeFalse();

      submit();

      expect(outcomesError()!.getAttribute('role')).toBe('alert');
      expect(outcomesError()!.textContent).toContain('This sub-topic has no learning outcomes');
      expect(document.activeElement).toBe(outcomesError());
      expect(generate).not.toHaveBeenCalled();

      pickSubtopic(1);
      expect(outcomesError()).toBeNull();
      submit();
      expect(generate).toHaveBeenCalledTimes(1);
    });
  }

  it('lists only the text outcomes of a sub-topic that mixes text and object items', () => {
    const warn = spyOn(console, 'warn');
    fill('board', 'medium', 'class', 'subject', 'template', 'topics');
    loadSubtopics([{ _id: 's-mixed', isAll: false, subTopics: ['Lenses'], learningOutcomes: ['Explain refraction', { id: 7 }] }, WITH_OUTCOMES]);

    pickSubtopic(0);

    expect(component.learningOutcomes).toEqual(['Explain refraction']);
    expect(fixture.nativeElement.textContent).not.toContain('[object Object]');
    expect(warn).toHaveBeenCalled();
  });

  it('handles a single sub-topic without learning outcomes, which is picked automatically', () => {
    fill('board', 'medium', 'class', 'subject', 'template', 'topics');

    expect(() => loadSubtopics([{ _id: 's-only', isAll: false, subTopics: ['Refraction'], learningOutcomes: '' }])).not.toThrow();

    expect(component.lessonForm.get('subtopics')!.value).toBe('Refraction');
    expect(outcomesError()).not.toBeNull();
  });

  it('still generates when the form is complete, without moving focus', () => {
    const generate = spyOn(component, 'generatePlan');
    fill('board', 'medium', 'class', 'subject', 'template', 'topics');
    loadSubtopics([WITH_OUTCOMES, SECOND_WITH_OUTCOMES]);
    pickSubtopic(0);

    submit();

    expect(generate).toHaveBeenCalledTimes(1);
    expect(scrollSpy).not.toHaveBeenCalled();
  });

  it('takes the regenerate path after the outcomes are changed', () => {
    const regenerate = spyOn(component, 'generateNewPlan');
    const generate = spyOn(component, 'generatePlan');
    fill('board', 'medium', 'class', 'subject', 'template', 'topics');
    loadSubtopics([WITH_OUTCOMES, SECOND_WITH_OUTCOMES]);
    pickSubtopic(0);

    // No control in this template enables editing; this is the path an edit would take.
    component.combinedLearningOutcomes = '1. Explain the laws of reflection\n2. Compare plane and curved mirrors';
    component.splitLearningOutcomes();
    fixture.detectChanges();

    expect(component.generateNew).toBeTrue();
    expect(submitButton().textContent).toContain('Regenerate Lesson Plan');
    submit();
    expect(regenerate).toHaveBeenCalledTimes(1);
    expect(generate).not.toHaveBeenCalled();
  });

  it('keeps the button disabled while the outcomes are being edited', () => {
    component.isEditable = true;
    fixture.detectChanges();

    expect(submitButton().disabled).toBeTrue();
  });

  it('keeps the regenerate button disabled once the regeneration limit is reached', () => {
    fill('board', 'medium', 'class', 'subject', 'template', 'topics');
    loadSubtopics([WITH_OUTCOMES, SECOND_WITH_OUTCOMES]);
    pickSubtopic(0);
    component.regenerationLimitReached = true;
    component.combinedLearningOutcomes = '1. Compare plane and curved mirrors';
    component.splitLearningOutcomes();
    fixture.detectChanges();

    expect(submitButton().textContent).toContain('Regenerate Lesson Plan');
    expect(submitButton().disabled).toBeTrue();
  });
});

describe('LessonPlanResourceDetailsComponent (validation feedback, lesson resources)', () => {
  it('shows the missing-outcomes message on the resources form and still generates after recovery', () => {
    const { fixture, component } = setUp('/content-generation/lesson-resources', 'lesson-resource.generate');
    const http = TestBed.inject(HttpTestingController);
    const generate = spyOn(component, 'generatePlan');
    ['board', 'medium', 'class', 'subject', 'template', 'topics'].forEach((name) => component.lessonForm.get(name)!.setValue('x'));
    component.onTopicSelected({ _id: 'c1' });
    http.expectOne((req) => req.url.endsWith('/resource-plan/learning-outcomes'))
      .flush({ data: [{ _id: 's-empty', isAll: false, subTopics: ['Refraction'], learningOutcomes: null }, WITH_OUTCOMES] });
    const pick = (i: number) => {
      component.onsubTopicSelected(component.subtopicsDropdownOptions[i]);
      component.lessonForm.get('subtopics')!.setValue(component.subtopicsDropdownOptions[i].label);
      fixture.detectChanges();
    };
    const submit = () => (fixture.nativeElement.querySelector('button[type="submit"]') as HTMLButtonElement).click();

    pick(0);
    submit();
    expect(document.activeElement).toBe(fixture.nativeElement.querySelector('[data-testid="learning-outcomes-error"]'));
    expect(generate).not.toHaveBeenCalled();

    pick(1);
    submit();
    expect(generate).toHaveBeenCalledTimes(1);
    fixture.nativeElement.remove();
  });
});
