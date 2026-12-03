import { Component, ElementRef, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { BreakpointObserver } from '@angular/cdk/layout';
import { Subject, Subscription } from 'rxjs';
import { SupersetService, BlockDrillRow } from 'src/app/core/services/superset.service';
import { environment } from 'src/environments/environment';
import { TranslateModule } from '@ngx-translate/core';
import type { EmbeddedDashboard } from '@superset-ui/embedded-sdk';

const MOBILE_BREAKPOINT = '(max-width: 768px)';

@Component({
  selector: 'app-leaders-dashboard',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  templateUrl: './leaders-dashboard.component.html',
  styleUrls: ['./leaders-dashboard.component.scss'],
})
export class LeadersDashboardComponent implements OnInit, OnDestroy {
  @ViewChild('mountPoint', { static: true }) mountPoint!: ElementRef<HTMLDivElement>;

  loading = true;
  error = '';
  lastSyncAt: Date | null = null;

  selectedDistrict: string | null = null;
  drillBlocks: BlockDrillRow[] = [];
  drillLoading = false;
  drillError = '';

  // "Telangana / Vikarabad / Vikarabad / ZPHS THORMAMIDI: Name (Role)". Both parts come from the backend, from the same data scope
  // that limits the charts, so the header always matches what the viewer sees.
  get viewerLabel(): string {
    const viewer = this.supersetService.viewer;
    if (!viewer) return '';
    const areas = viewer.areas.join('  |  ');
    const roles = viewer.roles.join(', ');
    const who = [viewer.name, roles && `(${roles})`].filter(Boolean).join(' ');
    return [areas, who].filter(Boolean).join(': ');
  }

  get syncTimeAgo(): string {
    if (!this.lastSyncAt) return '';
    const mins = Math.floor((Date.now() - this.lastSyncAt.getTime()) / 60_000);
    if (mins < 1) return 'just now';
    if (mins < 60) return `${mins} minute${mins === 1 ? '' : 's'} ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs} hour${hrs === 1 ? '' : 's'} ago`;
    const days = Math.floor(hrs / 24);
    return `${days} day${days === 1 ? '' : 's'} ago`;
  }

  private embed: EmbeddedDashboard | null = null;
  private timers: ReturnType<typeof setTimeout>[] = [];
  private resizeDebounce: ReturnType<typeof setTimeout> | null = null;
  private breakpointSub: Subscription | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private activeUuid = '';
  private lastObservedWidth = 0;
  private destroyed = false;
  private destroy$ = new Subject<void>();
  private embedGen = 0;

  constructor(
    private supersetService: SupersetService,
    private breakpointObserver: BreakpointObserver,
  ) {}

  private get dashboardUuid(): string {
    const isMobile = this.breakpointObserver.isMatched(MOBILE_BREAKPOINT);
    const mobileUuid = this.supersetService.mobileDashboardUuid;
    return (isMobile && mobileUuid) ? mobileUuid : this.supersetService.dashboardUuid;
  }

  async ngOnInit() {
    if (!environment.apiUrl || environment.apiUrl.startsWith('your_')) {
      this.error = 'Dashboard not configured.';
      this.loading = false;
      return;
    }
    this.supersetService.getSyncStatus().then(t => this.lastSyncAt = t).catch((err) => console.warn('[SyncStatus]', err));
    await this.doEmbed();
    if (this.destroyed) return;

    // Only react to WIDTH changes — height changes are from our own iframe height writes
    // and must not re-trigger applyScrollSize (would cause infinite loop)
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(entries => {
        const width = Math.round(entries[0]?.contentRect.width ?? 0);
        if (width !== this.lastObservedWidth) {
          this.lastObservedWidth = width;
          this.scheduleApplySize();
        }
      });
      this.resizeObserver.observe(this.mountPoint.nativeElement);
    }

    // Re-embed when crossing mobile breakpoint if different UUID configured
    this.breakpointSub = this.breakpointObserver
      .observe(MOBILE_BREAKPOINT)
      .subscribe(async () => {
        const newUuid = this.dashboardUuid;
        if (newUuid !== this.activeUuid) {
          await this.doEmbed();
        }
      });
  }

  private scheduleApplySize() {
    if (this.resizeDebounce) clearTimeout(this.resizeDebounce);
    this.resizeDebounce = setTimeout(() => {
      // Poll multiple times — Superset/ECharts reflows asynchronously after resize
      [0, 400, 900, 1800].forEach(delay =>
        this.timers.push(setTimeout(() => this.applyScrollSize(), delay))
      );
    }, 250);
  }

  private async doEmbed() {
    // Bumped so a slower, superseded call (e.g. two breakpoint crossings in a row) can tell
    // it's stale after an await and unmount its own embed instead of racing this.embed.
    const gen = ++this.embedGen;
    this.loading = true;
    this.error = '';
    this.clearTimers();
    if (this.embed) {
      this.embed.unmount();
      this.embed = null;
    }
    if (this.mountPoint?.nativeElement) {
      this.mountPoint.nativeElement.innerHTML = '';
    }
    try {
      // Fetch first token — also populates UUIDs in service as a side effect. Kept in a
      // call-local closure (not a service field) so overlapping doEmbed() calls can't steal
      // or clobber each other's token.
      let primedToken: string | null = await this.supersetService.getGuestToken(this.destroy$);
      if (this.destroyed || gen !== this.embedGen) return;
      const uuid = this.dashboardUuid;
      if (!uuid) {
        if (gen === this.embedGen) {
          this.error = 'Dashboard not configured.';
          this.loading = false;
        }
        return;
      }
      this.activeUuid = uuid;
      const { embedDashboard } = await import('@superset-ui/embedded-sdk');
      const embed = await embedDashboard({
        id: uuid,
        supersetDomain: this.supersetService.supersetUrl,
        mountPoint: this.mountPoint.nativeElement,
        // Superset rejects the embed with a 403 when the request carries no Referer. A host that sends
        // Referrer-Policy: same-origin strips it on this cross-origin iframe, so set it for the iframe itself.
        referrerPolicy: 'strict-origin-when-cross-origin',
        fetchGuestToken: () => {
          if (primedToken) {
            const token = primedToken;
            primedToken = null;
            return Promise.resolve(token);
          }
          return this.supersetService.getGuestToken(this.destroy$);
        },
        dashboardUiConfig: {
          hideTitle: true,
          hideChartControls: false,
          filters: { visible: true, expanded: false },
          // Required for cross-filter events to be emitted to the SDK
          emitDataMasks: true,
        },
      });
      if (this.destroyed || gen !== this.embedGen) {
        embed.unmount();
        return;
      }
      this.embed = embed;
      this.embed.observeDataMask((dataMask) => {
        this.handleDataMask(dataMask);
      });
      this.loading = false;
      // Initial poll — charts render progressively
      [1000, 2000, 4000].forEach(delay =>
        this.timers.push(setTimeout(() => this.applyScrollSize(), delay))
      );
    } catch (err: unknown) {
      if (this.destroyed || gen !== this.embedGen) return;
      console.error('[superset] embed error:', err);
      this.error = 'Failed to load dashboard. Please try again.';
      this.loading = false;
    }
  }

  private async applyScrollSize() {
    if (!this.embed) return;
    const iframe = this.mountPoint.nativeElement.querySelector('iframe') as HTMLIFrameElement | null;
    if (iframe) {
      // Toggle width by 1px to fire ResizeObserver inside iframe — triggers ECharts resize()
      iframe.style.width = 'calc(100% - 1px)';
      await new Promise<void>(r => requestAnimationFrame(() => r()));
      iframe.style.width = '100%';
    }
    try {
      const size = await this.embed.getScrollSize();
      if (size?.height > 100 && iframe) {
        iframe.style.height = `${size.height}px`;
      }
    } catch {}
  }

  get drillMaxLpCount(): number {
    return this.drillBlocks.reduce((m, b) => Math.max(m, b.lpCount), 1);
  }

  closeDrillDown() {
    this.selectedDistrict = null;
    this.drillBlocks = [];
    this.drillError = '';
  }

  private handleDataMask(dataMask: Record<string, any>) {
    // dataMask shape: { [chartId]: { filterState: { value: [...] } } }
    // Cross-filter for district choropleth sends selected district_name values
    let districtName: string | null = null;
    if (dataMask && typeof dataMask === 'object') {
      for (const chartId of Object.keys(dataMask)) {
        const mask = dataMask[chartId];
        const values: unknown[] = mask?.filterState?.value ?? [];
        if (values.length > 0) {
          const candidate = String(values[0]);
          if (candidate) { districtName = candidate; break; }
        }
      }
    }
    if (!districtName) {
      // Deselect — close panel
      this.selectedDistrict = null;
      this.drillBlocks = [];
      return;
    }
    if (districtName === this.selectedDistrict) return;
    this.selectedDistrict = districtName;
    this.drillBlocks = [];
    this.drillLoading = true;
    this.drillError = '';
    this.supersetService.getDistrictDrillData(districtName)
      .then(res => {
        this.drillBlocks = res.blocks;
        this.drillLoading = false;
      })
      .catch(() => {
        this.drillError = 'Failed to load block data.';
        this.drillLoading = false;
      });
  }

  private clearTimers() {
    this.timers.forEach(t => clearTimeout(t));
    this.timers = [];
  }

  ngOnDestroy() {
    this.destroyed = true;
    this.destroy$.next();
    this.destroy$.complete();
    this.clearTimers();
    if (this.resizeDebounce) clearTimeout(this.resizeDebounce);
    this.breakpointSub?.unsubscribe();
    this.resizeObserver?.disconnect();
    // Without this the SDK's internal refreshGuestToken loop runs forever, firing
    // fetchGuestToken (a real backend call) for the rest of the SPA session.
    if (this.embed) {
      this.embed.unmount();
      this.embed = null;
    }
    if (this.mountPoint?.nativeElement) {
      this.mountPoint.nativeElement.innerHTML = '';
    }
  }
}
