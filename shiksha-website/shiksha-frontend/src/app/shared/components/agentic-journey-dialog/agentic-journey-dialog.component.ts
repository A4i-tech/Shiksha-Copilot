import { Component } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule } from '@angular/material/dialog';
import { TranslateModule } from '@ngx-translate/core';

@Component({
  selector: 'app-agentic-journey-dialog',
  standalone: true,
  imports: [MatDialogModule, MatButtonModule, TranslateModule],
  template: `
    <h2 mat-dialog-title>{{ 'Try the new Agentic Journey' | translate }}</h2>
    <mat-dialog-content>
      {{ 'A new way to plan, check and reteach your classes. Sign in with the same phone number and PIN.' | translate }}
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button mat-dialog-close>{{ 'Not now' | translate }}</button>
      <button mat-flat-button color="primary" [mat-dialog-close]="'open'">{{ 'Open' | translate }}</button>
    </mat-dialog-actions>
  `,
})
export class AgenticJourneyDialogComponent {}
