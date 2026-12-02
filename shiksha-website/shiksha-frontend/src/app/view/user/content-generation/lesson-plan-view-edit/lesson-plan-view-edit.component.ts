import {
  Component,
  effect,
  ElementRef,
  OnInit,
  signal,
  ViewChild,
} from '@angular/core';
import { ActivatedRoute, NavigationStart, Router } from '@angular/router';
import { ContentGenerationService } from '../content-generation.service';
import { ScheduleService } from '../../schedule/schedule.service';
import { UtilityService } from 'src/app/core/services/utility.service';
import { TranslateService } from '@ngx-translate/core';
import { EMPTY, forkJoin, Observable, Subject, Subscription, throwError, timer } from 'rxjs';
import { catchError, exhaustMap, takeUntil, takeWhile, tap } from 'rxjs/operators';
import { IdleService } from 'src/app/shared/services/idle.service';
import {
  containerAnimation,
  listAnimation,
  slideLeftRightAnimation,
} from 'src/app/shared/utility/animations.util';
import { ModalService } from 'src/app/shared/components/modal/modal.service';
import { CCE_TYPE_MAPPER } from 'src/app/shared/utility/constant.util';
import { buildDiffParts, toSplitDiff } from 'src/app/shared/utility/ai-diff.util';
import { UmamiService } from 'src/app/shared/services/umami.service';

enum PlanStatus {
  Pending = 'pending',
  Running = 'running',
  Completed = 'completed',
  Failed = 'failed',
}

interface PlanResponse {
  data: any;
}

const POLL_MS = 5000;
const MAX_GENERATION_MS = 15 * 60 * 1000;
const MAX_LOAD_FAILURES = 3;

@Component({
  selector: 'app-lesson-plan-view-edit',
  templateUrl: './lesson-plan-view-edit.component.html',
  styleUrls: ['./lesson-plan-view-edit.component.scss'],
  animations: [listAnimation, slideLeftRightAnimation, containerAnimation],
})
export class LessonPlanViewEditComponent implements OnInit {
  @ViewChild('contentContainer') contentContainer!: ElementRef;

  sections: any[] = [];

  planId: any;

  isLesson: any;

  editMode: any[] = [];

  activeSectionId: any;

  planDetails: any;

  generationState: 'running' | 'failed' | null = null;

  private generationStartedAt = Date.now();

  private loadFailures = 0;

  private destroy$ = new Subject<void>();

  activeTab = signal('');

  currentType: any;

  otherSections: any[] = [];

  videoUrls: { title: string; link: string }[] = [];

  selectedTitle: any;

  videosSelected: boolean | null = null;

  mode: any;

  modeSubscription: Subscription;

  routerEventsSubscription: Subscription;

  private planAiSub: Subscription | null = null;
  private pollSub?: Subscription;

  nextUrl: any;

  subjectDetails: any;

  feedbackValues = [
    {
      label: 'Does not meet the requirements to use it in the classroom',
      value: 'Does not meet the requirements to use it in the classroom',
    },
    {
      label: 'Needs some improvement to use in the classroom',
      value: 'Needs some improvement to use in the classroom',
    },
    {
      label: 'Very good to use in the classroom',
      value: 'Very good to use in the classroom',
    },
  ];

  feedback: any;

  feedbackReason: any;

  hasUnsavedChanges = false;

  regenerationLimitReached = false;

  isSaved = false;

  isSaving = false;

  // set by the post-save redirect (?tab=documents) to land on the downloads
  private openDocumentsOnLoad = false;

  docTypeValues = [
    {
      type: 'docx',
      name: '',
      downloadType: 'planDoc',
    },
    {
      type: 'presentation',
      name: '',
      downloadType: 'lessonPresentation',
    },
    {
      type: 'docx',
      name: '',
      downloadType: 'planChecklist',
    },
    {
      type: 'pdf',
      name: '',
      downloadType: 'planChecklistPdf',
    }
  ];

  isOpen = true;

  expandedContainer = false;

  private hasSwitchedTab = false;

  sectionAiActive = false;

  planAiMode: null | 'prompt' | 'diff' = null;

  planAiPrompt = '';

  planAiLoading = false;

  planAiProposedSections: any[] = [];

  planAiDiffs: { id: string; title: string; parts: any[]; splitParts: any[] }[] = [];

  planAiSplitView = false;

  togglePlanAiSplitView() {
    this.planAiSplitView = !this.planAiSplitView;
  }

  unloadHandler = (event: BeforeUnloadEvent) => {
    event.preventDefault();
    event.returnValue =
      'You have unsaved changes. Are you sure you want to leave?';
  };

  constructor(
    private activatedRoute: ActivatedRoute,
    public contentGenService: ContentGenerationService,
    public utilityService: UtilityService,
    private router: Router,
    private idleService: IdleService,
    public modalService: ModalService,
    private scheduleService: ScheduleService,
    private translateService: TranslateService,
    private umamiService: UmamiService
  ) {
    this.planId = this.activatedRoute.snapshot.paramMap.get('id');
    this.isLesson =
      this.activatedRoute.snapshot.paramMap.get('planType') === 'lesson-plan';

    if (this.isLesson) {
      this.activeTab.set('Lesson Plan');
      this.currentType = 'Lesson Plan';
    } else {
      this.activeTab.set('Lesson Resource');
      this.currentType = 'Lesson Resource';
    }
    this.openDocumentsOnLoad =
      this.activatedRoute.snapshot.queryParamMap.get('tab') === 'documents';

    this.modeSubscription = this.activatedRoute.data.subscribe((data: any) => {
      this.mode = data.mode;
    });

    this.routerEventsSubscription = this.router.events.subscribe((event) => {
      if (event instanceof NavigationStart) {
        this.nextUrl = event.url;
      }
    });

    effect(() => {
      if (this.activeTab() === 'Videos') {
        this.otherSections = this.videoUrls;
        this.selectedTitle = this.videoUrls[0]?.title;
      } else if (this.activeTab() === 'Documents') {
        let subject;

        if (this.mode === 'generate') {
          subject = this.isLesson
            ? this.planDetails?.subject
            : this.planDetails?.subject;
        } else {
          subject = this.isLesson
            ? this.planDetails?.lesson.subject
            : this.planDetails?.resource.subject;
        }

        this.otherSections = [
          {
            title: `${
              this.isLesson ? 'Lesson Plan Docx' : 'Lesson Resource Docx'
            }`,
          },
          // {
          //   title: `${
          //     this.isLesson ? 'Lesson Plan PPT' : 'Lesson Resource PPT'
          //   }`,
          // },
          {
            title: `${this.isLesson ? 'Lesson Plan Presentation' : ''}`,
          },
          {
            title: `${
              this.isLesson && this.subjectDetails?.chapter?.board === 'KSEEB'
                ? '5E Table Docx'
                : ''
            }`,
          },
          {
            title: `${
              this.isLesson && this.subjectDetails?.chapter?.board === 'KSEEB'
                ? '5E Table PDF'
                : ''
            }`,
          }
        ];
        this.selectedTitle = this.otherSections[0].title;
        this.docTypeValues.forEach((e: any, i: any) => {
          e.name = this.otherSections[i].title;
        });
        if (!this.isLesson) {
         this.docTypeValues = this.docTypeValues.filter(
          (e: any) => !['lessonPresentation', 'planChecklist', 'planChecklistPdf'].includes(e.downloadType)
        );
        }
      } else if (this.hasSwitchedTab) {
        setTimeout(() => {
          this.scrollToSection(this.sections[0]?.id);
        }, 0);
      }
      this.hasSwitchedTab = true;
    });
  }

  ngOnInit(): void {
    // Angular doesn't reset scroll position on navigation for a non-window scroll
    // container, so the outer page shell (.main-content) carries over scrollTop
    // from whatever page was open before (e.g. the long generation form).
    document.querySelector('.main-content')?.scrollTo({ top: 0 });

    switch (this.mode) {
      case 'generate':
        this.populateGenerate();
        break;

      case 'view':
        this.populateViewAndDraft();
        break;

      case 'draft':
        this.populateViewAndDraft();
        break;

      default:
        break;
    }

    this.getRegenrationLimit();

    if (this.isMobile()) {
      this.isOpen = false;
    }
  }

  /**
   * carries this lesson plan over to the My Schedules "Add Details" modal, pre-selected,
   * so the teacher doesn't have to search for what they're already looking at
   */
  scheduleThis(): void {
    const goToSchedule = () => {
      const subTopics = this.subjectDetails?.subTopics;
      this.scheduleService.pendingLessonPlan = {
        name: this.subjectDetails?.name,
        lessonId: this.subjectDetails?._id,
        class: this.subjectDetails?.class,
        subject: this.subjectDetails?.subject,
        board: this.subjectDetails?.chapter?.board,
        medium: this.subjectDetails?.chapter?.medium,
        topic: this.subjectDetails?.chapter?.topics,
        subTopic: Array.isArray(subTopics) ? subTopics.join(' | ') : subTopics,
        isAll: this.subjectDetails?.isAll,
      };
      this.router.navigate(['/schedule'], { queryParams: { openAdd: '1' } });
    };

    if (this.mode === 'view' || this.isSaved || this.planDetails?.feedback?.feedback) {
      goToSchedule();
    } else if (!this.feedback) {
      this.utilityService.showError(
        this.translateService.instant('Add feedback for this lesson plan before scheduling it.')
      );
      this.onAiAccepted();
    } else {
      this.save(true, goToSchedule);
    }
  }

  videosEnabled(): boolean {
    if (this.videosSelected !== null) return this.videosSelected;
    return this.videoUrls.length > 0;
  }

  ngAfterViewInit(): void {
    this.contentContainer.nativeElement.addEventListener('scroll', () => {
      this.onScroll();
    });
  }

  populateGenerate() {
    const content = this.isLesson
      ? this.contentGenService.selectedLessonPlan
      : this.contentGenService.resourcePlanData;
    if (!content) {
      this.router.navigate(['/content-generation']);
    } else {
      this.planDetails = content;

      this.subjectDetails = this.planDetails;

      if (this.isLesson && this.subjectDetails?.chapter?.board !== 'KSEEB') {
         this.docTypeValues = this.docTypeValues.filter(
          (e: any) => !['planChecklist', 'planChecklistPdf'].includes(e.downloadType)
        );
      }

      const selectedInForm = this.contentGenService.formfiltervalues?.videos;
      if (typeof selectedInForm === 'boolean') this.videosSelected = selectedInForm;

      this.setContent();
    }
  }

  populateViewAndDraft() {
    const request$ = (this.isLesson
      ? this.contentGenService.getLessonPlanById(this.planId)
      : this.contentGenService.getResourcePlanById(this.planId)) as Observable<PlanResponse>;

    this.generationStartedAt = Date.now();
    this.loadFailures = 0;
    this.pollSub?.unsubscribe();
    this.pollSub = timer(0, POLL_MS)
      .pipe(
        exhaustMap(() =>
          request$.pipe(
            catchError((err) =>
              this.generationState && ++this.loadFailures < MAX_LOAD_FAILURES
                ? EMPTY
                : throwError(() => err)
            )
          )
        ),
        tap((res) => this.applyPlan(res.data)),
        takeWhile(() => this.generationState === 'running', true),
        takeUntil(this.destroy$)
      )
      .subscribe({
        error: (err: any) => {
          this.generationState = null;
          this.utilityService.handleError(err);
        },
      });
  }

  private applyPlan(plan: any) {
    this.planDetails = { ...plan };
    this.subjectDetails = this.isLesson ? plan.lesson : plan.resource;

    const persistedIsVideoSelected = plan.isVideoSelected ?? plan.lesson?.isVideoSelected;
    if (typeof persistedIsVideoSelected === 'boolean') {
      this.videosSelected = persistedIsVideoSelected;
    }

    if (this.isLesson && this.subjectDetails?.chapter?.board !== 'KSEEB') {
      this.docTypeValues = this.docTypeValues.filter(
        (e: any) => !['planChecklist', 'planChecklistPdf'].includes(e.downloadType)
      );
    }

    if (this.mode === 'view') {
      this.idleService.planId = this.isLesson ? plan.lessonId : plan.resourceId;
    }
    this.loadFailures = 0;
    const unsaved = this.isLesson && plan.isGenerated && !plan.isCompleted;
    const inProgress = plan.status === PlanStatus.Running || plan.status === PlanStatus.Pending;
    if (unsaved && inProgress) {
      const timedOut = Date.now() - this.generationStartedAt > MAX_GENERATION_MS;
      this.generationState = timedOut ? 'failed' : 'running';
      return;
    }
    this.generationState = unsaved && plan.status !== PlanStatus.Completed ? 'failed' : null;
    this.setContent();
    // select after load so the Documents tab builds its list from the loaded plan
    if (this.openDocumentsOnLoad) {
      this.activeTab.set('Documents');
    }
  }

  setContent() {
    let content;
    if (this.isLesson && this.planDetails?.sections) {
      content = this.planDetails?.sections;
    } else {
      content = this.planDetails.resources;

      if (this.planDetails?.additionalResources?.length) {
        const combined = content.flatMap((i: any) => {
          const match = this.planDetails.additionalResources.find(
            (e: any) => e.id === i.id
          );

          const result = [i];
          if (match) {
            result.push({ ...match, isAdditional: true });
          }
          return result;
        });

        content = combined;
      }
    }

    content.forEach(() => {
      this.editMode.push(false);
    });

    if (this.isLesson) {
      this.sections = this.planDetails.sections.map((section: any) => {
        if (section.id === 'section_checklist') {
          return {
            id: section.id,
            title: 'Lesson Summary',
            outputFormat: section?.outputFormat,
            content: this.transformChecklist(section.content),
            editable: false,
          };
        } else {
          return {
            ...section,
            editable: true,
          };
        }
      });
    } else {
      this.resourceMapper(content);
    }

    if (this.isLesson && this.planDetails?.learningOutcomes?.length) {
      let lo = this.planDetails.learningOutcomes
        .map((item: any) => `- ${item}`)
        .join('\n');

      this.sections.unshift({
        id: 'learning_outcome',
        title: 'Learning Outcomes',
        content: lo,
        outputFormat: 'plain_text',
        editable: true,
      });
    }

    this.activeSectionId = this.sections[0].id;

    const videoData =
      this.planDetails?.videos || this.planDetails?.lesson?.videos || [];

    if (videoData.length)
      this.videoUrls = videoData.map((e: any) => {
        return {
          title: e.title,
          link: this.utilityService.trustUrl(e.url),
        };
      });

    this.feedback = this.planDetails?.feedback?.feedback;
    this.feedbackReason = this.planDetails?.feedback?.overallFeedbackReason;
  }

  resourceMapper(content: any) {
    this.sections = content.map((e: any, i: any) => {
      return {
        id: e.id,
        title: e?.isAdditional ? `Additional Resources` : e.title,
        content: e.content,
        outputFormat: e.outputFormat,
        isAdditional: e?.isAdditional,
        editable: true,
      };
    });
  }

  getRegenrationLimit() {
    this.contentGenService.getRegenerationLimit().subscribe({
      next: (val: any) => {
        this.regenerationLimitReached = val?.data?.regenerationLimitReached;
      },
      error: (err) => {
        console.log(err);
      },
    });
  }

  scrollToSection(sectionId: string): void {
    const sectionEl = document.getElementById(sectionId);
    const containerEl = this.contentContainer?.nativeElement;

    if (sectionEl && containerEl) {
      const offset = sectionEl.offsetTop;
      const scrollOffset = 50;

      containerEl.scrollTo({
        top: offset - scrollOffset,
        behavior: 'smooth',
      });
    }
  }

  onScroll() {
    const scrollTop = this.contentContainer.nativeElement.scrollTop;
    const offsets = this.sections.map((section) => {
      const el = document.getElementById(section.id);
      return {
        id: section.id,
        offset: el ? el.offsetTop : 0,
      };
    });

    const visible = offsets
      .slice()
      .reverse()
      .find((o) => scrollTop + 170 >= o.offset);

    if (visible && visible.id !== this.activeSectionId) {
      this.activeSectionId = visible.id;
    }
  }

  updateUnsavedChanges(val: any) {
    this.hasUnsavedChanges = val;
  }

  updateSelectedTitle(val: any) {
    this.selectedTitle = val;
  }

  chat(recordId: any, chapterId: any) {
    this.router.navigate(['/content-generation/lesson-chat'], {
      queryParams: { recordId, chapterId },
    });
  }

  saveEditedContent() {
    let reqBody;

    if (this.isLesson) {
      reqBody = {
        lessonId: this.planId,
        sections: this.getFormattedSectionData(),
        learningOutcomes: this.getFormattedLearningOutcomes(),
      };
    } else {
      const { resources, additionalResources } = this.lessonResourceFormatter(
        this.sections
      );
      reqBody = {
        resourceId: this.planId,
        resources,
        additionalResources,
        learningOutcomes: this.planDetails?.learningOutcomes,
      };
    }

    const editSubscription = this.isLesson
      ? this.contentGenService.saveLessonPlan(reqBody)
      : this.contentGenService.saveResourcePlan(reqBody);

    editSubscription.subscribe({
      next: (res) => {
        this.hasUnsavedChanges = false;
        this.utilityService.handleResponse(res);
      },
      error: (err) => {
        this.utilityService.handleError(err);
      },
    });
  }

  confirmDraft(val: any) {
    if (val === 'ok') {
      this.contentGenService.showDraftConfirmation = false;
      if (this.mode === 'view') {
        this.saveEditedContent();
      } else {
        this.save(false);
      }
    } else if (val === 'discard') {
      this.contentGenService.showDraftConfirmation = false;
      this.hasUnsavedChanges = false;
      this.router.navigate([this.nextUrl]);
    } else {
      this.contentGenService.showDraftConfirmation = false;
    }
  }

  onSave() {
    if (!this.feedback) {
      return;
    }

    this.save(true);
  }

  save(isCompleted: boolean, onSaved?: () => void) {
    // one save at a time: blocks repeated clicks, Enter and the schedule/draft paths
    if (this.isSaving) {
      return;
    }
    this.isSaving = true;
    const completedNavigation = {
      queryParams: { tab: 'documents' },
      replaceUrl: true,
    };

    if (this.isLesson) {
      const lessonId =
        this.mode === 'draft' ? this.planId : this.planDetails._id;
      const data = {
        isCompleted,
        lessonId,
        feedbackPerSets: [],
        feedback: this.feedback,
        overallFeedbackReason: this.feedbackReason,
      };
      let saveTeacherData: any = {
        isCompleted,
        lessonId,
        learningOutcomes: this.getFormattedLearningOutcomes(),
        isVideoSelected: this.videosEnabled(),
      };
      saveTeacherData.sections = this.getFormattedSectionData();

      forkJoin([
        this.contentGenService.saveLessonPlan(saveTeacherData),
        this.contentGenService.createFeedback(data),
      ]).subscribe({
        next: (responses: any[]) => {
          this.isSaving = false;
          const [lessonPlanResponse, feedbackResponse] = responses;

          const lessonPlanMessage =
            lessonPlanResponse?.message || this.translateService.instant('Lesson plan saved successfully');
          const feedbackMessage =
            feedbackResponse?.message || 'Feedback created successfully';

          this.idleService.planId = lessonId;

          this.idleService.isCompleted = isCompleted;
          if (this.mode === 'draft') {
            this.idleService.draftId = lessonId;
          }
          if (!isCompleted) {
            this.idleService.draftId = lessonId;
          }

          this.idleService.stopWatching('lp-generation');
          if (isCompleted) this.umamiService.track('lesson-plan-created');
          this.isSaved = true;
          this.utilityService.showSuccess(lessonPlanMessage);
          this.utilityService.showSuccess(feedbackMessage);
          this.hasUnsavedChanges = false;
          if (onSaved) {
            onSaved();
          } else if (this.planDetails.isGenerated && !isCompleted) {
            this.router.navigate(['/generation-status']);
          } else if (isCompleted) {
            // open the saved plan in view mode so its downloads are available
            this.router.navigate(['/content-generation', 'lesson-plan', lessonId], completedNavigation);
          } else {
            this.router.navigate(['/content-generation']);
          }
        },
        error: (err: any) => {
          this.isSaving = false;
          this.utilityService.handleError(err);
        },
      });
    } else {
      const resourceId =
        this.mode === 'draft' ? this.planId : this.planDetails._id;
      const data = {
        isCompleted,
        resourceId,
        feedbackPerSets: {},
        feedback: this.feedback,
        overallFeedbackReason: this.feedbackReason,
      };

      const { resources, additionalResources } = this.lessonResourceFormatter(
        this.sections
      );
      const body = {
        isCompleted,
        resourceId,
        resources,
        additionalResources,
      };

      forkJoin([
        this.contentGenService.saveResourcePlan(body),
        this.contentGenService.createResourceFeedback(data),
      ]).subscribe({
        next: (res: any[]) => {
          this.isSaving = false;
          this.utilityService.handleResponse(res);
          const [ResPlanResponse, feedbackResponse] = res;

          const ResPlanMessage =
            ResPlanResponse?.message || 'Resource plan saved successfully';
          const feedbackMessage =
            feedbackResponse?.message || 'Feedback created successfully';

          this.idleService.planId = resourceId;

          this.idleService.isCompleted = isCompleted;
          if (this.mode === 'draft') {
            this.idleService.draftId = resourceId;
          }
          if (!isCompleted) {
            this.idleService.draftId = resourceId;
          }
          this.idleService.stopWatching('lr-generation');
          if (isCompleted) this.umamiService.track('lesson-resource-created');
          this.isSaved = true;
          this.utilityService.showSuccess(ResPlanMessage);
          this.utilityService.showSuccess(feedbackMessage);
          this.hasUnsavedChanges = false;
          if (onSaved) {
            onSaved();
          } else if (isCompleted) {
            this.router.navigate(['/content-generation', 'resource-plan', resourceId], completedNavigation);
          } else {
            this.router.navigate(['/content-generation']);
          }
        },
        error: (err) => {
          this.isSaving = false;
          this.utilityService.handleError(err);
        },
      });
    }
  }

  isMobile(): boolean {
    return window.innerWidth <= 768;
  }

  toggleAccordion() {
    if (this.isMobile()) {
      this.isOpen = !this.isOpen;
    }
  }

  toggleContainer() {
    this.expandedContainer = !this.expandedContainer;
  }

  backNavigation() {
    if (this.planDetails?.isGenerated) {
      this.router.navigate(['/generation-status']);
    } else {
      if (this.mode === 'generate') {
        this.router.navigate([
          this.isLesson
            ? '/content-generation/lesson-plan'
            : '/content-generation/lesson-resources',
        ]);
      } else {
        this.router.navigate(['/content-generation']);
      }
    }
  }

  onAiAccepted() {
    setTimeout(() => {
      document
        .querySelector('.feedback-panel')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 0);
  }

  showRevertConfirmation = false;

  confirmRevert(val: any) {
    this.showRevertConfirmation = false;
    if (val === 'ok') {
      this.revertAllAiEdits();
    }
  }

  revertAllAiEdits() {
    this.cancelPlanAi();
    this.editMode = [];
    this.hasUnsavedChanges = false;
    switch (this.mode) {
      case 'generate':
        this.populateGenerate();
        break;
      case 'view':
      case 'draft':
        this.populateViewAndDraft();
        break;
      default:
        break;
    }
  }

  startPlanAiPrompt() {
    this.planAiMode = 'prompt';
    setTimeout(() => {
      document
        .querySelector('.plan-ai-prompt')
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  }

  cancelPlanAi() {
    this.planAiMode = null;
    this.planAiPrompt = '';
    this.planAiProposedSections = [];
    this.planAiDiffs = [];
  }

  submitPlanAiPrompt() {
    if (!this.planAiPrompt || !this.planAiPrompt.trim()) {
      return;
    }
    this.planAiLoading = true;
    this.planAiSub?.unsubscribe();
    this.planAiSub = this.contentGenService
      .planAiEdit({
        lessonId: this.planId,
        isLesson: true,
        sections: this.sections
          .filter((s) => s.editable)
          .map((s) => ({
            id: s.id,
            title: s.title,
            outputFormat: s.outputFormat,
            content: s.content,
          })),
        learningOutcomes: this.getFormattedLearningOutcomes(),
        prompt: this.planAiPrompt,
      })
      .subscribe({
        next: (res: any) => {
          this.planAiProposedSections = res?.data?.proposedSections || [];
          this.planAiDiffs = this.planAiProposedSections
            .map((proposed: any) => {
              const original = this.sections.find((s) => s.id === proposed.id);
              if (!original) return null;
              const parts = buildDiffParts(original.content, proposed.content, original.outputFormat);
              if (!parts.some((p) => p.type !== 'context')) return null;
              return { id: proposed.id, title: original.title, parts, splitParts: toSplitDiff(parts) };
            })
            .filter((d: any): d is { id: string; title: string; parts: any[]; splitParts: any[] } => !!d);
          this.planAiMode = 'diff';
          this.planAiLoading = false;
        },
        error: (err: any) => {
          this.planAiLoading = false;
          this.utilityService.handleError(err);
        },
      });
  }

  rejectPlanDiff() {
    this.planAiMode = 'prompt';
    this.planAiProposedSections = [];
    this.planAiDiffs = [];
  }

  acceptPlanDiff() {
    this.planAiProposedSections.forEach((proposed: any) => {
      const target = this.sections.find((s) => s.id === proposed.id);
      if (target) {
        target.content = proposed.content;
      }
    });
    this.hasUnsavedChanges = true;
    this.planAiMode = null;
    this.planAiPrompt = '';
    this.planAiProposedSections = [];
    this.planAiDiffs = [];
    this.onAiAccepted();
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
    this.routerEventsSubscription.unsubscribe();
    this.modeSubscription.unsubscribe();
    this.planAiSub?.unsubscribe();
    this.pollSub?.unsubscribe();
    window.removeEventListener('beforeunload', this.unloadHandler);

    if (!this.isSaved && this.mode !== 'view') {
      this.idleService.resetIdler();
    }
  }

  lessonResourceFormatter(inputArray: any[]) {
    const resources = inputArray
      .filter((e) => !e?.isAdditional)
      .map((item) => ({
        id: item.id,
        title: item.title,
        content: item.content,
        outputFormat: item.outputFormat,
      }));

    const additionalResources = inputArray
      .filter((e) => e?.isAdditional)
      .map((item) => ({
        id: item.id,
        title: item.title,
        content: item.content,
        outputFormat: item.outputFormat,
      }));

    return { resources, additionalResources };
  }

  transformChecklist(content: any): any[] {
    const steps = ['engage', 'explore', 'explain', 'elaborate', 'evaluate'];
    const subjectName =
      this.planDetails?.subjects?.name ||
      this.planDetails?.lesson?.subjects.name;
    const medium =
      this.planDetails?.chapter?.medium ||
      this.planDetails?.lesson?.chapter?.medium;
    const cceToolMapper: any = this.utilityService.getCceTools(
      CCE_TYPE_MAPPER[subjectName],
      medium
    );
    return steps
      .filter((step) => content[step])
      .map((step) => ({
        type: step.toUpperCase(),
        activity: content[step].activity,
        materials: content[step].materials,
        cceTools: cceToolMapper[step.toUpperCase()],
      }));
  }

  reverseTransformChecklist(array: any[]): any {
    const result: any = {};

    array.forEach((item) => {
      const key = item.type.toLowerCase();
      result[key] = {
        activity: item.activity,
        materials: item.materials,
      };
    });

    return result;
  }

  getFormattedSectionData() {
    const sectionData = this.sections
      .filter((item) => item.title !== 'Learning Outcomes')
      .map((element) => {
        const copy = { ...element };
        delete copy.editable;

        if (copy.id === 'section_checklist') {
          copy.title = 'Checklist';
          copy.content = this.reverseTransformChecklist(copy.content);
        }

        return copy;
      });

    return sectionData;
  }

  getFormattedLearningOutcomes(): string[] {
    const lines = (this.sections.find((item) => item.title === 'Learning Outcomes')?.content || '')
      .split('\n')
      .map((line: string) => line.trim())
      .filter(Boolean);
    if (!lines.some((line: string) => /^[-*•]\s+/.test(line))) return lines;
    return lines.reduce((out: string[], line: string) => {
      if (/^[-*•]\s+/.test(line)) out.push(line.replace(/^[-*•]\s+/, ''));
      else if (out.length) out[out.length - 1] += `\n${line}`;
      else out.push(line);
      return out;
    }, []);
  }
}
