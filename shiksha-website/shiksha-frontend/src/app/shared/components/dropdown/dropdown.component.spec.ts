import { FormControl, Validators } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DropdownComponent } from './dropdown.component';

describe('DropdownComponent', () => {
  let component: DropdownComponent;
  let fixture: ComponentFixture<DropdownComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [TranslateModule.forRoot(), DropdownComponent]
    });
    fixture = TestBed.createComponent(DropdownComponent);
    component = fixture.componentInstance;
    component.config = { isBackground: false, placeHolderTxt: 'Test' };
    component.dropDownCtrl = new FormControl();
    fixture.detectChanges();
    document.body.appendChild(fixture.nativeElement);
  });

  afterEach(() => fixture.nativeElement.remove());

  /** The input the field's <label for> points to, as assistive technology finds it. */
  const labelledInput = (): HTMLInputElement => document.getElementById(component.inputId) as HTMLInputElement;

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('describes the required error on the focusable input once submitted', () => {
    component.dropDownCtrl = new FormControl(null, Validators.required);
    fixture.detectChanges();
    const input: HTMLInputElement = labelledInput();
    expect(input.hasAttribute('aria-invalid')).toBeFalse();

    component.submitted = true;
    fixture.detectChanges();

    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe(component.inputId + '-error');
    expect(fixture.nativeElement.querySelector('#' + component.inputId + '-error')).not.toBeNull();
  });

  it('clears the error description once the value is valid', () => {
    component.dropDownCtrl = new FormControl(null, Validators.required);
    component.submitted = true;
    fixture.detectChanges();
    component.dropDownCtrl.setValue('x');
    fixture.detectChanges();

    const input: HTMLInputElement = labelledInput();
    expect(input.hasAttribute('aria-invalid')).toBeFalse();
    expect(input.hasAttribute('aria-describedby')).toBeFalse();
  });

  it('shows a visible focus ring when its input is focused, including focus moved by code', () => {
    const container: HTMLElement = fixture.nativeElement.querySelector('.ng-select-container');
    const ring = () => getComputedStyle(container).boxShadow;
    expect(ring()).not.toContain('rgb(21, 101, 192)');

    labelledInput().focus();
    fixture.detectChanges();

    expect(document.activeElement).toBe(labelledInput());
    expect(ring()).toContain('rgb(21, 101, 192) 0px 0px 0px 2px');
    expect(getComputedStyle(container).borderTopColor).toBe('rgb(21, 101, 192)');

    labelledInput().blur();
    fixture.detectChanges();
    expect(ring()).not.toContain('rgb(21, 101, 192)');
  });
});
