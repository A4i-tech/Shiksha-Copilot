import { NgIf } from '@angular/common';
import { Component, HostBinding, Input } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';

/** Approved generation tile illustrations. */
export const GENERATION_TILE_IMAGES = {
  periodPlan: 'assets/images/home-tile-period-plan.svg',
  questionPaper: 'assets/images/home-tile-question-paper.svg',
  lessonResource: 'assets/images/home-tile-lesson-resource.svg',
  presentation: 'assets/images/home-tile-presentation.svg',
} as const;

/** `stacked`: image above label. `row`: image, label, chevron. */
export type GenerationTileLayout = 'stacked' | 'row';

/** Generation tile rendered inside the caller's `<a>` link. */
@Component({
  selector: 'a[appGenerationTile]',
  standalone: true,
  imports: [NgIf, TranslateModule],
  templateUrl: './generation-tile.component.html',
  styleUrls: ['./generation-tile.component.scss'],
})
export class GenerationTileComponent {
  @Input({ required: true }) image!: string;
  /** i18n key, also the English label */
  @Input({ required: true }) label!: string;
  @Input() layout: GenerationTileLayout = 'stacked';

  @HostBinding('class.generation-tile') readonly tileClass = true;

  @HostBinding('class.generation-tile--row')
  get isRow(): boolean {
    return this.layout === 'row';
  }
}
