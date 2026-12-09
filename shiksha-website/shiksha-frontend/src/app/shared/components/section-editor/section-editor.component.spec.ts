import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { TranslateModule } from '@ngx-translate/core';
import { PlainTextSection, Section, SectionFormat, blankSection } from '../../utility/section-content.util';
import { RichTextEditorComponent } from '../rich-text-editor/rich-text-editor.component';
import { SectionEditorComponent } from './section-editor.component';

describe('SectionEditorComponent', () => {
  let fixture: ComponentFixture<SectionEditorComponent>;

  function show(outputFormat: SectionFormat): Section {
    const section = blankSection({ id: 's', title: 'S', outputFormat });
    fixture.componentRef.setInput('section', section);
    fixture.detectChanges();
    return section;
  }

  const count = (testId: string) => fixture.nativeElement.querySelectorAll(`[data-testid="${testId}"]`).length;
  const click = (testId: string) => {
    fixture.nativeElement.querySelector(`[data-testid="${testId}"]`).click();
    fixture.detectChanges();
  };

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [TranslateModule.forRoot(), SectionEditorComponent] });
    fixture = TestBed.createComponent(SectionEditorComponent);
  });

  it('renders only the block of its format', () => {
    (['plain_text', 'json_5E_checklist', 'json_1', 'json_2', 'json_3'] as SectionFormat[]).forEach((format) => {
      show(format);
      expect(count(`editor-${format}`)).toBe(1);
      expect(fixture.nativeElement.querySelectorAll('[data-testid^="editor-"]').length).toBe(1);
    });
  });

  it('adds and removes an activity', () => {
    show('json_3');
    expect(count('remove-activity')).toBe(0);
    click('add-activity');
    expect(count('activity')).toBe(2);
    click('remove-activity');
    expect(count('activity')).toBe(1);
  });

  it('changes the section when the rich text editor emits a new value', () => {
    const section = show('plain_text') as PlainTextSection;

    fixture.debugElement.query(By.directive(RichTextEditorComponent)).componentInstance.valueChange.emit('Ask why a puddle dries.');

    expect(section.content).toBe('Ask why a puddle dries.');
  });

  it('adds a question with four options', () => {
    show('json_1');
    click('add-mcq');
    const firstLevel: HTMLElement = fixture.nativeElement.querySelector('[data-testid="editor-json_1"] > div');
    const mcqs = firstLevel.querySelectorAll('[data-testid="mcq"]');
    expect(mcqs.length).toBe(2);
    expect(mcqs[1].querySelectorAll('input').length).toBe(4);
  });

  it('removes a question', () => {
    show('json_1');
    click('add-mcq');
    expect(count('mcq')).toBe(4);
    click('remove-mcq');
    expect(count('mcq')).toBe(3);
  });

  it('adds and removes an assessment question', () => {
    show('json_1');
    expect(count('remove-assessment')).toBe(0);
    click('add-assessment');
    expect(count('assessment')).toBe(4);
    click('remove-assessment');
    expect(count('assessment')).toBe(3);
  });

  it('adds and removes a scenario', () => {
    show('json_2');
    click('add-scenario');
    expect(count('scenario')).toBe(4);
    click('remove-scenario');
    expect(count('scenario')).toBe(3);
  });

  it('starts an empty section in edit mode, and Save and Edit toggle the view', () => {
    show('json_3');
    const fieldset = () => fixture.nativeElement.querySelector('fieldset') as HTMLFieldSetElement;
    expect(count('save-section')).toBe(1);
    expect(fieldset().disabled).toBeFalse();

    click('save-section');
    expect(count('edit-section')).toBe(1);
    expect(fieldset().disabled).toBeTrue();

    click('edit-section');
    expect(count('save-section')).toBe(1);
    expect(fieldset().disabled).toBeFalse();
  });

  it('shows a filled plain text section as rendered markdown, with the editor only after Edit', () => {
    const section = blankSection({ id: 's', title: 'S', outputFormat: 'plain_text' }) as PlainTextSection;
    section.content = 'Ask **why** the puddle dries.';
    fixture.componentRef.setInput('section', section);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('[data-testid="plain-text-view"] strong').textContent).toBe('why');
    expect(fixture.nativeElement.querySelector('app-rich-text-editor')).toBeNull();

    click('edit-section');
    expect(fixture.nativeElement.querySelector('app-rich-text-editor')).not.toBeNull();
  });
});
