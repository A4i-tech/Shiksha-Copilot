import { Injectable, inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { AgenticJourneyDialogComponent } from 'src/app/shared/components/agentic-journey-dialog/agentic-journey-dialog.component';
import { BaselineSurveyComponent } from 'src/app/shared/components/baseline-survey/baseline-survey.component';
import { journeyUrl } from 'src/environments/runtime-env';
import { UtilityService } from './utility.service';

@Injectable({ providedIn: 'root' })
export class AgenticJourneyPromptService {
  private dialog = inject(MatDialog);
  private utility = inject(UtilityService);

  canUse() {
    return !!journeyUrl && !!localStorage.getItem('token') && this.utility.hasPermission(['agentic.journey.use']);
  }

  // once per browser session, so it does not stack on every route change
  maybeShow() {
    if (!this.canUse() || sessionStorage.getItem('agentic-prompted')) return;
    // let the survey guard open its dialog first
    setTimeout(() => this.show());
  }

  private show() {
    const survey = this.dialog.openDialogs.find((d) => d.componentInstance instanceof BaselineSurveyComponent);
    if (survey) {
      survey.afterClosed().subscribe(() => this.show());
      return;
    }
    sessionStorage.setItem('agentic-prompted', '1');
    this.dialog
      .open(AgenticJourneyDialogComponent, { width: '420px', maxWidth: '95vw', autoFocus: true, ariaLabel: 'Try the new Agentic Journey' })
      .afterClosed()
      .subscribe((choice) => choice === 'open' && this.go());
  }

  go() {
    window.open(`${journeyUrl}/#token=${encodeURIComponent(localStorage.getItem('token') ?? '')}`, '_blank', 'noopener');
  }
}
