import { ChangeDetectionStrategy, Component, input, output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AiRequest, AiTask } from '../utils/rich-editor-ai';

interface AiAction {
  id: string;
  label: string;
  icon: string;
  task: AiTask;
  /** Full natural-language instruction sent as the request prompt. */
  instruction: string;
}

/**
 * Content-AI assistant for the rich editor. Grouped quick actions
 * (Edit / Create content), a Change-tone submenu, and a free-form
 * "Tweak with prompt" field — then a streaming preview with Insert /
 * Replace / Discard. Pure UI: each action emits a complete instruction in
 * the request `prompt`, so the backend just needs prompt + content. The
 * editor owns the selection, runs the provider, and applies the result.
 */
@Component({
  selector: 'app-re-ai-panel',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, FormsModule],
  templateUrl: './rich-ai-panel.component.html',
  styleUrl: './rich-ai-panel.component.scss',
})
export class RichAiPanelComponent {
  /** Cumulative generated text streamed in by the editor. */
  streaming = input<string>('');
  /** True while a request is in flight (shows the typing caret + Stop). */
  busy = input<boolean>(false);
  /** Whether the editor currently has a non-empty text selection. */
  hasSelection = input<boolean>(false);
  /** Transport/provider error message, if any. */
  error = input<string | null>(null);

  run = output<AiRequest>();
  /** Apply the result: insert at the cursor, or replace the selection. */
  accept = output<'insert' | 'replace'>();
  /** Abort an in-flight request (keeps the partial text). */
  stop = output<void>();
  /** Clear the preview and return to the action menu. */
  discard = output<void>();
  close = output<void>();
  headerPointerDown = output<MouseEvent>();

  view = signal<'menu' | 'tone'>('menu');
  custom = signal('');

  /** Edit actions — adjust existing copy (act on the selection, or the
   *  whole post when nothing is selected). */
  readonly editActions: AiAction[] = [
    { id: 'improve',  label: 'Improve writing',        icon: 'ui-icon-sparkle', task: 'improve', instruction: 'Improve the writing — clarity, flow and word choice — without changing the meaning.' },
    { id: 'rephrase', label: 'Rephrase',               icon: 'ui-icon-refresh', task: 'rewrite', instruction: 'Rephrase the text while preserving its meaning.' },
    { id: 'grammar',  label: 'Fix spelling & grammar', icon: 'ui-icon-check', task: 'custom',  instruction: 'Fix only the spelling and grammar mistakes. Keep the original wording and meaning.' },
    { id: 'shorten',  label: 'Shorten',                icon: 'ui-icon-shrink', task: 'custom',  instruction: 'Make the text shorter and more concise while keeping the key points.' },
    { id: 'expand',   label: 'Expand',                 icon: 'ui-icon-expand', task: 'custom',  instruction: 'Expand the text with more detail and explanation, keeping the same tone.' },
  ];

  /** Create-content actions — generate new copy from the post context. */
  readonly createActions: AiAction[] = [
    { id: 'summarize', label: 'Summarize',         icon: 'ui-icon-list', task: 'summarize', instruction: 'Summarize the text concisely.' },
    { id: 'heading',   label: 'Create a heading',  icon: 'ui-icon-heading', task: 'custom',    instruction: 'Write one concise, compelling heading for this content. Return only the heading text.' },
    { id: 'continue',  label: 'Continue writing',  icon: 'ui-icon-corner-down', task: 'continue',  instruction: 'Continue writing naturally from where the text ends.' },
  ];

  readonly tones = ['Professional', 'Casual', 'Funny', 'Confident', 'Enthusiastic'];

  /** Preview shows once we have any streamed text or a request is running. */
  hasResult(): boolean { return this.busy() || !!this.streaming(); }

  runAction(a: AiAction): void { this.run.emit({ task: a.task, prompt: a.instruction }); }

  runTone(tone: string): void {
    this.run.emit({ task: 'custom', prompt: `Rewrite the text in a ${tone.toLowerCase()} tone, keeping the meaning.` });
  }

  runCustom(): void {
    const prompt = this.custom().trim();
    if (!prompt) return;
    this.run.emit({ task: 'custom', prompt });
  }

  onDiscard(): void {
    this.view.set('menu');
    this.discard.emit();
  }
}
