import { Component, OnInit } from '@angular/core';
import { AgenticJourneyPromptService } from '../../core/services/agentic-journey-prompt.service';
import { LoaderMessageService } from '../../core/services/loader-message.service';

@Component({
  selector: 'app-content-layout',
  templateUrl: './content-layout.component.html',
  styleUrls: ['./content-layout.component.scss']
})
export class ContentLayoutComponent implements OnInit {
  isSidebarOpen: boolean = false;

  constructor(public loaderMessage: LoaderMessageService, private agenticPrompt: AgenticJourneyPromptService) {}

  ngOnInit() {
    this.agenticPrompt.maybeShow();
  }

  toggleSidebar() {
    this.isSidebarOpen = !this.isSidebarOpen;
  }
}
