import { ChangeDetectorRef, Component, ElementRef, OnDestroy, OnInit } from '@angular/core';
import {
  FormGroup,
  FormBuilder,
  AbstractControl,
  FormControl,
  Validators,
  ReactiveFormsModule,
  FormsModule,
} from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { UtilityService } from 'src/app/core/services/utility.service';
import { ContentGenerationService, SubtopicOutcomes } from 'src/app/view/user/content-generation/content-generation.service';
import { DropDownConfig } from '../../interfaces/dropdown.interface';
import { ModalService } from '../modal/modal.service';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { CommonModule } from '@angular/common';
import { DropdownComponent } from '../dropdown/dropdown.component';
import { Observable } from 'rxjs';
import { DeleteDetailComponent, DeleteDetailConfig } from '../delete-detail/delete-detail.component';
import { HttpParams } from '@angular/common/http';
import { HasPermissionDirective } from 'src/app/core/directives/has-permission.directive';
import { CURATION_URL } from 'src/app/view/curator/curation-routes';
import { IdleService } from '../../services/idle.service';

export interface LessonTypeConfig {
  [key: string]: {
    type: string;
    inspectUrl: string;
  };
}

/** A sub-topic as offered in the Sub-Topic dropdown. */
export type SubtopicOption = {
  label: string;
  value: string;
  learningOutcomes: string[];
  isAll: boolean;
  subTopics: string[];
};

@Component({
  selector: 'app-lesson-plan-resource-details',
  templateUrl: './lesson-plan-resource-details.component.html',
  styleUrls: ['./lesson-plan-resource-details.component.scss'],
  standalone: true,
  imports: [
    TranslateModule,
    CommonModule,
    ReactiveFormsModule,
    DropdownComponent,
    DeleteDetailComponent,
    FormsModule,
    HasPermissionDirective,
  ],
})
export class LessonPlanResourceDetailsComponent implements OnInit, OnDestroy {
  showConfirmPopup!: boolean;
  heading: string = 'Confirm';
  confirmText: string =
    'Selected combination does not include videos. Do you want to continue ?';
  lessonType!: string;
  lessonForm!: FormGroup;
  lessonSubscriber!: Observable<any>;
  submitted: boolean = false;
  radioBtn: any = [
    { value: true, name: 'Yes' },
    { value: false, name: 'No' },
  ];
  isEditable: boolean = false;

  classDropdownOptions: any[] = [];
  subjectDropdownOptions: any[] = [];
  topicsDropdownOptions: any[] = [];
  subtopicsDropdownOptions: any[] = [];
  mediumDropdownOptions: any[] = [];
  boardDropdownOptions: any[] = [];
  lpTemplatedownOptions: any[] = [];

  mediumDropdownconfig: DropDownConfig = {
    isBackground: true,
    placeHolderTxt: 'Medium',
    fieldName: 'Medium',
    bindLabel: 'medium',
    bindValue: 'medium',
    required: true,
  };

  boardDropdownconfig: DropDownConfig = {
    isBackground: true,
    placeHolderTxt: 'Board',
    fieldName: 'Board',
    bindLabel: 'board',
    bindValue: 'board',
    required: true,
  };

  classDropdownconfig: DropDownConfig = {
    isBackground: true,
    placeHolderTxt: 'Class',
    fieldName: 'Class',
    bindLabel: 'class',
    bindValue: 'class',
    required: true,
  };

  semesterDropdownconfig: DropDownConfig = {
    isBackground: true,
    placeHolderTxt: 'Semester1',
    fieldName: 'Semester',
    bindLabel: 'semester',
    bindValue: 'semester',
    required: true,
  };

  subjectDropdownconfig: DropDownConfig = {
    isBackground: true,
    placeHolderTxt: 'Subject',
    fieldName: 'Subject',
    bindLabel: 'displayName',
    bindValue: 'subject',
    required: true,
  };

  lpTemplatedownconfig: DropDownConfig = {
    isBackground: true,
    placeHolderTxt: 'Select Template',
    fieldName: 'Select Template',
    bindLabel: 'model',
    bindValue: 'value',
    required: true,
    clearableOff:true,
  };

  topicsDropdownconfig: DropDownConfig = {
    isBackground: true,
    placeHolderTxt: 'Select Chapter',
    fieldName: 'Chapter',
    bindLabel: 'displayValue',
    bindValue: 'displayValue',
    required: true,
  };

  subtopicsDropdownconfig: DropDownConfig = {
    isBackground: true,
    placeHolderTxt: 'Select Subtopic',
    fieldName: 'Sub-Topic',
    bindLabel: 'label',
    bindValue: 'label',
    required: true,
  };

  teachingModels = ['model-1', 'model-2', 'model-3'];

  checkboxOptions = [
    { value: 'beginner', label: 'Beginner', checked: true },
    { value: 'intermediate', label: 'Intermediate', checked: true },
    { value: 'advanced', label: 'Advanced', checked: true },
  ];

  medium!: string;
  board!: string;
  data: any[] = [];

  showDraftPopup!: boolean;
  showExistsPopup = false;
  existsLessonId: string | undefined;

  draftDetails = {
    type: '',
    id: '',
  };

  draftPopupConfig = {
    heading: this.translateService.instant('Draft Exists'),
    confirmText: this.translateService.instant('A draft already exists for the selected combination. Would you like to proceed with editing it?'),
  };

  get existsPopupConfig(): DeleteDetailConfig {
    return {
      heading: 'Lesson plan already exists',
      confirmationText: 'You already created a lesson plan for this chapter. Would you like to view it?',
      primaryButtonLabel: 'View',
      primaryButtonType: 'ok',
      secondaryButtonLabel: 'Back',
    };
  }

  lessonTypeConfig: LessonTypeConfig = {
    '/content-generation/lesson-plan': {
      type: 'plan',
      inspectUrl: '/content-generation/inspect/lesson-plan',
    },
    '/content-generation/lesson-resources': {
      type: 'resource',
      inspectUrl: '/content-generation/inspect/resource-plan',
    },
    [CURATION_URL.lessonPlan]: { type: 'plan', inspectUrl: '/curation' },
    [CURATION_URL.lessonResources]: { type: 'resource', inspectUrl: '/curation' },
  };

  readonly curatorMode: boolean;

  learningOutcomes: any;
  combinedLearningOutcomes: any;
  planId: any;

  initialLearningOutcomes: any;
  generateNew = false;

  chapterId: any;
  selectedSubtopic: any;
  submitBtnTxt:any;

  isGenerate = false;

  selectedMedium:any;

  regenerationLimitReached = false;

  templateDetails:any;

  readonly learningOutcomesErrorId = 'learning-outcomes-error';
  readonly videosErrorId = 'videos-error';
  readonly formErrorId = 'lesson-form-error';
  // Set when a submit finds a missing value whose field is not on screen (e.g. the template
  // dropdown, which is only rendered when there is more than one template).
  missingFieldNotShown = false;

  constructor(
    private host: ElementRef<HTMLElement>,
    private cdr: ChangeDetectorRef,
    private fb: FormBuilder,
    public modalService: ModalService,
    private contentGenService: ContentGenerationService,
    private router: Router,
    private route: ActivatedRoute,
    private utilityservice: UtilityService,
    private translateService:TranslateService,
    private idleService:IdleService
  ) {
    this.lessonType = this.router.url;
    this.curatorMode = this.route.snapshot.data['curatorMode'] === true;
  }

  ngOnInit(): void {
    this.initializeForm();
    this.submitBtnTxt = this.getLessonType()?.type === 'plan' ? 'Generate Lesson Plan':'Generate Lesson Resources'

    if (this.curatorMode) {
      this.contentGenService.getTopicsSubtopics(undefined, undefined, undefined, undefined, true).subscribe({
        next: (res: any) => this.getBoardsList(this.curatorClasses(res.data.results)),
        error: (err) => this.utilityservice.handleError(err),
      });
      return;
    }

    const data: string = localStorage.getItem('userData') ?? '';
    const loggedInUser = JSON.parse(data);
    this.getBoardsList(loggedInUser.profiles.teacher.classes);
    this.getRegenrationLimit()
  }

  // A curator has no teacher classes, so the assigned chapters give the board, medium, class, and subject options.
  private curatorClasses(chapters: any[]): any[] {
    const items = new Map<string, any>();
    chapters.forEach((chapter) => {
      const subject = chapter.subject[0].subjectName;
      items.set(`${chapter.board}|${chapter.medium}|${chapter.standard}|${subject}`, {
        board: chapter.board,
        medium: chapter.medium,
        class: chapter.standard,
        subject,
        name: subject,
      });
    });
    return [...items.values()];
  }

  getRegenrationLimit(){
    this.contentGenService.getRegenerationLimit().
      subscribe({
      next:(val:any)=>{
          this.regenerationLimitReached = val?.data?.regenerationLimitReached
        },
      error:(err)=>{
          console.log(err);
        }
      })
  }

  getBoards(): string {
    return this.boardDropdownOptions.map((item) => item.board).join(', ');
  }

  getTemplates(){
    if (this.curatorMode) {
      this.getTopicsSubtopicsOptions();
      return;
    }
    let {board,medium,subject} = this.lessonForm.value;
    let params = new HttpParams()
    params = params.set('filter[boards]', board);
    params = params.set('filter[mediums]', medium);
      params = params.set('filter[classes]',  this.lessonForm.value.class);
    params = params.set('filter[subjects]', subject);
    params = params.set('filter[type]', this.getLessonType()?.type === 'plan' ? 'lesson_plan' : 'lesson_resource');

    this.contentGenService.getTemplates(params).
      subscribe({
        next:(val:any)=>{
          this.groupTemplate(val.data)
        },
        error:(err)=>{
          console.log(err);
        }
      })
  }

  groupTemplate(templates:any[]){
    let groupedTemplates:any[] = Object.values(templates.reduce((acc:any, item:any) => {
      if (!acc[item.model]) {
        acc[item.model] = {
          name: item.name,
          description: item.description,
          model: item.model,
          value: []
        };
      }
      acc[item.model].value.push(item._id);
      return acc;
    }, {}));

    if(groupedTemplates.length === 1){
      this.templateDetails = groupedTemplates[0].description;
      this.f.template.setValue(groupedTemplates[0].value)
      this.getTopicsSubtopicsOptions()
    }
    this.lpTemplatedownOptions = groupedTemplates;

  }

  getBoardsList(classes: any[]) {
    let classList = [];
    classList = this.utilityservice.formatResponse(classes);
    this.boardDropdownOptions = classList;

    if (classList.length === 1) {
      this.f.board.setValue(classList[0].board);

      if (classList[0].mediums.length === 1) {
        this.f.medium.setValue(classList[0].mediums[0].medium);
        this.selectedMedium = classList[0].mediums[0].medium;
        this.mediumDropdownOptions = classList[0].mediums;

        if (classList[0].mediums[0].classes.length === 1) {
          this.idleService.startWatching();
          this.f.class.setValue(classList[0].mediums[0].classes[0].class);
          this.classDropdownOptions = classList[0].mediums[0].classes;

          if (classList[0].mediums[0].classes[0].data.length === 1) {
            this.f.subject.setValue(
              classList[0].mediums[0].classes[0].data[0].subject
            );
            this.subjectDropdownOptions = this.utilityservice.formatSubjectDropdown(classList[0].mediums[0].classes[0].data, this.f.board.value);
            this.getTemplates()
          } else {
            this.subjectDropdownOptions = this.utilityservice.formatSubjectDropdown(classList[0].mediums[0].classes[0].data, this.f.board.value);
          }
        } else {
          this.classDropdownOptions = classList[0].mediums[0].classes.sort(
            (a: any, b: any) => a.class - b.class
          );
        }
      } else {
        this.mediumDropdownOptions = classList[0].mediums;
      }
    }
  }

  onBoardChange(val: any) {
    this.resetBoardChange();
    if (val) {
      this.mediumDropdownOptions = val.mediums;
      if (val.mediums.length === 1) {
        this.f.medium.setValue(val.mediums[0].medium);

        if (val.mediums[0].classes.length === 1) {
          this.idleService.resetIdler();
          this.idleService.startWatching();
          this.f.class.setValue(val.mediums[0].classes[0].class);
          this.classDropdownOptions = val.mediums[0].classes;

          if (val.mediums[0].classes[0].data.length === 1) {
            this.f.subject.setValue(val.mediums[0].classes[0].data[0].subject);
            this.subjectDropdownOptions = this.utilityservice.formatSubjectDropdown(val.mediums[0].classes[0].data, this.f.board.value);
            this.getTemplates();
          } else {
            this.subjectDropdownOptions = this.utilityservice.formatSubjectDropdown(val.mediums[0].classes[0].data, this.f.board.value);
          }
        } else {
          this.classDropdownOptions = val.mediums[0].classes.sort(
            (a: any, b: any) => a.class - b.class
          );
        }
      }
    }
  }

  onMediumChange(val: any) {
    this.resetMediumChange();
    if (val) {
      this.selectedMedium = val?.medium
      this.classDropdownOptions = val.classes.sort(
        (a: any, b: any) => a.class - b.class
      );
      if (val.classes.length === 1) {
        this.f.class.setValue(val.classes[0].class);
        this.idleService.resetIdler();
        this.idleService.startWatching();
        if (val.classes[0].data.length === 1) {
          this.idleService.resetIdler();
          this.idleService.startWatching();
          this.f.subject.setValue(val.classes[0].data[0].subject);
          this.subjectDropdownOptions = this.utilityservice.formatSubjectDropdown(val.classes[0].data, this.f.board.value);
          this.getTemplates()
        } else {
          this.subjectDropdownOptions = this.utilityservice.formatSubjectDropdown(val.classes[0].data, this.f.board.value);
        }
      }
    }
  }

  onStandardChange(val: any) {
    this.resetClassChange();
    if (val) {
      this.idleService.startWatching();
      this.subjectDropdownOptions = this.utilityservice.formatSubjectDropdown(val.data, this.f.board.value);
      if (val.data.length === 1) {
        this.f.subject.setValue(val.data[0].subject);
        this.subjectDropdownOptions = this.utilityservice.formatSubjectDropdown(val.data, this.f.board.value);
        this.getTemplates()
      }
    }
  }

  onSubjectChange(val: any) {
    this.resetSubjectChange();
    if (val) {
      this.getTemplates()
    }
  }

  onTemplateChange(val:any){
    this.resetTemplateChange()
    if(val){
      this.getTopicsSubtopicsOptions()
      this.templateDetails = val.description
    }
  }

  onTopicSelected(val: any) {
    this.chapterId = val?._id;
    this.resetTopicChange();

    if (this.curatorMode) {
      if (val) this.subtopicsDropdownOptions = val.subTopics.map((name: string) => ({ label: name, value: name }));
      return;
    }

    let subTopicSubscriber;

    const reqBody = {
      chapterId:val?._id,
      templateIds:this.f.template.value
    }
    if (this.getLessonType()?.type === 'plan') {
      subTopicSubscriber = this.contentGenService.getSubtopics(
        reqBody,
        'lesson'
      );
    } else {
      subTopicSubscriber = this.contentGenService.getSubtopics(
        reqBody,
        'resource'
      );
    }

    subTopicSubscriber.subscribe({
      next: (val: any) => {
        this.setSubtopicDropdownOptions(val.data);
      },
    });
  }

  setSubtopicDropdownOptions(rawOptions: SubtopicOutcomes[]) {
    const formatedOptions = this.getFormatedSubtopics(rawOptions);
    this.subtopicsDropdownOptions = formatedOptions;
    if(this.subtopicsDropdownOptions.length === 1){
      this.onsubTopicSelected(this.subtopicsDropdownOptions[0]);
      this.f.subtopics.setValue(this.subtopicsDropdownOptions[0]?.label)
    }
  }

  getFormatedSubtopics(rawOptions: SubtopicOutcomes[]) {
    let formatedObj: SubtopicOption[] = [];
    rawOptions.forEach((ele) => {
      let obj;
      if (ele.isAll) {
        obj = {
          label: 'All Sub-Topics',
          value: ele._id,
          learningOutcomes: ele.learningOutcomes,
          isAll: ele.isAll,
          subTopics: ele.subTopics,
        };
        formatedObj.unshift(obj);
      } else {
        obj = {
          label: ele.subTopics.join(' | '),
          value: ele._id,
          learningOutcomes: ele.learningOutcomes,
          isAll: ele.isAll,
          subTopics: ele.subTopics,
        };
        formatedObj.push(obj);
      }
    });

    return formatedObj;
  }

  onsubTopicSelected(val: any): void {
    if (this.curatorMode) {
      if (val) {
        const segment = this.getLessonType()?.type === 'plan' ? 'lesson-plans' : 'resources';
        this.router.navigate(['/curation/chapters', this.chapterId, segment, 'new'], { queryParams: { subTopic: val.value } });
      }
      return;
    }
    this.selectedSubtopic = val;
    this.learningOutcomes = val.learningOutcomes;
    this.initialLearningOutcomes = structuredClone(this.learningOutcomes);
    this.planId = val.value;
    this.combineLearningOutcomes();
    this.isEditable = false;
    this.generateNew = false;
    this.updateButtons()
  }

  combineLearningOutcomes(): void {
    this.combinedLearningOutcomes = this.learningOutcomes
      .map((outcome: any, index: any) => `${index + 1}. ${outcome}`)
      .join('\n');
  }

  splitLearningOutcomes(): void {
    this.learningOutcomes = this.combinedLearningOutcomes
      .split('\n')
      .map((outcome: any) => outcome.replace(/^\d+\.\s*/, ''))
      .filter((outcome: any) => outcome.trim() !== '');
    this.updateButtons();
    this.isEditable = false;
  }

  updateButtons() {
    if (this.compareLearningOutcome()) {
      this.submitBtnTxt = this.getLessonType()?.type === 'plan' ? 'Generate Lesson Plan':'Generate Lesson Resources'
      this.generateNew = false;
    } else {
      this.submitBtnTxt = this.getLessonType()?.type === 'plan' ? 'Regenerate Lesson Plan':'Regenerate Lesson Resources',
        this.generateNew = true;
    }
  }

  resetLearningOutcomes() {
    this.learningOutcomes = this.initialLearningOutcomes;
    this.combineLearningOutcomes();
    this.isEditable = false;
    this.updateButtons();
  }

  compareLearningOutcome() {
    const initalLo = this.initialLearningOutcomes.join();
    const updatedLo = this.learningOutcomes.join();
    const specialCharRegex = /[\s\.\*\&\(\)\[\]\{\}\|\-\+\=\:\;\"\'\,\/\?\<\>\!@#\$%^&\*\(\)\_`\~]+/g;
    const filteredInitalLo = initalLo.replace(specialCharRegex, '');
    const filteredUpdatedLo = updatedLo.replace(specialCharRegex, '');
    return filteredInitalLo === filteredUpdatedLo;
  }

  getTopicsSubtopicsOptions() {
    this.contentGenService
      .getTopicsSubtopics(
        this.lessonForm.get('board')?.value,
        this.lessonForm.get('medium')?.value,
        this.lessonForm.get('class')?.value,
        this.lessonForm.get('subject')?.value,
        this.curatorMode
      )
      .subscribe({
        next: (res: any) => {
          this.topicsDropdownOptions =
            this.utilityservice.formatChapterDropdown(res.data['results']);
        },
        error: (err) => {
          console.error(err);
        },
      });
  }

  convertToFormControl(absCtrl: AbstractControl | null): FormControl {
    return absCtrl as FormControl;
  }
  get f(): any {
    return this.lessonForm.controls;
  }

  initializeForm() {
    this.lessonForm = this.fb.group({
      medium: [null, [Validators.required]],
      board: [null, [Validators.required]],
      class: [null, [Validators.required]],
      subject: [null, [Validators.required]],
      template: [null, [Validators.required]],
      topics: [null, [Validators.required]],
      subtopics: [null, [Validators.required]],
    });
    if (this.getLessonType()?.type === 'plan') {
      this.addAdditionalControls();
    }
  }

  get learningOutcomesMissing(): boolean {
    return !!this.selectedSubtopic && !this.learningOutcomes?.length;
  }

  on_form_submit() {
    this.submitted = true;
    this.missingFieldNotShown = false;
    if (this.lessonForm.invalid || this.learningOutcomesMissing) {
      this.focusFirstError();
      return;
    }

    if (this.generateNew) {
      this.generateNewPlan();
    } else {
      this.generatePlan();
    }
  }

  // Brings the first problem into view and focus, so a submit on a small screen is never silent.
  // Invalid fields are found by aria-invalid, which the dropdowns and the videos radios set once
  // submitted; only ones on screen count. If none is, a form-level message takes the focus.
  private focusFirstError() {
    this.cdr.detectChanges(); // render the error messages and aria-invalid first
    const candidates = this.host.nativeElement.querySelectorAll<HTMLElement>(
      `[aria-invalid="true"], #${this.learningOutcomesErrorId}`
    );
    let target = Array.from(candidates).find((el) => el.getClientRects().length > 0);
    if (!target) {
      this.missingFieldNotShown = true;
      this.cdr.detectChanges();
      target = this.host.nativeElement.querySelector<HTMLElement>(`#${this.formErrorId}`) ?? undefined;
    }
    target?.scrollIntoView({ block: 'center' });
    target?.focus({ preventScroll: true });
  }

  generateNewPlan() {
    if(this.regenerationLimitReached){
      return
    }
    const data = {
      chapterId: this.chapterId,
      isAll: this.selectedSubtopic.isAll,
      subTopics: this.selectedSubtopic.subTopics,
      learningOutcomes: this.learningOutcomes,
      lessonId: this.selectedSubtopic.value
    };

    this.contentGenService.generateNewContent(data).subscribe({
      next: (res) => {
        this.idleService.planId = this.selectedSubtopic.value;
        this.isGenerate = true;
        this.idleService.stopWatching('lo-regeneration');
        this.router.navigate(['/content-generation/lesson-plan', res.data.lessonId]);
        this.utilityservice.handleResponse(res);
      },
      error: (err) => {
        this.utilityservice.handleError(err);
      },
    });
  }

  generatePlan() {
    const comprehensionLevel = this.checkboxOptions
      .filter((opt) => opt.checked)
      .map((val) => val.value);
    if(this.getLessonType()?.type !== 'plan'){
      if (comprehensionLevel.length === 0) {
        this.utilityservice.showError('Please select comprehension level');
        return;
      }
    }
    if (this.getLessonType()?.type === 'plan') {
      let params = new HttpParams();
      params = params.append(
        'filters[includeVideos]',
        !this.showConfirmPopup && this.lessonForm.get('videos')?.value
      );
      // params = params.append(
      //   'filters[levels]',
      //   JSON.stringify(comprehensionLevel)
      // );
      const formvalues = this.lessonForm.value;
      this.contentGenService
        .getLessonPlanDetails(this.planId, params)
        .subscribe({
          next: (val: any) => {
            // impact multiple lesson plan - choose lesson plan
            // this.contentGenService.lessonPlanData = val.data[0];
            this.contentGenService.selectedLessonPlan = val.data[0];
            this.contentGenService.formfiltervalues = formvalues;
            this.isGenerate = true;
            this.router.navigate([this.getLessonType()?.inspectUrl]);
          },
          error: (err) => {
            if (err?.error?.message === 'Video not found!') {
              this.contentGenService.formfiltervalues = formvalues;
              this.showConfirmPopup = true;
            } else if (err?.error?.message === 'Draft Exists') {
              this.showDraftPopup = true;
              this.draftDetails.id = err?.error?.data?.lessonId;
              this.draftDetails.type = 'lesson';
            } else if (err?.error?.message === 'Lesson Plan with this combination has already been saved!') {
              this.existsLessonId = err?.error?.data?.lessonId;
              this.showExistsPopup = true;
            } else {
              this.utilityservice.handleError(err);
            }
          },
        });
    } else {
      const formvalues = this.lessonForm.value;
      let params = new HttpParams();
      params = params.append(
        'filters[levels]',
        JSON.stringify(comprehensionLevel)
      );
      this.contentGenService
        .getResourcePlanDetails(this.planId, params)
        .subscribe({
          next: (val: any) => {
            this.contentGenService.resourcePlanData = val.data[0];
            this.contentGenService.formfiltervalues = formvalues;
            this.isGenerate = true;
            this.router.navigate([this.getLessonType()?.inspectUrl]);
          },
          error: (err) => {
            if (err?.error?.message === 'Draft Exists') {
              this.showDraftPopup = true;
              this.draftDetails.id = err?.error?.data?.resourceId;
              this.draftDetails.type = 'resource';
            } else {
              this.utilityservice.handleError(err);
            }
          },
        });
    }
  }

  addAdditionalControls() {
    this.lessonForm.addControl(
      'model',
      this.fb.control('model-1', Validators.required)
    );
    this.lessonForm.addControl(
      'videos',
      this.fb.control(false, Validators.required)
    );
  }

  getLessonType() {
    if (this.lessonType) {
      return this.lessonTypeConfig[this.lessonType];
    } else {
      return null;
    }
  }

  resetBoardChange() {
    this.idleService.resetIdler();
    this.clearLearningOutcomes();
    this.lessonForm.get('medium')?.reset();
    this.mediumDropdownOptions = [];
    this.lessonForm.get('class')?.reset();
    this.classDropdownOptions = [];
    this.lessonForm.get('subject')?.reset();
    this.subjectDropdownOptions = [];
    this.lessonForm.get('template')?.reset();
    this.lpTemplatedownOptions = [];
    this.lessonForm.get('topics')?.reset();
    this.topicsDropdownOptions = [];
    this.lessonForm.get('subtopics')?.reset();
    this.subtopicsDropdownOptions = [];
  }

  resetMediumChange() {
    this.idleService.resetIdler();
    this.clearLearningOutcomes();
    this.lessonForm.get('class')?.reset();
    this.classDropdownOptions = [];
    this.lessonForm.get('subject')?.reset();
    this.subjectDropdownOptions = [];
    this.lessonForm.get('template')?.reset();
    this.lpTemplatedownOptions = [];
    this.lessonForm.get('topics')?.reset();
    this.topicsDropdownOptions = [];
    this.lessonForm.get('subtopics')?.reset();
    this.subtopicsDropdownOptions = [];
  }

  resetClassChange() {
    this.idleService.resetIdler();
    this.clearLearningOutcomes();
    this.lessonForm.get('subject')?.reset();
    this.subjectDropdownOptions = [];
    this.lessonForm.get('template')?.reset();
    this.lpTemplatedownOptions = [];
    this.lessonForm.get('topics')?.reset();
    this.topicsDropdownOptions = [];
    this.lessonForm.get('subtopics')?.reset();
    this.subtopicsDropdownOptions = [];
  }

  resetSubjectChange() {
    this.clearLearningOutcomes();
    this.lessonForm.get('template')?.reset();
    this.lpTemplatedownOptions = [];
    this.lessonForm.get('topics')?.reset();
    this.topicsDropdownOptions = [];
    this.lessonForm.get('subtopics')?.reset();
    this.subtopicsDropdownOptions = [];
  }

  resetTemplateChange(){
    this.clearLearningOutcomes();
    this.lessonForm.get('topics')?.reset();
    this.topicsDropdownOptions = [];
    this.lessonForm.get('subtopics')?.reset();
    this.subtopicsDropdownOptions = [];
  }

  resetTopicChange() {
    this.clearLearningOutcomes();
    this.lessonForm.get('subtopics')?.reset();
    this.subtopicsDropdownOptions = [];
  }

  clearLearningOutcomes() {
    this.learningOutcomes = [];
    this.combinedLearningOutcomes = null;
    this.initialLearningOutcomes = null;
    this.selectedSubtopic = null;
    this.planId = null;
    this.isEditable = false;
    this.generateNew = false;
  }

  backNavigation() {
    this.router.navigate([this.curatorMode ? '/curation' : '/content-generation']);
  }

  confirm(value: string) {
    if (value === 'ok') {
      this.on_form_submit();
    }
    this.showConfirmPopup = false;
  }

  confirmDraft(value: string) {
    if (value === 'ok') {
      if (this.draftDetails.type === 'lesson') {
        this.router.navigate([
          `/content-generation/lesson-plan/draft/${this.draftDetails.id}`,
        ]);
      } else {
        this.router.navigate([
          `/content-generation/resource-plan/draft/${this.draftDetails.id}`,
        ]);
      }
    }
    this.showDraftPopup = false;
  }

  onExistsPopupClose(action: string) {
    this.showExistsPopup = false;
    if (action !== 'ok') return;

    if (this.existsLessonId) {
      this.router.navigate([`/content-generation/lesson-plan/${this.existsLessonId}`]);
    } else {
      this.utilityservice.showError(this.translateService.instant('Your lesson plan already exists. Please find it from your dashboard.'));
    }
  }

  ngOnDestroy(): void {
    if(!this.isGenerate){
      this.idleService.resetIdler();
    }
  }
}
