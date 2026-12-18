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
    fixture.componentRef.setInput('config', { isBackground: false, placeHolderTxt: 'Test' });
    fixture.componentRef.setInput('dropDownCtrl', new FormControl(null, Validators.required));
    fixture.detectChanges();
    document.body.appendChild(fixture.nativeElement);
  });

  afterEach(() => fixture.nativeElement.remove());

  // The input the field's <label for> points to, as assistive technology finds it.
  const labelledInput = (): HTMLInputElement => document.getElementById(component.inputId) as HTMLInputElement;
  const container = (): HTMLElement => fixture.nativeElement.querySelector('.ng-select-container');

  // The theme's --primary-100, resolved to the colour the browser computes, so a palette change does not break the test.
  function themeFocusColour(): string {
    const probe = document.createElement('span');
    probe.style.color = 'var(--primary-100)';
    document.body.appendChild(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
  }

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('describes the required error on the focusable input once submitted', () => {
    const input = labelledInput();
    expect(input.hasAttribute('aria-invalid')).toBeFalse();

    fixture.componentRef.setInput('submitted', true);
    fixture.detectChanges();

    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe(component.errorId);
    expect(document.getElementById(component.errorId)!.textContent).toContain('is required');
  });

  it('clears the error description once the value is valid', () => {
    fixture.componentRef.setInput('submitted', true);
    fixture.detectChanges();

    component.control.setValue('x');
    fixture.detectChanges();

    expect(labelledInput().hasAttribute('aria-invalid')).toBeFalse();
    expect(labelledInput().hasAttribute('aria-describedby')).toBeFalse();
    expect(document.getElementById(component.errorId)).toBeNull();
  });

  it('marks a non-required error invalid without pointing at a message it does not have', () => {
    fixture.componentRef.setInput('dropDownCtrl', new FormControl('x', () => ({ notAllowed: true })));
    fixture.componentRef.setInput('submitted', true);
    fixture.detectChanges();

    expect(labelledInput().getAttribute('aria-invalid')).toBe('true');
    expect(labelledInput().hasAttribute('aria-describedby')).toBeFalse();
    expect(document.getElementById(component.errorId)).toBeNull();
  });

  it('follows validity changes made outside change detection, such as setErrors', () => {
    fixture.componentRef.setInput('submitted', true);
    component.control.setValue('x');
    fixture.detectChanges();
    expect(labelledInput().hasAttribute('aria-invalid')).toBeFalse();

    component.control.setErrors({ required: true });

    expect(labelledInput().getAttribute('aria-invalid')).toBe('true');
  });

  it('shows the theme focus ring when its input is focused, including focus moved by code', () => {
    const ring = `${themeFocusColour()} 0px 0px 0px 2px`;
    expect(getComputedStyle(container()).boxShadow).not.toContain(ring);

    labelledInput().focus();
    fixture.detectChanges();

    expect(document.activeElement).toBe(labelledInput());
    expect(getComputedStyle(container()).boxShadow).toContain(ring);
    expect(getComputedStyle(container()).borderTopColor).toBe(themeFocusColour());

    labelledInput().blur();
    fixture.detectChanges();
    expect(getComputedStyle(container()).boxShadow).not.toContain(ring);
  });

  it('keeps the focus ring while the list is open', () => {
    fixture.componentRef.setInput('dropDownValues', [{ name: 'One', value: 1 }]);
    fixture.detectChanges();
    labelledInput().focus();
    component.select.open();
    fixture.detectChanges();

    expect(component.select.isOpen).toBeTrue();
    expect(document.activeElement).toBe(labelledInput());
    expect(getComputedStyle(container()).boxShadow).toContain(`${themeFocusColour()} 0px 0px 0px 2px`);
  });
});
