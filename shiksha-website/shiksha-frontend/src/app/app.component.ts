import { Component, OnDestroy, OnInit } from '@angular/core';
import { NavigationError, Router } from '@angular/router';
import { Subscription } from 'rxjs';

import { SignInService } from './auth/sign-in.service';
import { UtilityService } from './core/services/utility.service';
import { AuthorizationService } from './core/services/authorization.service';
import { IdleService } from './shared/services/idle.service';
import { UmamiService } from './shared/services/umami.service';
import { UmamiUserSchema } from './shared/interfaces/umami.interface';
import { IDLE_START_THRESHOLD, IDLE_WARNING_THRESHOLD, SESSION_VERSION } from './shared/utility/constant.util';

const CHUNK_ERROR_MESSAGE = 'This page could not load. Check your internet connection, then refresh the page.';
const CHUNK_ERROR_PATTERN = /Loading chunk|Failed to fetch dynamically imported module|Importing a module script failed/;

interface HealthResponse {
  build?: string | null;
}

const isChunkLoadError = (error: unknown): boolean => {
  const err = (error || {}) as { name?: string; message?: string };
  return err.name === 'ChunkLoadError' || CHUNK_ERROR_PATTERN.test(`${err.name} ${err.message}`);
};

@Component({
  selector: 'app-root',
  templateUrl: './app.component.html',
  styleUrls: ['./app.component.scss'],
})
export class AppComponent implements OnInit, OnDestroy {
  title = 'shiksha-frontend';

  showIdleWarning = false;
  idleTime = Math.round((IDLE_WARNING_THRESHOLD + IDLE_START_THRESHOLD) / 60);

  private clipboardObserver: MutationObserver | null = null;
  private routerEvents?: Subscription;
  private bootBuild = this.fetchBuild();
  private recovering = false;
  private handleBeforeUnload = () => this.idleService.stopWatching();
  private handleUnhandledRejection = (event: PromiseRejectionEvent) => {
    this.recoverFromChunkError(event.reason);
  };

  constructor(
    private authService: SignInService,
    private utilityService: UtilityService,
    private authorizationService: AuthorizationService,
    private idleService: IdleService,
    private umamiService: UmamiService,
    private router: Router
  ) {}

  ngOnInit(): void {
    // ngx-clipboard injects a hidden utility textarea. aria-hidden="true" alone removes
    // it from the a11y tree (an aria-label on a hidden element is never announced).
    const patchClipboardTextareas = () => {
      document.querySelectorAll('textarea').forEach((textarea) => {
        if (!textarea.hasAttribute('aria-hidden') && textarea.style.opacity === '0') {
          textarea.setAttribute('aria-hidden', 'true');
        }
      });
    };
    this.clipboardObserver = new MutationObserver(patchClipboardTextareas);
    this.clipboardObserver.observe(document.body, { childList: true, subtree: true });
    patchClipboardTextareas(); // initial scan: observer only fires on future mutations

    this.idleService.idleIndicator.subscribe({
      next: () => {
        this.showIdleWarning = true;
      }
    });

    if (this.authorizationService.isLoggedIn()) {
      this.authService.authMe().subscribe({
        next: (res: any) => {
          const user = { ...res.data.user, permissions: res.data.permissions, _sessionVersion: SESSION_VERSION };
          localStorage.setItem('userData', JSON.stringify(user));
          const umamiUser = UmamiUserSchema.safeParse(user);
          if (umamiUser.success) this.umamiService.identifyUser(umamiUser.data);
          else console.error('Umami: user data has an unexpected shape. Analytics skipped.', umamiUser.error);
          if (this.router.url === '/error/503') this.router.navigateByUrl('/');
        },
        error: (err: any) => {
          if (err.status === 0 || err.status >= 500) this.router.navigate(['/error/503']);
          else this.utilityService.handleError(err);
        }
      });
    }

    this.routerEvents = this.router.events.subscribe((event) => {
      if (event instanceof NavigationError) this.recoverFromChunkError(event.error, event.url);
    });

    window.addEventListener('beforeunload', this.handleBeforeUnload);
    window.addEventListener('unhandledrejection', this.handleUnhandledRejection);

    this.umamiService.loadTracker();
  }

  // A cached old build asks for chunks a newer deploy removed. Reload once to fetch the new build.
  private async recoverFromChunkError(error: unknown, url?: string): Promise<void> {
    if (!isChunkLoadError(error) || this.recovering) return;
    this.recovering = true;
    const [bootBuild, currentBuild] = await Promise.all([this.bootBuild, this.fetchBuild()]);
    if (bootBuild && currentBuild && bootBuild !== currentBuild) {
      if (url) history.replaceState(null, '', `#${url}`);
      location.reload();
      return;
    }
    this.recovering = false;
    this.utilityService.showError(CHUNK_ERROR_MESSAGE);
  }

  private async fetchBuild(): Promise<string | null> {
    try {
      const response = await fetch('health.json', { cache: 'no-store' });
      if (!response.ok) return null;
      const health = (await response.json()) as HealthResponse;
      return health.build || null;
    } catch {
      return null;
    }
  }

  skipToMainContent(event: Event): void {
    event.preventDefault();
    const mainContent = document.getElementById('main-content')!;
    mainContent.focus();
    mainContent.scrollIntoView();
  }

  // ------ Idle modal close ------
  closeModal(val: any) {
    if (val !== 'close') {
      this.idleService.startWatching();
    }
    this.showIdleWarning = false;
  }

  ngOnDestroy(): void {
    this.clipboardObserver?.disconnect();
    this.routerEvents?.unsubscribe();
    window.removeEventListener('beforeunload', this.handleBeforeUnload);
    window.removeEventListener('unhandledrejection', this.handleUnhandledRejection);
  }
}
