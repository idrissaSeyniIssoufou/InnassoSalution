import { inject, Injectable } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterStateSnapshot, Routes, TitleStrategy } from '@angular/router';

export const routes: Routes = [
  { path: 'prestataires', title: 'Prestataires', loadComponent: () => import('./pages/providers').then((m) => m.ProvidersPage) },
  { path: 'utilisateurs', title: 'Utilisateurs', loadComponent: () => import('./pages/users').then((m) => m.UsersPage) },
  { path: 'catalogue', title: 'Catalogue', loadComponent: () => import('./pages/catalog').then((m) => m.CatalogPage) },
  { path: 'missions', title: 'Demandes et missions', loadComponent: () => import('./pages/activity').then((m) => m.ActivityPage) },
  { path: 'litiges', title: 'Litiges', loadComponent: () => import('./pages/disputes').then((m) => m.DisputesPage) },
  { path: 'paiements', title: 'Paiements', loadComponent: () => import('./pages/payments').then((m) => m.PaymentsPage) },
  { path: 'indicateurs', title: 'Indicateurs', loadComponent: () => import('./pages/indicators').then((m) => m.IndicatorsPage) },
  { path: '**', redirectTo: 'prestataires' },
];

@Injectable()
export class Titles extends TitleStrategy {
  private readonly title = inject(Title);
  override updateTitle(state: RouterStateSnapshot) {
    this.title.setTitle(`${this.buildTitle(state) ?? 'Administration'}, InnassoSolution`);
  }
}
