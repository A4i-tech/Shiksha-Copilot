import { Component, OnDestroy, OnInit } from '@angular/core';
import { NavigationEnd, NavigationError, Router } from '@angular/router';
import { Subscription } from 'rxjs';

import { SignInService } from './auth/sign-in.service';
import { UtilityService } from './core/services/utility.service';
import { AuthorizationService } from './core/services/authorization.service';
import { IdleService } from './shared/services/idle.service';
import { UmamiService } from './shared/services/umami.service';
import { UmamiUserSchema } from './shared/interfaces/umami.interface';
import { IDLE_START_THRESHOLD, IDLE_WARNING_THRESHOLD, SESSION_VERSION } from './shared/utility/constant.util';

const CHUNK_RELOAD_KEY = 'chunk-reload-url';
const CHUNK_ERROR_MESSAGE = 'This page could not load. Check your internet connection, then refresh the page.';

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
  private handleBeforeUnload = () => this.idleService.stopWatching();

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
      if (event instanceof NavigationEnd) {
        if (sessionStorage.getItem(CHUNK_RELOAD_KEY) === event.urlAfterRedirects) sessionStorage.removeItem(CHUNK_RELOAD_KEY);
      }
      else if (event instanceof NavigationError) this.recoverFromChunkError(event);
    });

    window.addEventListener('beforeunload', this.handleBeforeUnload);

    this.umamiService.loadTracker();
  }

  // A cached old build asks for chunks a newer deploy removed. Reload once to fetch the new build.
  private recoverFromChunkError({ error, url }: NavigationError): void {
    if (!/ChunkLoadError|Loading chunk/.test(`${error?.name} ${error?.message}`)) return;
    if (!navigator.onLine) {
      this.utilityService.showError(CHUNK_ERROR_MESSAGE);
      return;
    }
    if (sessionStorage.getItem(CHUNK_RELOAD_KEY) === url) {
      this.utilityService.showError(CHUNK_ERROR_MESSAGE);
      if (url !== '/') {
        sessionStorage.setItem(CHUNK_RELOAD_KEY, '/');
        this.router.navigateByUrl('/'); // a failed first navigation leaves a blank page
      }
      return;
    }
    sessionStorage.setItem(CHUNK_RELOAD_KEY, url);
    history.replaceState(null, '', `#${url}`);
    location.reload();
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
  }
}
