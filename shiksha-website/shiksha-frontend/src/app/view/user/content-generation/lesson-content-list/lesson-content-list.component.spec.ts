import { DatePipe } from '@angular/common';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed, fakeAsync, flush, tick } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { RouterTestingModule } from '@angular/router/testing';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { ClipboardService } from 'ngx-clipboard';
import { ToastrService } from 'ngx-toastr';
import { NEVER, Observable, of } from 'rxjs';

import enLabels from 'src/assets/i18n/en.json';
import knLabels from 'src/assets/i18n/kn.json';
import tgLabels from 'src/assets/i18n/tg.json';
import { HasPermissionDirective } from 'src/app/core/directives/has-permission.directive';
import { UmamiService } from 'src/app/shared/services/umami.service';
import { ContentGenerationService } from '../content-generation.service';
import { GENERATE_PERMISSION, GENERATE_PERMISSIONS, LessonContentListComponent } from './lesson-content-list.component';

const NEW_KEYS = [
  'Generate New Content',
  'Search Pre-Created Content',
  'Find content you have already created. This does not create new content.',
  'Generate Presentation',
  'Select Month',
];

// Each generate button and the permission that shows it.
const BUTTONS = {
  'generate-lesson-resource-btn': GENERATE_PERMISSION.lessonResource,
  'generate-lesson-plan-btn': GENERATE_PERMISSION.lessonPlan,
  'generate-presentation-btn': GENERATE_PERMISSION.presentation,
};

const ONE_CLASS = { board: 'CBSE', medium: 'english', class: 6, subject: 'science', name: 'Science', sem: 1 };

// Same shape as `_lessonLookupStage` projects: the board lives on the chapter.
const LESSON_CARD = {
  _id: 'rec1', isLesson: true, isCompleted: true, updatedAt: '2026-11-01T00:00:00.000Z',
  lesson: { _id: 'l1', class: 6, subTopics: ['Light'], subjects: { name: 'Science' }, chapter: { orderNumber: 1, topics: 'Light', board: 'CBSE' } },
};

describe('LessonContentListComponent generate vs search sections', () => {
  let service: { getAllList: jasmine.Spy; getPresentationJobs: jasmine.Spy };

  afterEach(() => localStorage.removeItem('userData'));

  // Uses the real UtilityService, so [hasPermission] and the board/medium/class grouping run for real.
  function render(
    permissions: string[] = GENERATE_PERMISSIONS,
    { classes = [] as object[], list = NEVER as Observable<unknown> } = {},
  ): ComponentFixture<LessonContentListComponent> {
    const grants = permissions.map((permission) => ({ permission, scopeType: 'SCHOOL', dep: 'school1' }));
    localStorage.setItem('userData', JSON.stringify({ permissions: grants, profiles: { teacher: { classes } } }));
    service = {
      getAllList: jasmine.createSpy('getAllList').and.returnValue(list),
      getPresentationJobs: jasmine.createSpy('getPresentationJobs').and.returnValue(NEVER),
    };
    TestBed.configureTestingModule({
      declarations: [LessonContentListComponent],
      imports: [FormsModule, RouterTestingModule, HasPermissionDirective, TranslateModule.forRoot()],
      providers: [
        DatePipe,
        { provide: ContentGenerationService, useValue: service },
        { provide: ToastrService, useValue: {} },
        { provide: ClipboardService, useValue: {} },
        { provide: UmamiService, useValue: {} },
      ],
      schemas: [NO_ERRORS_SCHEMA],
    });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', enLabels);
    translate.use('en');
    const fixture = TestBed.createComponent(LessonContentListComponent);
    fixture.detectChanges();
    return fixture;
  }

  const el = (root: HTMLElement, testId: string) => root.querySelector<HTMLElement>(`[data-testid="${testId}"]`)!;
  const text = (root: HTMLElement, testId: string) => el(root, testId).textContent!.replace(/\s+/g, ' ').trim();
  const shown = (e: HTMLElement) => e.style.display !== 'none';
  const inside = (container: HTMLElement, selector: string) => container.querySelector(selector);

  it('labels the two sections distinctly', () => {
    const root = render().nativeElement;
    expect(text(root, 'generate-new-content-heading')).toBe('Generate New Content');
    expect(text(root, 'search-pre-created-heading')).toBe('Search Pre-Created Content');
    expect(text(root, 'search-pre-created-description')).toContain('does not create new content');
  });

  it('translates every new string in kn and tg, not just copies English', () => {
    const locales: Record<string, unknown>[] = [enLabels, knLabels, tgLabels];
    const [en, kn, tg] = locales;
    for (const key of NEW_KEYS) {
      for (const [lang, labels] of [['en', en], ['kn', kn], ['tg', tg]] as const) {
        const value = labels[key];
        expect(typeof value).withContext(`${lang}: ${key}`).toBe('string');
        expect((value as string).trim()).withContext(`${lang}: ${key}`).not.toBe('');
      }
      expect(kn[key]).withContext(`kn: ${key}`).not.toBe(en[key]);
      expect(tg[key]).withContext(`tg: ${key}`).not.toBe(en[key]);
    }
  });

  it('names both sections for assistive tech', () => {
    const root = render().nativeElement;
    const generate = el(root, 'generate-new-content');
    const search = el(root, 'search-pre-created-content');
    const labelledBy = search.getAttribute('aria-labelledby');
    const describedBy = search.getAttribute('aria-describedby');

    expect(generate.getAttribute('aria-labelledby')).toBe('generate-new-content-heading');
    expect(labelledBy).toBe('search-pre-created-heading');
    expect(describedBy).toBe('search-pre-created-description');

    expect(root.querySelector('#generate-new-content-heading')).toBe(el(root, 'generate-new-content-heading'));
    expect(root.querySelector(`#${labelledBy}`)).toBe(el(root, 'search-pre-created-heading'));
    expect(root.querySelector(`#${describedBy}`)).toBe(el(root, 'search-pre-created-description'));
  });

  it('places the search section after the generate section', () => {
    const root = render().nativeElement;
    const generate = el(root, 'generate-new-content');
    const search = el(root, 'search-pre-created-content');
    expect(generate.compareDocumentPosition(search) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(generate.contains(el(root, 'content-search-input'))).toBeFalse();
  });

  it('keeps every generate button inside the generate section', () => {
    const generate = el(render().nativeElement, 'generate-new-content');
    for (const id of Object.keys(BUTTONS)) {
      expect(inside(generate, `[data-testid="${id}"]`)).withContext(id).not.toBeNull();
    }
  });

  it('keeps the search input, every filter, the results, pagination and the delete popup inside the search section', () => {
    const fixture = render(GENERATE_PERMISSIONS, { list: of({ data: [LESSON_CARD] }) });
    fixture.componentInstance.showDeletePopup = true;
    fixture.detectChanges();
    const search = el(fixture.nativeElement, 'search-pre-created-content');
    const ids = ['content-search-input', 'status-dropdown', 'type-dropdown', 'board-dropdown', 'medium-dropdown', 'class-dropdown', 'subject-dropdown', 'content-card'];
    for (const id of ids) {
      expect(inside(search, `[data-testid="${id}"]`)).withContext(id).not.toBeNull();
    }
    for (const selector of ['input[type="month"]', 'app-pagination', 'app-delete-detail']) {
      expect(inside(search, selector)).withContext(selector).not.toBeNull();
    }
  });

  it('keeps the empty state inside the search section', () => {
    const search = el(render(GENERATE_PERMISSIONS, { list: of({ data: [] }) }).nativeElement, 'search-pre-created-content');
    expect(inside(search, '[data-testid="no-items-message"]')).not.toBeNull();
  });

  it('shows the generate section and every button when all generate permissions are granted', () => {
    const root = render(GENERATE_PERMISSIONS).nativeElement;
    expect(shown(el(root, 'generate-new-content'))).toBeTrue();
    for (const id of Object.keys(BUTTONS)) {
      expect(shown(el(root, id))).withContext(id).toBeTrue();
    }
  });

  for (const [buttonId, permission] of Object.entries(BUTTONS)) {
    it(`shows the generate section and only ${buttonId} with just ${permission}`, () => {
      const root = render([permission]).nativeElement;
      expect(shown(el(root, 'generate-new-content'))).toBeTrue();
      for (const id of Object.keys(BUTTONS)) {
        expect(shown(el(root, id))).withContext(id).toBe(id === buttonId);
      }
    });
  }

  it('hides the generate section and the divider above search when no generate permission is granted', () => {
    const root = render([]).nativeElement;
    const search = el(root, 'search-pre-created-content');
    expect(shown(el(root, 'generate-new-content'))).toBeFalse();
    expect(shown(search)).toBeTrue();
    expect(search.classList).not.toContain('border-t');
  });

  it('draws the divider above search when the generate section is shown', () => {
    expect(el(render().nativeElement, 'search-pre-created-content').classList).toContain('border-t');
  });

  it('auto-selects board, medium, class and subject for a teacher with one class', () => {
    const fixture = render(GENERATE_PERMISSIONS, { classes: [ONE_CLASS] });
    expect(service.getAllList).toHaveBeenCalledWith(jasmine.objectContaining({
      selectedBoard: 'CBSE', selectedMedium: 'english', selectedClass: 6, selectedSubject: 'science',
    }));
    expect(fixture.componentInstance.subjectDropdownOptions.map((s: { subject: string }) => s.subject)).toEqual(['science']);
  });

  it('searches once with the final term, 1000 ms after the last keystroke', fakeAsync(() => {
    const fixture = render();
    service.getAllList.calls.reset();
    const input = el(fixture.nativeElement, 'content-search-input') as HTMLInputElement;
    const type = (value: string) => {
      input.value = value;
      input.dispatchEvent(new Event('input'));
    };
    type('li');
    tick(600);
    type('light');
    tick(999);
    expect(service.getAllList).not.toHaveBeenCalled();
    tick(1);
    expect(service.getAllList).toHaveBeenCalledOnceWith(jasmine.objectContaining({ searchTerm: 'light' }));
    flush();
  }));

  it('resets to page 1 and requests the selected type', () => {
    const fixture = render();
    service.getAllList.calls.reset();
    fixture.componentInstance.currentPage = 3;
    fixture.componentInstance.onTypeChange('lesson');
    expect(service.getAllList).toHaveBeenCalledWith(
      jasmine.objectContaining({ currentPage: 1, selectedType: 'lesson', isGenerated: 'false' }),
    );
  });
});
