import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterModule } from '@angular/router';
import { TranslateModule } from '@ngx-translate/core';

/**
 * Full-page shell for the Translation Manager.
 *
 * Wraps the landing + editor in a Wix-style full-viewport takeover: a slim top
 * bar with an Exit-to-Settings control and the "Translation Manager" title,
 * then the routed content fills the rest of the screen. Registered OUTSIDE the
 * admin `MainLayoutComponent` (see app.routes.ts) so there's no sidebar/topbar
 * chrome around it — matching the receipt / document / blog composer builders.
 */
@Component({
  selector: 'app-translations-full-page',
  standalone: true,
  imports: [RouterModule, TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './translations-full-page.component.html',
  styleUrl: './translations-full-page.component.scss',
})
export class TranslationsFullPageComponent {}
