import { ChangeDetectionStrategy, Component, ElementRef, effect, inject, viewChild } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { TranslateModule, TranslateService } from '@ngx-translate/core';

import { AssistantService } from './services/assistant.service';
import { AssistantLink } from './models/assistant.types';

/**
 * Floating chat button + slide-in panel for the dashboard. It looks things up for the employee (through the portal's
 * authorized services) and offers buttons that open pages; it never saves or changes a document.
 */
@Component({
  selector: 'app-ai-assistant',
  standalone: true,
  imports: [FormsModule, DecimalPipe, TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './assistant-panel.component.html',
  styleUrl: './assistant-panel.component.scss',
})
export class AssistantPanelComponent {
  readonly chat = inject(AssistantService);
  private router = inject(Router);
  private translate = inject(TranslateService);

  /** Shared with the top bar button. */
  readonly open = this.chat.open;
  draft = '';
  private readonly body = viewChild<ElementRef<HTMLElement>>('body');

  readonly suggestions = ['ASSISTANT.SUGGEST_1', 'ASSISTANT.SUGGEST_2', 'ASSISTANT.SUGGEST_3'];

  constructor() {
    // Keep the newest message in view.
    effect(() => {
      this.chat.items();
      this.chat.busy();
      queueMicrotask(() => { const el = this.body()?.nativeElement; if (el) el.scrollTop = el.scrollHeight; });
    });
  }

  /** A suggestion is sent as the translated text the user sees on the chip. */
  ask(key: string): void { void this.chat.send(this.translate.instant(key)); }
  submit(): void { const q = this.draft; this.draft = ''; void this.chat.send(q); }
  go(l: AssistantLink): void { void this.router.navigateByUrl(l.url); }
}
