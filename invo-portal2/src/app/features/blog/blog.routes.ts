import { inject } from '@angular/core';
import { CanActivateFn, Routes } from '@angular/router';
import { LanguageService } from '@core/i18n/language.service';
import { unsavedChangesGuard } from '@core/guards/unsaved-changes.guard';
import { privilegeGuard } from '@core/guards/privilege.guard';

import { BLOG_API_PROVIDERS } from './services/blog-api.providers';

const translationsLoaded: CanActivateFn = async () => {
  const lang = inject(LanguageService);
  await lang.loadFeature('blog');
  return true;
};

/**
 * Blog feature routes. Mounted at `/blog/*` (top-level — not nested under
 * `/settings`) so the section gets its own sidebar group.
 *
 * Each route is privilege-gated via `privilegeGuard` against the tree-shape
 * privileges the backend returns on login (see `blogSecurity` definition).
 * Switch the mock API to the real one in `services/blog-api.service.ts`
 * when the backend ships — none of these route files need to change.
 */
export const BLOG_ROUTES: Routes = [
  {
    path: '',
    // Route-level providers — scope `BLOG_API` (and its mock/http impls)
    // to the blog feature. Swap mock → http by editing the providers file.
    providers: BLOG_API_PROVIDERS,
    children: [
      { path: '', redirectTo: 'posts', pathMatch: 'full' },

  // ── Posts ─────────────────────────────────────────────────────────────
  {
    path: 'posts',
    canActivate: [translationsLoaded, privilegeGuard],
    data: { permissionPath: 'blogSecurity.actions.view.access' },
    loadComponent: () =>
      import('./pages/posts-list/posts-list.component').then(m => m.PostsListComponent),
  },
  // NOTE: `posts/new` and `posts/:id/edit` are registered at the TOP
  // level of `app.routes.ts` (outside MainLayoutComponent) so the
  // Wix-style composer occupies the full viewport with no admin
  // chrome. See `blog-composer.routes.ts`.

  // ── Categories & Tags ─────────────────────────────────────────────────
  {
    path: 'categories',
    canActivate: [translationsLoaded, privilegeGuard],
    data: { pageWidth: 'form', permissionPath: 'blogSecurity.actions.manageCategories.access' },
    loadComponent: () =>
      import('./pages/taxonomies/taxonomies.component').then(m => m.TaxonomiesComponent),
  },
  {
    path: 'categories/new',
    canActivate: [translationsLoaded, privilegeGuard],
    data: { permissionPath: 'blogSecurity.actions.manageCategories.access' },
    loadComponent: () =>
      import('./pages/taxonomies/taxonomy-edit/taxonomy-edit.component').then(m => m.TaxonomyEditComponent),
  },
  {
    path: 'categories/:id/edit',
    canActivate: [translationsLoaded, privilegeGuard],
    data: { permissionPath: 'blogSecurity.actions.manageCategories.access' },
    loadComponent: () =>
      import('./pages/taxonomies/taxonomy-edit/taxonomy-edit.component').then(m => m.TaxonomyEditComponent),
  },
  {
    path: 'tags/new',
    canActivate: [translationsLoaded, privilegeGuard],
    data: { permissionPath: 'blogSecurity.actions.manageCategories.access' },
    loadComponent: () =>
      import('./pages/taxonomies/taxonomy-edit/taxonomy-edit.component').then(m => m.TaxonomyEditComponent),
  },
  {
    path: 'tags/:id/edit',
    canActivate: [translationsLoaded, privilegeGuard],
    data: { permissionPath: 'blogSecurity.actions.manageCategories.access' },
    loadComponent: () =>
      import('./pages/taxonomies/taxonomy-edit/taxonomy-edit.component').then(m => m.TaxonomyEditComponent),
  },

  // ── Analytics ─────────────────────────────────────────────────────────
  {
    path: 'analytics',
    canActivate: [translationsLoaded, privilegeGuard],
    data: { permissionPath: 'blogSecurity.actions.view.access' },
    loadComponent: () =>
      import('./pages/analytics/analytics.component').then(m => m.AnalyticsComponent),
  },

  // ── Comments — moderation rules ───────────────────────────────────────
  {
    path: 'comments/rules',
    canActivate: [translationsLoaded, privilegeGuard],
    data: { permissionPath: 'blogSecurity.actions.moderateComments.access' },
    loadComponent: () =>
      import('./pages/moderation-rules/moderation-rules.component').then(m => m.ModerationRulesComponent),
  },
  {
    path: 'comments/rules/new',
    canActivate: [translationsLoaded, privilegeGuard],
    data: { pageWidth: 'form', permissionPath: 'blogSecurity.actions.moderateComments.access' },
    loadComponent: () =>
      import('./pages/moderation-rules/moderation-rule-form/moderation-rule-form.component').then(m => m.ModerationRuleFormComponent),
  },
  {
    path: 'comments/rules/:id/edit',
    canActivate: [translationsLoaded, privilegeGuard],
    data: { pageWidth: 'form', permissionPath: 'blogSecurity.actions.moderateComments.access' },
    loadComponent: () =>
      import('./pages/moderation-rules/moderation-rule-form/moderation-rule-form.component').then(m => m.ModerationRuleFormComponent),
  },

  // ── Comments ──────────────────────────────────────────────────────────
  {
    path: 'comments',
    canActivate: [translationsLoaded, privilegeGuard],
    data: { permissionPath: 'blogSecurity.actions.moderateComments.access' },
    loadComponent: () =>
      import('./pages/comments/comments.component').then(m => m.CommentsComponent),
  },

  // ── Settings ──────────────────────────────────────────────────────────
  {
    path: 'settings',
    canActivate:   [translationsLoaded, privilegeGuard],
    canDeactivate: [unsavedChangesGuard],
    data: { pageWidth: 'form', permissionPath: 'blogSecurity.actions.manageSettings.access' },
    loadComponent: () =>
      import('./pages/blog-settings/blog-settings.component').then(m => m.BlogSettingsComponent),
  },
    ],
  },
];
