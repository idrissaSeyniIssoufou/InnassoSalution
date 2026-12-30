import { inject, Injectable } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { CanActivateFn, Router, RouterStateSnapshot, Routes, TitleStrategy } from '@angular/router';
import { Api, Role } from './api';
import { HomePage } from './pages/home';

/** Page réservée à un compte connecté, et au besoin à un seul rôle. */
const only =
  (role?: Role): CanActivateFn =>
  async (_, state) => {
    const api = inject(Api);
    const router = inject(Router);
    await api.started;
    const me = api.me();
    if (!me) return router.createUrlTree(['/connexion'], { queryParams: { retour: state.url } });
    return !role || me.role === role || router.parseUrl(home(me.role));
  };
export const home = (role: Role) => (role === 'PROVIDER' ? '/pro' : '/');

const booking = () => import('./pages/booking');
const search = () => import('./pages/search');
const request = () => import('./pages/request');
const pro = () => import('./pages/pro');
const profile = () => import('./pages/profile');
const info = () => import('./pages/info');
const account = () => import('./pages/account');
const login = () => import('./pages/login').then((m) => m.LoginPage);

export const routes: Routes = [
  { path: '', pathMatch: 'full', component: HomePage },
  { path: 'recherche', title: 'Trouver un artisan', loadComponent: () => search().then((m) => m.SearchPage) },
  { path: 'prestataires/:id', title: 'Prestataire', loadComponent: () => search().then((m) => m.ProviderPage) },
  { path: 'aide', title: 'Aide et contact', loadComponent: () => info().then((m) => m.HelpPage) },
  { path: 'conditions', title: 'Conditions et confidentialité', loadComponent: () => info().then((m) => m.LegalPage) },
  { path: 'connexion', title: 'Connexion', loadComponent: login },
  { path: 'devenir-prestataire', title: 'Devenir prestataire', data: { role: 'PROVIDER' }, loadComponent: login },

  { path: 'reserver/:id', title: 'Réserver', canActivate: [only('CLIENT')], loadComponent: () => search().then((m) => m.ReservePage) },
  { path: 'demander/:code', title: 'Demander des devis', canActivate: [only('CLIENT')], loadComponent: () => request().then((m) => m.RequestPage) },
  { path: 'demandes', title: 'Mes devis', canActivate: [only('CLIENT')], loadComponent: () => request().then((m) => m.RequestsPage) },
  { path: 'demandes/:id', title: 'Mes devis', canActivate: [only('CLIENT')], loadComponent: () => request().then((m) => m.QuotesPage) },
  { path: 'missions/:id/payer', title: 'Payer', canActivate: [only('CLIENT')], loadComponent: () => booking().then((m) => m.PayPage) },

  { path: 'missions', title: 'Missions', canActivate: [only()], loadComponent: () => booking().then((m) => m.BookingsPage) },
  { path: 'missions/:id', title: 'Mission', canActivate: [only()], loadComponent: () => booking().then((m) => m.BookingPage) },
  { path: 'missions/:id/probleme', title: 'Signaler un problème', canActivate: [only()], loadComponent: () => booking().then((m) => m.DisputePage) },
  { path: 'messages', title: 'Messages', canActivate: [only()], loadComponent: () => import('./pages/messages').then((m) => m.MessagesPage) },
  { path: 'messages/:id', title: 'Messages', canActivate: [only()], loadComponent: () => import('./pages/messages').then((m) => m.MessagesPage) },
  { path: 'compte', title: 'Mon compte', canActivate: [only()], loadComponent: () => account().then((m) => m.AccountPage) },
  { path: 'notifications', title: 'Notifications', canActivate: [only()], loadComponent: () => account().then((m) => m.NoticesPage) },

  { path: 'pro', title: 'Demandes près de vous', canActivate: [only('PROVIDER')], loadComponent: () => pro().then((m) => m.ProHomePage) },
  { path: 'pro/gains', title: 'Vos gains', canActivate: [only('PROVIDER')], loadComponent: () => pro().then((m) => m.EarningsPage) },
  { path: 'pro/profil', title: 'Votre profil', canActivate: [only('PROVIDER')], loadComponent: () => profile().then((m) => m.ProfilePage) },
  { path: 'pro/activite', title: 'Votre activité', canActivate: [only('PROVIDER')], loadComponent: () => profile().then((m) => m.ActivityPage) },
  { path: 'pro/justificatifs', title: 'Vos justificatifs', canActivate: [only('PROVIDER')], loadComponent: () => profile().then((m) => m.DocumentsPage) },

  { path: '**', title: 'Page introuvable', loadComponent: () => info().then((m) => m.NotFoundPage) },
];

@Injectable()
export class Titles extends TitleStrategy {
  private readonly title = inject(Title);
  override updateTitle(state: RouterStateSnapshot) {
    const page = this.buildTitle(state);
    this.title.setTitle(page ? `${page}, InnassoSolution` : 'InnassoSolution, artisans et nounous vérifiés à Niamey');
  }
}
