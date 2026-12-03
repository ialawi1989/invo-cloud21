import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

import { withTranslations } from '@core/i18n/with-translations';
import { MynumberPipe } from '@core/pipes/mynumber.pipe';

import { MatchOverlay } from '../utils/match-overlay';
import { ReconciliationResult } from '../models/match-overlay.types';

/**
 * What the overlay wants the user to know about the current result, and the one global action: "Reset manual changes".
 * Nothing shows when there is nothing to say.
 */
@Component({
  selector: 'app-match-overlay-bar',
  standalone: true,
  imports: [CommonModule, TranslateModule, MynumberPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './match-overlay-bar.component.html',
  styleUrl: './match-overlay-bar.component.scss',
})
export class MatchOverlayBarComponent {
  readonly overlay = input.required<MatchOverlay>();
  readonly result = input.required<ReconciliationResult>();

  constructor() { withTranslations('settings/banking-overview'); }

  readonly info = computed(() => this.overlay().info(this.result()));
}
