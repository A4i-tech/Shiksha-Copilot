import { CommonModule } from '@angular/common';
import { AfterViewInit, Component, EventEmitter, forwardRef, Input, OnChanges, OnDestroy, Output, SimpleChanges, ViewChild } from '@angular/core';
import { ControlValueAccessor, FormControl, NG_VALUE_ACCESSOR, ReactiveFormsModule } from '@angular/forms';
import { NgSelectComponent, NgSelectModule } from '@ng-select/ng-select';
import { TranslateModule } from '@ngx-translate/core';
import { Subscription } from 'rxjs';
import { DropDownConfig, DropdownValue } from '../../interfaces/dropdown.interface';

@Component({
  selector: 'app-dropdown',
  standalone: true,
  imports: [CommonModule, NgSelectModule, ReactiveFormsModule, TranslateModule],
  templateUrl: './dropdown.component.html',
  styleUrls: ['./dropdown.component.scss'],
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => DropdownComponent), multi: true }],
})
export class DropdownComponent implements OnChanges, AfterViewInit, OnDestroy, ControlValueAccessor {
  private static nextId = 0;
  readonly inputId = `dropdown-${DropdownComponent.nextId++}`;
  readonly errorId = `${this.inputId}-error`;
  private readonly internalControl = new FormControl<DropdownValue | DropdownValue[] | null>(null);

  @Input() dropDownValues: Record<string, unknown>[] = [];
  @Input() dropDownCtrl?: FormControl;
  @Input() config!: DropDownConfig;
  @Input() submitted = false;
  @Input() mode = '';
  @ViewChild(NgSelectComponent) select!: NgSelectComponent;

  @Output() valueChange = new EventEmitter<unknown>();
  @Output() valueUpdate = new EventEmitter<DropdownValue | DropdownValue[] | null>();

  onChange: (value: DropdownValue | DropdownValue[] | null) => void = () => {};
  onTouched: () => void = () => {};

  private viewReady = false;
  private statusChanges?: Subscription;

  /** Only the required error has a message, so only then is the field described by it. */
  get showError(): boolean {
    return this.submitted && this.control.invalid && !!this.control.errors?.['required'];
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['dropDownCtrl']) this.watchControl();
    this.syncAria();
  }

  ngAfterViewInit(): void {
    this.select.searchInput.nativeElement.autocomplete = 'new-password';
    this.viewReady = true;
    this.watchControl();
    this.syncAria();
  }

  ngOnDestroy(): void {
    this.statusChanges?.unsubscribe();
  }

  private watchControl(): void {
    this.statusChanges?.unsubscribe();
    this.statusChanges = this.control.statusChanges.subscribe(() => this.syncAria());
  }

  // ng-select renders the input that takes focus and offers no binding for these attributes, so they are
  // set on it directly, and only when `submitted` or the control's validity changes.
  private syncAria(): void {
    if (!this.viewReady) return;
    const input: HTMLInputElement = this.select.searchInput.nativeElement;
    this.setAttr(input, 'aria-invalid', this.submitted && this.control.invalid ? 'true' : null);
    this.setAttr(input, 'aria-describedby', this.showError ? this.errorId : null);
  }

  private setAttr(el: HTMLElement, name: string, value: string | null): void {
    if (el.getAttribute(name) === value) return;
    if (value === null) el.removeAttribute(name);
    else el.setAttribute(name, value);
  }

  get control(): FormControl { return this.dropDownCtrl ?? this.internalControl; }
  get labelText(): string { return this.config.fieldName || this.config.labelTxt || this.config.placeHolderTxt; }
  get selectedItem(): DropdownValue | DropdownValue[] | null { return this.control.value; }
  set selectedItem(value: DropdownValue | DropdownValue[] | null) { this.control.setValue(value, { emitEvent: false }); }

  writeValue(value: DropdownValue | DropdownValue[] | null): void { this.internalControl.setValue(value, { emitEvent: false }); }
  registerOnChange(fn: (value: DropdownValue | DropdownValue[] | null) => void): void { this.onChange = fn; }
  registerOnTouched(fn: () => void): void { this.onTouched = fn; }

  setDisabledState(disabled: boolean): void {
    if (disabled) this.internalControl.disable({ emitEvent: false });
    else this.internalControl.enable({ emitEvent: false });
  }

  valueSelected(selectedOption: unknown): void {
    this.emit(this.control.value, selectedOption);
  }

  toggleSelectAll(event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    const value = checked ? this.allValues() : [];
    this.control.setValue(value);
    this.emit(value, value);
  }

  isSelectAll(): boolean {
    return this.control.value?.length === this.dropDownValues.length;
  }

  private emit(value: DropdownValue | DropdownValue[] | null, selectedOption: unknown): void {
    this.onChange(value);
    this.valueChange.emit(selectedOption);
    this.valueUpdate.emit(value);
  }

  private allValues(): DropdownValue[] {
    const valueKey = this.config.selectAllValue || this.config.bindValue;
    if (!valueKey) return this.dropDownValues as unknown as DropdownValue[];
    return this.dropDownValues.map((option) => option[valueKey] as DropdownValue);
  }
}
