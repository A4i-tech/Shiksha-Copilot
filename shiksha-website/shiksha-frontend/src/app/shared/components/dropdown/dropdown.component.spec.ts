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
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('describes the required error on the focusable input once submitted', () => {
    component.dropDownCtrl = new FormControl(null, Validators.required);
    fixture.detectChanges();
    const input: HTMLInputElement = fixture.nativeElement.querySelector('ng-select input');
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

    const input: HTMLInputElement = fixture.nativeElement.querySelector('ng-select input');
    expect(input.hasAttribute('aria-invalid')).toBeFalse();
    expect(input.hasAttribute('aria-describedby')).toBeFalse();
  });
});
