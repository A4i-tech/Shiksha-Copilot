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

// Sub-topics as the learning-outcomes API can return them: the field may be a list, empty, null or absent.
const OUTCOME_SHAPES: { name: string; subtopic: Record<string, unknown> }[] = [
  { name: 'an empty list', subtopic: { learningOutcomes: [] } },
  { name: 'an empty string', subtopic: { learningOutcomes: '' } },
  { name: 'null', subtopic: { learningOutcomes: null } },
  { name: 'no learningOutcomes field', subtopic: {} },
];
const WITH_OUTCOMES = { _id: 's-ok', isAll: false, subTopics: ['Reflection'], learningOutcomes: ['Explain the laws of reflection'] };

for (const lessonType of [
  { url: '/content-generation/lesson-plan', permission: 'lesson-plan.generate' },
  { url: '/content-generation/lesson-resources', permission: 'lesson-resource.generate' },
]) {
  describe(`LessonPlanResourceDetailsComponent (validation feedback, ${lessonType.url})`, () => {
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
      spyOn(localStorage, 'getItem').and.returnValue(
        JSON.stringify({ profiles: { teacher: { classes: [] } }, permissions: [{ permission: lessonType.permission }] })
      );
      spyOnProperty(TestBed.inject(Router), 'url').and.returnValue(lessonType.url);
      scrollSpy = spyOn(HTMLElement.prototype, 'scrollIntoView');
      fixture = TestBed.createComponent(LessonPlanResourceDetailsComponent);
      component = fixture.componentInstance;
      document.body.appendChild(fixture.nativeElement);
      fixture.detectChanges();
    });

    afterEach(() => fixture.nativeElement.remove());

    /** The control a field's <label> points to: found the way assistive technology finds it, not through ng-select's markup. */
    function field(labelText: string): HTMLInputElement {
      const labels = Array.from(fixture.nativeElement.querySelectorAll('label[for]')) as HTMLLabelElement[];
      const label = labels.find((l) => l.textContent!.replace('*', '').trim() === labelText);
      expect(label).withContext(`label "${labelText}"`).toBeDefined();
      return document.getElementById(label!.htmlFor) as HTMLInputElement;
    }

    function describedError(input: HTMLElement): HTMLElement | null {
      const id = input.getAttribute('aria-describedby');
      return id ? document.getElementById(id) : null;
    }

    function fill(...names: string[]) {
      names.forEach((name) => component.lessonForm.get(name)!.setValue('x'));
      fixture.detectChanges();
    }

    /** Loads sub-topics the way the learning-outcomes API response is handled, then picks one as the dropdown would. */
    function chooseSubtopic(raw: Record<string, unknown>[], index: number) {
      component.setSubtopicDropdownOptions(raw);
      const option = component.subtopicsDropdownOptions[index];
      component.onsubTopicSelected(option);
      component.lessonForm.get('subtopics')!.setValue(option.label);
      fixture.detectChanges();
    }

    const outcomesError = (): HTMLElement | null => fixture.nativeElement.querySelector('[data-testid="learning-outcomes-error"]');

    it('keeps the submit button enabled when learning outcomes are empty', () => {
      component.learningOutcomes = [];
      fixture.detectChanges();

      const button: HTMLButtonElement = fixture.nativeElement.querySelector('button[type="submit"]');
      expect(button.disabled).toBeFalse();
    });

    it('with every field empty, focuses only the first invalid field and links each error to its field', () => {
      component.on_form_submit();

      const board = field('Board');
      expect(document.activeElement).toBe(board);
      expect(scrollSpy).toHaveBeenCalledOnceWith({ block: 'center' });
      for (const name of ['Board', 'Medium', 'Class', 'Subject', 'Chapter', 'Sub-Topic']) {
        const input = field(name);
        expect(input.getAttribute('aria-invalid')).withContext(name).toBe('true');
        expect(describedError(input)?.textContent).withContext(name).toContain('is required');
      }
    });

    it('skips valid fields and a hidden template field, focusing the first visible invalid one', () => {
      fill('board', 'medium', 'class', 'subject');
      expect(component.lessonForm.get('template')!.invalid).toBeTrue(); // invalid, but not rendered with fewer than two templates

      component.on_form_submit();

      expect(document.activeElement).toBe(field('Chapter'));
      expect(field('Board').hasAttribute('aria-invalid')).toBeFalse();
    });

    it('focuses the template field once it is rendered and still empty', () => {
      fill('board', 'medium', 'class', 'subject');
      component.lpTemplatedownOptions = [{ model: 'A', value: ['t1'] }, { model: 'B', value: ['t2'] }];
      fixture.detectChanges();

      component.on_form_submit();

      expect(document.activeElement).toBe(field('Select Template'));
    });

    for (const shape of OUTCOME_SHAPES) {
      it(`handles a sub-topic whose learning outcomes are ${shape.name}, and recovers when another is chosen`, () => {
        const generate = spyOn(component, 'generatePlan');
        fill('board', 'medium', 'class', 'subject', 'template', 'topics');
        const empty = { _id: 's-empty', isAll: false, subTopics: ['Refraction'], ...shape.subtopic };

        expect(() => chooseSubtopic([empty, WITH_OUTCOMES], 0)).not.toThrow();
        expect(outcomesError()).not.toBeNull();

        component.on_form_submit();

        expect(outcomesError()!.getAttribute('role')).toBe('alert');
        expect(outcomesError()!.textContent).toContain('This sub-topic has no learning outcomes');
        expect(document.activeElement).toBe(outcomesError());
        expect(generate).not.toHaveBeenCalled();

        chooseSubtopic([empty, WITH_OUTCOMES], 1);
        expect(outcomesError()).toBeNull();
        component.on_form_submit();
        expect(generate).toHaveBeenCalledTimes(1);
      });
    }

    it('handles a single sub-topic without learning outcomes, which is picked automatically', () => {
      fill('board', 'medium', 'class', 'subject', 'template', 'topics');

      expect(() => component.setSubtopicDropdownOptions([{ _id: 's-only', isAll: false, subTopics: ['Refraction'], learningOutcomes: '' }])).not.toThrow();
      fixture.detectChanges();

      expect(component.lessonForm.get('subtopics')!.value).toBe('Refraction');
      expect(outcomesError()).not.toBeNull();
    });

    it('still generates when the form is complete, without moving focus', () => {
      const generate = spyOn(component, 'generatePlan');
      fill('board', 'medium', 'class', 'subject', 'template', 'topics');
      chooseSubtopic([WITH_OUTCOMES, { ...WITH_OUTCOMES, _id: 's-2' }], 0);

      component.on_form_submit();

      expect(generate).toHaveBeenCalledTimes(1);
      expect(scrollSpy).not.toHaveBeenCalled();
    });

    it('still takes the regenerate path when the outcomes were changed', () => {
      const regenerate = spyOn(component, 'generateNewPlan');
      const generate = spyOn(component, 'generatePlan');
      fill('board', 'medium', 'class', 'subject', 'template', 'topics');
      chooseSubtopic([WITH_OUTCOMES, { ...WITH_OUTCOMES, _id: 's-2' }], 0);
      component.generateNew = true;

      component.on_form_submit();

      expect(regenerate).toHaveBeenCalledTimes(1);
      expect(generate).not.toHaveBeenCalled();
    });
  });
}
